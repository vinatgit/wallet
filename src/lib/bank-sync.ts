import { and, asc, count, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { expenseCategories, financialAccounts, plaidAccounts, plaidBanks, plaidHeld, settings, transactions, type Database } from '@/db'
import { addDays, localToday } from './account-freshness'
import { canReimburse, choiceOf } from './categorize'
import { pairDuplicates } from './duplicates'
import { editsByKey, learnFromHistory, resolveImportRow } from './learning'
import { parseShares, resizeShares } from './month-split'
import { PlaidError, createSignIn, exchangeToken, getAccounts, getChanges, getItem, isOffline, removeItem, signInResult, type PlaidChanges, type PlaidKeys } from './plaid'
import { accountTypeOf, toPlaidRow, type PlaidRow } from './plaid-rows'
import { SecretsUnavailable, decryptSecret, encryptSecret } from './secrets'
import { holderNamesFromText, rowKey, zelleToSelf } from './statement-import'
import { loadRuleEdits, loadSettings, toTransactionData } from './wallet-data'

// Bank sync through Plaid, with your own Plaid keys. Everything runs on this computer.
//
// - Each account at a bank is matched to a Wallet account, by you. It syncs from the day after
//   that account's latest transaction, or from the beginning when it has none. "From" goes by the
//   day a transaction posted: one you made before then but that posted later wouldn't be in the
//   last statement yet.
// - Only posted transactions are brought in. Pending ones can change or disappear, so they wait.
// - Plaid's own ids keep a transaction from coming in twice. Against transactions from statements,
//   amount and date are compared (src/lib/duplicates.ts): certain matches are skipped, and
//   uncertain ones are held back for you to review.
// - Types and categories come from the same rules as imports. Once in, a transaction keeps the
//   category it has, even when Plaid corrects its details.

/**
 * active: syncing. Anything else means it stopped, and statements can be imported again:
 * login: the bank wants you to sign in again; gone: the connection was removed, so it has to be
 * connected anew; keys: Plaid refused your keys; unreadable: saved on another computer;
 * stale: Plaid or the bank has been out of reach for a week.
 */
export type BankStatus = typeof plaidBanks.$inferSelect['status']
type Bank = typeof plaidBanks.$inferSelect

export const PLAID_KEYS = 'plaidKeys'
const SIGN_IN = 'plaidSignIn'
export const CONNECTIONS_USED = 'plaidConnectionsUsed'

const HOUR = 3_600_000
/** Opening Wallet again within this time doesn't sync again; Plaid itself checks banks 1–4 times a day. */
const AUTO_SYNC_EVERY = HOUR
const STALE_AFTER = 7 * 24 * HOUR
/** A sign-in page works for a few hours, and its result can be read for 6 more. */
const SIGN_IN_EXPIRES = 10 * HOUR
/** Matches this long before the start date are remembered, so their double can't be mistaken for a new one later. */
const REMEMBER_DAYS = 7

const setSetting = (db: Database, key: string, value: string) => db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
const getSetting = async (db: Database, key: string) => (await db.select().from(settings).where(eq(settings.key, key)))[0]?.value ?? null

// One thing at a time: a sync, a sign-in and a change of accounts all touch the same rows.
const queue = globalThis as unknown as { walletBankQueue?: Promise<unknown> }
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const result = (queue.walletBankQueue ?? Promise.resolve()).then(work, work)
  queue.walletBankQueue = result.catch(() => {})
  return result
}

// ---------- Keys ----------

export async function loadKeys(db: Database): Promise<PlaidKeys> {
  const saved = await getSetting(db, PLAID_KEYS)
  if (!saved) throw new Error('Add your Plaid keys first.')
  return JSON.parse(await decryptSecret(saved)) as PlaidKeys
}

/** Saves your keys once Plaid accepts them. Asking for a sign-in page checks them without using up a connection. */
export async function saveKeys(db: Database, keys: PlaidKeys) {
  try {
    await createSignIn(keys)
  } catch (error) {
    if (error instanceof PlaidError && error.code === 'INVALID_API_KEYS') throw new Error('Plaid didn’t accept these keys. Check that you copied the whole client ID, and the Production secret, not the Sandbox one.')
    if (error instanceof PlaidError && !isOffline(error)) throw new Error(`Plaid said: ${error.message}`)
    throw error
  }
  await setSetting(db, PLAID_KEYS, await encryptSecret(JSON.stringify(keys)))
}

export async function removeKeys(db: Database) {
  if ((await db.select({ id: plaidBanks.id }).from(plaidBanks).limit(1)).length) throw new Error('Disconnect your banks first. Without the keys, Wallet can’t end their access.')
  await db.delete(settings).where(inArray(settings.key, [PLAID_KEYS, SIGN_IN]))
}

// ---------- Signing in to a bank ----------

/** The page to open in your browser, to connect a new bank or (with bankId) sign in to one again. */
export const startSignIn = (db: Database, bankId: number | null) => exclusive(async () => {
  const keys = await loadKeys(db)
  const bank = bankId === null ? null : await findBank(db, bankId)
  const { token, url } = await createSignIn(keys, bank ? await decryptSecret(bank.accessToken) : undefined)
  await setSetting(db, SIGN_IN, JSON.stringify({ token: await encryptSecret(token), bankId, startedAt: Date.now() }))
  return url
})

/** waiting: not done yet; left: you closed the page before finishing (it can be opened again); none: nothing to wait for. */
export type SignInState = { state: 'waiting' | 'left' | 'none' } | { state: 'done'; bankId: number }

/**
 * Looks at how the sign-in went, and saves the bank once it's connected. It also runs at each
 * sync, so a sign-in you finished after closing Wallet or the dialog isn't lost.
 */
export const checkSignIn = (db: Database): Promise<SignInState> => exclusive(async () => {
  const saved = await getSetting(db, SIGN_IN)
  if (!saved) return { state: 'none' }
  const { token, bankId, startedAt, done } = JSON.parse(saved) as { token: string; bankId: number | null; startedAt: number; done?: number }
  const forget = () => db.delete(settings).where(eq(settings.key, SIGN_IN))
  if (Date.now() - startedAt > SIGN_IN_EXPIRES) {
    await forget()
    return { state: 'none' }
  }
  const keys = await loadKeys(db)
  /** Remembered, as a sync may notice it before the dialog that's waiting for it does. */
  const finish = (id: number) => setSetting(db, SIGN_IN, JSON.stringify({ startedAt, done: id }))
  if (done !== undefined) {
    const [bank] = await db.select().from(plaidBanks).where(eq(plaidBanks.id, done))
    if (!bank) {
      await forget()
      return { state: 'none' }
    }
    if (!await db.$count(plaidAccounts, eq(plaidAccounts.bankId, bank.id))) await refreshAccounts(db, keys, bank.id, await decryptSecret(bank.accessToken))
    return { state: 'done', bankId: done }
  }
  const result = await signInResult(keys, await decryptSecret(token))

  if (bankId !== null) {
    if (!result.finished) return { state: 'waiting' }
    const [bank] = await db.select().from(plaidBanks).where(eq(plaidBanks.id, bankId))
    if (!bank) {
      await forget()
      return { state: 'none' }
    }
    const accessToken = await decryptSecret(bank.accessToken)
    if ((await getItem(keys, accessToken)).error) return { state: 'left' }
    await refreshAccounts(db, keys, bank.id, accessToken)
    await db.update(plaidBanks).set({ status: 'active', attemptedAt: null }).where(eq(plaidBanks.id, bank.id))
    await finish(bank.id)
    return { state: 'done', bankId }
  }

  if (!result.connected.length) return { state: result.finished ? 'left' : 'waiting' }
  let connected = 0
  for (const { publicToken, institutionId, name } of result.connected) {
    const { accessToken, itemId } = await exchangeToken(keys, publicToken)
    await db.insert(plaidBanks).values({ itemId, institutionId, name, accessToken: await encryptSecret(accessToken) }).onConflictDoNothing()
    const [bank] = await db.select().from(plaidBanks).where(eq(plaidBanks.itemId, itemId))
    connected = bank.id
  }
  await setSetting(db, CONNECTIONS_USED, String(Number(await getSetting(db, CONNECTIONS_USED) ?? 0) + result.connected.length))
  await finish(connected)
  const bank = await findBank(db, connected)
  await refreshAccounts(db, keys, bank.id, await decryptSecret(bank.accessToken))
  return { state: 'done', bankId: connected }
})

async function findBank(db: Database, id: number): Promise<Bank> {
  const [bank] = await db.select().from(plaidBanks).where(eq(plaidBanks.id, id))
  if (!bank) throw new Error('That bank is no longer connected.')
  return bank
}

/** Lists the bank's accounts; ones already known keep the Wallet account they're matched to. */
async function refreshAccounts(db: Database, keys: PlaidKeys, bankId: number, accessToken: string) {
  for (const account of await getAccounts(keys, accessToken)) {
    const accountType = accountTypeOf(account)
    if (!accountType) continue
    const details = { bankId, name: account.official_name || account.name, lastFour: account.mask?.slice(-4) || null, accountType, currency: account.balances?.iso_currency_code ?? null }
    await db.insert(plaidAccounts).values({ ...details, plaidAccountId: account.account_id }).onConflictDoUpdate({ target: plaidAccounts.plaidAccountId, set: details })
  }
}

// ---------- Matching accounts ----------

/** The Wallet account (by id) each of the bank's accounts syncs into, 'new' for a new one, or null to not sync it. */
export type AccountMatches = Record<number, number | 'new' | null>

export const saveMatches = (db: Database, bankId: number, matches: AccountMatches, currency: string) => exclusive(async () => {
  const bank = await findBank(db, bankId)
  const [known, others, wallet] = await Promise.all([
    db.select().from(plaidAccounts).where(eq(plaidAccounts.bankId, bankId)),
    db.select({ account: plaidAccounts, status: plaidBanks.status }).from(plaidAccounts).innerJoin(plaidBanks, eq(plaidBanks.id, plaidAccounts.bankId)).where(and(ne(plaidAccounts.bankId, bankId), isNotNull(plaidAccounts.accountId))),
    db.select().from(financialAccounts),
  ])
  const changed = known.filter(account => account.id in matches && matches[account.id] !== account.accountId)
  const chosen = new Set<number>()
  for (const account of known) {
    const target = account.id in matches ? matches[account.id] : account.accountId
    if (typeof target !== 'number') continue
    const into = wallet.find(item => item.id === target)
    if (!into || into.active === false) throw new Error('Choose an open account.')
    if (chosen.has(target) || others.some(other => other.status === 'active' && other.account.accountId === target)) throw new Error(`${into.nickname} can sync with only one account.`)
    chosen.add(target)
  }
  if (!changed.length) return

  await db.transaction(async tx => {
    for (const account of changed) {
      if (account.accountId === null) continue
      // Matched to the wrong account: what was brought in moves out, and comes in again below.
      if (matches[account.id] !== null) await tx.delete(transactions).where(and(eq(transactions.accountId, account.accountId), isNotNull(transactions.plaidId)))
      await stopSyncing(tx, account.accountId)
    }
    for (const account of changed) {
      const target = matches[account.id]
      if (target === null) continue
      let accountId = target
      // Taken over from a connection that stopped, as when you connect the same bank anew.
      if (accountId !== 'new') await stopSyncing(tx, accountId)
      if (accountId === 'new') {
        const [created] = await tx.insert(financialAccounts)
          .values({ nickname: account.name, institution: bank.name, accountType: account.accountType, lastFour: account.lastFour, currency, active: true })
          .returning({ id: financialAccounts.id })
        accountId = created.id
      }
      const dates = (await tx.select({ date: transactions.date }).from(transactions).where(eq(transactions.accountId, accountId))).map(row => row.date.slice(0, 10)).sort()
      await tx.update(plaidAccounts).set({ accountId, startDate: dates.length ? addDays(dates[dates.length - 1], 1) : null }).where(eq(plaidAccounts.id, account.id))
    }
    // A connection that ended and syncs nothing any more has no use.
    for (const gone of await tx.select().from(plaidBanks).where(and(ne(plaidBanks.id, bankId), eq(plaidBanks.status, 'gone')))) {
      if (!await tx.$count(plaidAccounts, and(eq(plaidAccounts.bankId, gone.id), isNotNull(plaidAccounts.accountId)))) await tx.delete(plaidBanks).where(eq(plaidBanks.id, gone.id))
    }
    // Read Plaid's list from the start again, for the accounts that were left out until now.
    await tx.update(plaidBanks).set({ cursor: null, attemptedAt: null, historyReady: false }).where(eq(plaidBanks.id, bankId))
  })
})

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

/** Keeps the account's transactions, as if they had been imported. */
async function stopSyncing(tx: Transaction, accountId: number) {
  await tx.update(transactions).set({ plaidId: null }).where(and(eq(transactions.accountId, accountId), isNotNull(transactions.plaidId)))
  await tx.delete(plaidHeld).where(eq(plaidHeld.accountId, accountId))
  await tx.update(plaidAccounts).set({ accountId: null, startDate: null }).where(eq(plaidAccounts.accountId, accountId))
}

/** For an account you close: its bank stays connected, but nothing more comes in for it. */
export const stopSyncingAccount = (db: Database, accountId: number) => exclusive(() => db.transaction(tx => stopSyncing(tx, accountId)))

/** Whether statements can't be imported into an account right now, because a working sync fills it. */
export async function isSynced(db: Database, accountId: number): Promise<boolean> {
  const rows = await db.select({ status: plaidBanks.status }).from(plaidAccounts).innerJoin(plaidBanks, eq(plaidBanks.id, plaidAccounts.bankId)).where(eq(plaidAccounts.accountId, accountId))
  return rows.some(row => row.status === 'active')
}

/** Ends Plaid's access to the bank. Its transactions stay, unless you ask to delete the ones Plaid brought in. */
export const disconnectBank = (db: Database, bankId: number, deleteTransactions: boolean) => exclusive(async () => {
  const bank = await findBank(db, bankId)
  let ended = true
  try {
    await removeItem(await loadKeys(db), await decryptSecret(bank.accessToken))
  } catch (error) {
    // Offline or a hiccup at Plaid: stop here, or the access would stay open with no way to end it.
    if (error instanceof PlaidError && statusFor(error) === null) throw error
    ended = error instanceof PlaidError && statusFor(error) === 'gone'
  }
  await db.transaction(async tx => {
    for (const { accountId } of await tx.select().from(plaidAccounts).where(eq(plaidAccounts.bankId, bankId))) {
      if (accountId === null) continue
      if (deleteTransactions) await tx.delete(transactions).where(and(eq(transactions.accountId, accountId), isNotNull(transactions.plaidId)))
      await stopSyncing(tx, accountId)
    }
    await tx.delete(plaidAccounts).where(eq(plaidAccounts.bankId, bankId))
    await tx.delete(plaidBanks).where(eq(plaidBanks.id, bankId))
  })
  return { name: bank.name, ended }
})

// ---------- Syncing ----------

/** What an error says about the connection, or null when it should pass by itself. */
export function statusFor(error: unknown): Exclude<BankStatus, 'active' | 'stale'> | null {
  if (error instanceof SecretsUnavailable) return 'unreadable'
  if (!(error instanceof PlaidError)) return null
  if (error.code === 'INVALID_ACCESS_TOKEN' || error.code === 'ITEM_NOT_FOUND') return 'gone'
  if (error.code === 'INVALID_API_KEYS' || error.code === 'UNAUTHORIZED_ENVIRONMENT') return 'keys'
  // Everything else about the connection itself is fixed by signing in again.
  return error.type === 'ITEM_ERROR' && error.code !== 'PRODUCT_NOT_READY' ? 'login' : null
}

export type SyncResult = {
  /** Transactions brought in, by bank. */
  added: Array<{ bank: string; count: number }>
  uncategorized: number
  /** Possible duplicates held back for review. */
  held: number
  /** Something changed, so the dashboard should reload. */
  changed: boolean
  /** Why a bank couldn't be read this time, when signing in again isn't the answer. */
  problem: string | null
}

/** Brings in what's new. Unless `force`, skips banks that were synced within the hour. */
export const syncBanks = (db: Database, { userName, currency, force = false }: { userName: string; currency: string; force?: boolean }) => exclusive(async (): Promise<SyncResult> => {
  const result: SyncResult = { added: [], uncategorized: 0, held: 0, changed: false, problem: null }
  const banks = await db.select().from(plaidBanks).orderBy(asc(plaidBanks.id))
  for (const bank of banks) {
    const recent = bank.attemptedAt !== null && Date.now() - Date.parse(bank.attemptedAt) < AUTO_SYNC_EVERY
    if (!force && recent && (bank.historyReady || bank.status !== 'active')) continue
    const now = new Date().toISOString()
    try {
      const keys = await loadKeys(db)
      const accessToken = await decryptSecret(bank.accessToken)
      const changes = await getChanges(keys, accessToken, bank.cursor)
      const counts = await applyChanges(db, bank, changes, { userName, currency })
      // Plaid keeps answering with what it has after a bank stops letting it in, so ask about that too.
      const item = await getItem(keys, accessToken)
      const status = item.error ? statusFor(item.error) ?? 'active' : 'active'
      await db.update(plaidBanks).set({
        status, attemptedAt: now, syncedAt: now, consentExpiresAt: item.consentExpiresAt,
        ...(status === 'active' || item.updatedAt ? { dataThrough: item.updatedAt ?? now } : {}),
      }).where(eq(plaidBanks.id, bank.id))
      if (counts.added) result.added.push({ bank: bank.name, count: counts.added })
      result.uncategorized += counts.uncategorized
      result.held += counts.held
      result.changed = true
    } catch (error) {
      let status: BankStatus | null = statusFor(error)
      if (status === null) {
        if (!(error instanceof PlaidError)) throw error
        result.problem = `${bank.name}: ${error.message}`
        if (bank.status === 'active' && Date.now() - Date.parse(bank.syncedAt ?? bank.createdAt) > STALE_AFTER) status = 'stale'
      } else if (error instanceof SecretsUnavailable) result.problem = error.message
      if (status !== null && status !== bank.status) result.changed = true
      await db.update(plaidBanks).set({ attemptedAt: now, ...(status ? { status } : {}) }).where(eq(plaidBanks.id, bank.id))
    }
  }
  return result
})

/** Saves one bank's changes and how far they've been read, all or nothing. */
async function applyChanges(db: Database, bank: Bank, changes: PlaidChanges, { userName, currency }: { userName: string; currency: string }) {
  const synced = (await db.select().from(plaidAccounts).where(eq(plaidAccounts.bankId, bank.id))).filter(account => account.accountId !== null)
  const byPlaidAccount = new Map(synced.map(account => [account.plaidAccountId, account]))
  const startOf = new Map(synced.map(account => [account.accountId!, account.startDate]))
  const wallet = new Map((await db.select().from(financialAccounts)).map(account => [account.id, account]))
  const history = await db.select().from(transactions)
  const held = new Map((await db.select().from(plaidHeld)).map(row => [row.plaidId, row]))

  const isZelleToSelf = zelleToSelf([userName, ...holderNamesFromText(history.map(row => row.description))].filter(Boolean))
  const categories = await db.select().from(expenseCategories)
  const rules = learnFromHistory(history.map(toTransactionData))
  const options = { categoryIds: new Map(categories.map(row => [row.name.trim().toLowerCase(), row.id])), platformLimit: (await loadSettings(db)).platformLimit, edits: editsByKey(await loadRuleEdits(db)) }

  // What Plaid sent for the accounts you sync.
  const incoming = new Map<string, { accountId: number; row: PlaidRow }>()
  for (const t of changes.transactions) {
    const account = byPlaidAccount.get(t.account_id)
    if (!account || t.pending || (t.iso_currency_code && t.iso_currency_code !== currency)) continue
    const row = toPlaidRow(t, wallet.get(account.accountId!)?.accountType ?? account.accountType, isZelleToSelf)
    if (row) incoming.set(t.transaction_id, { accountId: account.accountId!, row })
  }

  const removedRows = new Map(history.filter(row => row.plaidId && changes.removed.includes(row.plaidId)).map(row => [row.id, row]))
  const walletRows = new Map(history.map(row => [row.id, row]))
  // A match whose transaction is gone (you undid its import, or moved it) isn't a duplicate any more.
  const dropped = new Set(changes.removed.filter(id => held.has(id)))
  for (const [plaidId, item] of held) {
    if (!startOf.has(item.accountId) || dropped.has(plaidId)) continue
    const match = walletRows.get(item.transactionId)
    if (match && match.accountId === item.accountId) continue
    dropped.add(plaidId)
    if (!incoming.has(plaidId)) incoming.set(plaidId, { accountId: item.accountId, row: JSON.parse(item.data) as PlaidRow })
  }
  const matchedRows = new Set([...held].filter(([plaidId]) => !dropped.has(plaidId)).map(([, item]) => item.transactionId))

  const counts = { added: 0, uncategorized: 0, held: 0 }
  await db.transaction(async tx => {
    for (const plaidId of dropped) await tx.delete(plaidHeld).where(eq(plaidHeld.plaidId, plaidId))

    const byPlaidId = new Map(history.filter(row => row.plaidId).map(row => [row.plaidId!, row]))
    const externalIds = new Set(history.map(row => row.externalId).filter(Boolean))
    /** Numbered like an import's rows, so importing a statement recognises an identical one. */
    const externalIdFor = (accountId: number, row: PlaidRow) => {
      for (let n = 1; ; n++) {
        const id = `${accountId}|${rowKey(row)}|${n}`
        if (externalIds.has(id)) continue
        externalIds.add(id)
        return id
      }
    }
    /** Corrects a transaction's details, keeping its category and everything else you did to it. */
    const correct = async (saved: typeof transactions.$inferSelect, plaidId: string, row: PlaidRow) => {
      const same = saved.plaidId === plaidId && rowKey(toTransactionData(saved)) === rowKey(row)
      if (same) return
      const kind = saved.direction === row.direction ? saved.kind : row.kind
      const mine = canReimburse({ kind, direction: row.direction })
      const shares = parseShares(saved.countedIn)
      if (saved.externalId) externalIds.delete(saved.externalId)
      await tx.update(transactions).set({
        plaidId, date: `${row.date}T12:00:00.000Z`, description: row.description, amount: row.amount, direction: row.direction, kind,
        categoryId: kind === 'transfer' || kind === 'income' ? null : saved.categoryId,
        reimbursed: saved.reimbursed && mine ? Math.min(saved.reimbursed, row.amount) : null,
        countedIn: shares.length && mine ? JSON.stringify(resizeShares(shares, row.amount)) : null,
        externalId: externalIdFor(saved.accountId, row),
      }).where(eq(transactions.id, saved.id))
    }

    for (const [accountId, startDate] of startOf) {
      const fresh: Array<{ plaidId: string; row: PlaidRow }> = []
      for (const [plaidId, item] of incoming) {
        if (item.accountId !== accountId) continue
        const saved = byPlaidId.get(plaidId)
        if (saved) await correct(saved, plaidId, item.row)
        else if (held.has(plaidId) && !dropped.has(plaidId)) await tx.update(plaidHeld).set({ data: JSON.stringify(item.row) }).where(eq(plaidHeld.plaidId, plaidId))
        else fresh.push({ plaidId, row: item.row })
      }
      // Plaid sometimes replaces a transaction with the same one under a new id.
      for (const [id, saved] of removedRows) {
        if (saved.accountId !== accountId) continue
        const index = fresh.findIndex(({ row }) => rowKey(row) === rowKey(toTransactionData(saved)))
        if (index === -1) continue
        await correct(saved, fresh[index].plaidId, fresh[index].row)
        fresh.splice(index, 1)
        removedRows.delete(id)
      }
      const candidates = history.filter(row => row.accountId === accountId && row.plaidId === null && !matchedRows.has(row.id))
      const matches = pairDuplicates(
        fresh.map(({ row }) => ({ ...row, dates: [row.date, row.posted] })),
        candidates.map(row => ({ ...row, dates: [row.date.slice(0, 10)] })),
      )
      for (const [index, { plaidId, row }] of fresh.entries()) {
        const match = matches.get(index)
        const early = startDate !== null && row.posted < startDate
        if (match) {
          // Before the start date everything is yours already, so there is nothing to review.
          if (early && row.posted < addDays(startDate, -REMEMBER_DAYS)) continue
          const status = match.sure || early ? 'skipped' : 'review'
          await tx.insert(plaidHeld).values({ plaidId, accountId, transactionId: candidates[match.index].id, status, data: JSON.stringify(row) })
          if (status === 'review') counts.held += 1
          continue
        }
        if (early) continue
        const resolved = resolveImportRow({ ...row, accountId }, rules, options)
        await tx.insert(transactions).values(newTransaction(accountId, plaidId, row, resolved, externalIdFor(accountId, row)))
        counts.added += 1
        if (choiceOf(resolved) === '') counts.uncategorized += 1
      }
    }
    if (removedRows.size) await tx.delete(transactions).where(inArray(transactions.id, [...removedRows.keys()]))
    await tx.update(plaidBanks).set({ cursor: changes.cursor, historyReady: changes.historyReady }).where(eq(plaidBanks.id, bank.id))
  })
  return counts
}

const newTransaction = (accountId: number, plaidId: string, row: PlaidRow, { kind, categoryId }: Pick<typeof transactions.$inferInsert, 'kind' | 'categoryId'>, externalId: string) => ({
  accountId, plaidId, source: 'plaid' as const, date: `${row.date}T12:00:00.000Z`, description: row.description, amount: row.amount, direction: row.direction,
  kind, categoryId: kind === 'transfer' ? null : categoryId, bankCategory: row.category || null, externalId, handSet: false,
})

// ---------- Possible duplicates ----------

/** Saves your answers: ids to bring in anyway, and ids that are the same transaction. */
export const resolveHeld = (db: Database, answers: { add: string[]; skip: string[] }) => exclusive(async () => {
  const rows = (await db.select().from(plaidHeld).where(eq(plaidHeld.status, 'review')))
  const adding = rows.filter(row => answers.add.includes(row.plaidId))
  const history = await db.select().from(transactions)
  const rules = learnFromHistory(history.map(toTransactionData))
  const categories = await db.select().from(expenseCategories)
  const options = { categoryIds: new Map(categories.map(row => [row.name.trim().toLowerCase(), row.id])), platformLimit: (await loadSettings(db)).platformLimit, edits: editsByKey(await loadRuleEdits(db)) }
  const externalIds = new Set(history.map(row => row.externalId))
  await db.transaction(async tx => {
    for (const { plaidId, accountId, data } of adding) {
      const row = JSON.parse(data) as PlaidRow
      let n = 1
      while (externalIds.has(`${accountId}|${rowKey(row)}|${n}`)) n += 1
      const externalId = `${accountId}|${rowKey(row)}|${n}`
      externalIds.add(externalId)
      await tx.insert(transactions).values(newTransaction(accountId, plaidId, row, resolveImportRow({ ...row, accountId }, rules, options), externalId))
      await tx.delete(plaidHeld).where(eq(plaidHeld.plaidId, plaidId))
    }
    const skipping = rows.filter(row => answers.skip.includes(row.plaidId)).map(row => row.plaidId)
    if (skipping.length) await tx.update(plaidHeld).set({ status: 'skipped' }).where(inArray(plaidHeld.plaidId, skipping))
  })
  return adding.length
})

// ---------- For the dashboard ----------

export type BankData = {
  id: number
  name: string
  status: BankStatus
  /** ISO time of the last successful sync ('' if none yet). */
  syncedAt: string
  /** Plaid is still collecting older transactions. */
  collecting: boolean
  /** YYYY-MM-DD: when the bank will ask you to sign in again ('' if it didn't say). */
  consentExpires: string
  /** The bank's accounts, the Wallet account each syncs into, and how many transactions this connection brought there. */
  accounts: Array<{ id: number; name: string; lastFour: string; accountType: typeof plaidAccounts.$inferSelect['accountType']; currency: string; accountId: number | null; fromPlaid: number }>
}

/** A transaction Plaid sent that looks like one already in Wallet. */
export type HeldData = { plaidId: string; accountId: number; row: Pick<PlaidRow, 'date' | 'description' | 'amount' | 'direction'>; match: Pick<PlaidRow, 'date' | 'description'> }

export type BanksData = { hasKeys: boolean; /** A bank sign-in was started and hasn't been picked up yet. */ signingIn: boolean; connectionsUsed: number; list: BankData[]; held: HeldData[] }

/** What the dashboard shows about your banks. Never the keys or access tokens. */
export async function loadBanks(db: Database): Promise<BanksData & { syncedThrough: Map<number, string> }> {
  const [banks, accounts, held, keys, used, signIn, synced] = await Promise.all([
    db.select().from(plaidBanks).orderBy(asc(plaidBanks.name), asc(plaidBanks.id)),
    db.select().from(plaidAccounts).orderBy(asc(plaidAccounts.id)),
    db.select({ held: plaidHeld, match: transactions }).from(plaidHeld).innerJoin(transactions, eq(transactions.id, plaidHeld.transactionId)).where(eq(plaidHeld.status, 'review')),
    getSetting(db, PLAID_KEYS),
    getSetting(db, CONNECTIONS_USED),
    getSetting(db, SIGN_IN),
    db.select({ accountId: transactions.accountId, count: count() }).from(transactions).where(isNotNull(transactions.plaidId)).groupBy(transactions.accountId),
  ])
  const fromPlaid = new Map(synced.map(row => [row.accountId, row.count]))
  const dataThrough = new Map(banks.map(bank => [bank.id, bank.dataThrough ? localToday(new Date(bank.dataThrough)) : '']))
  return {
    hasKeys: keys !== null,
    signingIn: signIn !== null && !('done' in JSON.parse(signIn)),
    connectionsUsed: Number(used ?? 0),
    list: banks.map(bank => ({
      id: bank.id, name: bank.name, status: bank.status, syncedAt: bank.syncedAt ?? '', consentExpires: bank.consentExpiresAt?.slice(0, 10) ?? '',
      collecting: bank.status === 'active' && !bank.historyReady && accounts.some(account => account.bankId === bank.id && account.accountId !== null),
      accounts: accounts.filter(account => account.bankId === bank.id).map(({ id, name, lastFour, accountType, currency, accountId }) => ({ id, name, lastFour: lastFour ?? '', accountType, currency: currency ?? '', accountId, fromPlaid: accountId === null ? 0 : fromPlaid.get(accountId) ?? 0 })),
    })),
    held: held.map(({ held: { plaidId, accountId, data }, match }) => {
      const { date, description, amount, direction } = JSON.parse(data) as PlaidRow
      return { plaidId, accountId, row: { date, description, amount, direction }, match: { date: match.date.slice(0, 10), description: match.description } }
    }).sort((a, b) => b.row.date.localeCompare(a.row.date)),
    syncedThrough: new Map(accounts.filter(account => account.accountId !== null && dataThrough.get(account.bankId)).map(account => [account.accountId!, dataThrough.get(account.bankId)!])),
  }
}
