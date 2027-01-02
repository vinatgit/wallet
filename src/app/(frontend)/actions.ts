'use server'

import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import {
  ACCOUNT_TYPES,
  backUpDatabase,
  categoryRules,
  merchantGroups,
  expenseCategories,
  financialAccounts,
  getDb,
  holdingBalances,
  holdings,
  media,
  settings,
  statements,
  taxReturns,
  taxReturnsOtherIncome,
  transactions,
  type Database,
  admins,
} from '@/db'
import { resizeShares, sharesProblem, type MonthShare } from '@/lib/month-split'
import { applyChoice, canReimburse, choiceOf, isValidChoice } from '@/lib/categorize'
import { holderNamesFromText, parseStatementCSV, rowKey } from '@/lib/statement-import'
import { editsByKey, learnFromHistory, resolveImportRow } from '@/lib/learning'
import { merchantKey, platformOf } from '@/lib/similar'
import { checkPassword, hashPassword, normalizeEmail, verifyPassword } from '@/lib/auth'
import { run, signedIn } from '@/lib/action-helpers'
import { isSynced, stopSyncingAccount } from '@/lib/bank-sync'
import { startSession } from '@/lib/session'
import { taxFormsFor } from '@/lib/tax-forms'
import { deleteUpload, readUpload, saveUpload } from '@/lib/uploads'
import { planRecheck, type RecheckPlan, type SavedStatement } from '@/lib/recheck'
import { isLoneReversal } from '@/lib/reversed'
import { STATUS_PREFIX, applyStatusLabels, labelsByKey, statusKey, statusName, statusSource, type StatusLabel } from '@/lib/status-labels'
import { recurringReview, type RecurringReview } from '@/lib/recurring'
import { PLATFORM_LIMIT_KEY, REVIEWED_PREFIX, KEPT_PREFIX, cardBenefitsKey, keptKey, leftOutKey, loadLeftOut, loadRuleEdits, loadSettings, loadStatusLabels, loadWalletData, toTransactionData, type WalletData } from '@/lib/wallet-data'
import { accountFreshness } from '@/lib/account-freshness'
import { KEPT_SEPARATE_PREFIX, builtInGroup } from '@/lib/merchant-groups'

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

const SYNCED_ACCOUNT = 'This account is synced by Plaid, so it can’t take statements. You can import into it again if its connection stops working.'

const CATEGORY_COLORS = ['#314b5c', '#4e7980', '#d88d5b', '#8c76a3', '#c5a14d', '#6f8f5b', '#b5677a', '#5b7fa8', '#a9b2b5']

/** A row that must exist, e.g. the statement being undone. */
function found<T>(row: T | undefined): T {
  if (!row) throw new Error('Not Found')
  return row
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim()

/** The categories picked in the import preview: row position → choice. Anything unreadable or unknown is ignored. */
function pickedChoices(json: string, knownCategoryIds: Set<number>) {
  const picked = new Map<number, string>()
  if (!json) return picked
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return picked
  }
  if (!parsed || typeof parsed !== 'object') return picked
  for (const [index, choice] of Object.entries(parsed)) {
    if (!/^\d+$/.test(index) || typeof choice !== 'string' || !isValidChoice(choice)) continue
    if (/^\d+$/.test(choice) && !knownCategoryIds.has(Number(choice))) continue
    picked.set(Number(index), choice)
  }
  return picked
}

/** The rows left out in the import preview, by position in the file. Anything unreadable is ignored. */
function leftOutRows(json: string) {
  try {
    const parsed: unknown = JSON.parse(json || '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter(index => Number.isInteger(index)) as number[] : [])
  } catch {
    return new Set<number>()
  }
}

// ---------- Statement import ----------

/** An import's result, with the recurring charges to review as the dialog's last step (see src/lib/recurring.ts). */
export type ImportResult = { ok: true; message: string; review: RecurringReview } | { ok: false; error: string }

export async function importStatement(form: FormData): Promise<ImportResult> {
  return run(async () => {
    const { db, userName, account: owner } = await signedIn()
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) throw new Error('Choose a CSV file to import.')
    if (file.size > 10 * 1024 * 1024) throw new Error('The CSV must be smaller than 10 MB.')

    const source = await file.text()
    // Your name (and names on accounts already imported) lets the parser spot Zelle transfers to yourself.
    const history = await db.select().from(transactions)
    const holderNames = [userName, ...holderNamesFromText(history.map(row => row.description))].filter(Boolean)
    const { preview, transactions: rows } = parseStatementCSV(source, file.name, { holderNames })

    // Resolve the account: an existing one, or a new one described in the form.
    let accountId = Number(text(form, 'accountId')) || null
    if (!accountId) {
      const nickname = text(form, 'accountNickname')
      const institution = text(form, 'accountInstitution')
      const accountType = text(form, 'accountType')
      if (!nickname || !institution) throw new Error('Give the new account a nickname and institution.')
      if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) throw new Error('Choose an account type.')
      const [account] = await db
        .insert(financialAccounts)
        .values({
          nickname,
          institution,
          accountType: accountType as (typeof ACCOUNT_TYPES)[number],
          lastFour: text(form, 'accountLastFour').slice(0, 4) || null,
          currency: owner.currency,
          active: true,
        })
        .returning({ id: financialAccounts.id })
      accountId = account.id
    } else {
      found((await db.select({ id: financialAccounts.id }).from(financialAccounts).where(eq(financialAccounts.id, accountId)))[0])
      if (await isSynced(db, accountId)) throw new Error(SYNCED_ACCOUNT)
    }

    // Keep the original file in the uploads folder for your records.
    const data = Buffer.from(source, 'utf8')
    const filename = await saveUpload(file.name, data)
    const url = `/api/media/file/${encodeURIComponent(filename)}`
    const [saved] = await db
      .insert(media)
      .values({
        alt: file.name,
        url,
        filename,
        mimeType: 'text/csv',
        filesize: data.length,
        originalFilename: filename,
        originalUrl: url,
        originalMimeType: 'text/csv',
        originalFilesize: data.length,
      })
      .returning({ id: media.id })

    const [statement] = await db
      .insert(statements)
      .values({
        displayName: file.name,
        accountId,
        fileId: saved.id,
        periodStart: `${preview.periodStart}T12:00:00.000Z`,
        periodEnd: `${preview.periodEnd}T12:00:00.000Z`,
        status: 'review',
        importedCount: 0,
        skippedCount: preview.skippedRows,
      })
      .returning({ id: statements.id })

    // Skip rows already imported for this account (e.g. overlapping statements).
    const seen = new Set(history.filter(row => row.accountId === accountId).map(row => row.externalId).filter(Boolean))

    // Map the bank's category names onto your existing categories. Imports never create
    // categories; a bank category you don't have comes in as Uncategorized.
    const categories = await db.select().from(expenseCategories)
    const categoryIds = new Map(categories.map(row => [row.name.trim().toLowerCase(), row.id]))

    // Reuse your past categorization where your own choices are clear (see src/lib/learning.ts).
    const rules = learnFromHistory(history.map(row => ({
      description: row.description,
      merchant: row.merchant ?? '',
      kind: row.kind,
      categoryId: row.categoryId,
      amount: row.amount,
      direction: row.direction,
      manual: Boolean(row.handSet),
      bankCategory: row.bankCategory ?? '',
      accountId: row.accountId,
      date: row.date.slice(0, 10),
    })))
    const { platformLimit } = await loadSettings(db)
    const edits = editsByKey(await loadRuleEdits(db))
    const knownCategoryIds = new Set(categories.map(row => row.id))
    // Categories you picked in the preview, by the row's position in the file.
    const picked = pickedChoices(text(form, 'choices'), knownCategoryIds)
    let learnedCount = 0
    // Rows you left out in the preview, and rows whose status you always skip.
    const leftOut = leftOutRows(text(form, 'leftOut'))
    const leftOutKeys: string[] = []
    // Of those, rows the preview left out because a bank sync already brought them in.
    const syncedRows = leftOutRows(text(form, 'synced'))
    let syncedSkipped = 0
    // Reversed charges stay out by themselves, so they aren't remembered as your choice: a later
    // file may have the refund too. Ones you import anyway are, so a re-check doesn't remove them.
    let reversedSkipped = 0
    const keptKeys: string[] = []
    const labels = labelsByKey(await loadStatusLabels(db))
    let labelSkipped = 0

    const occurrences = new Map<string, number>()
    const newRows: Array<typeof transactions.$inferInsert> = []
    let duplicates = 0
    for (const [index, row] of rows.entries()) {
      if (row.unknownStatus && labels.get(statusKey(statusSource(preview), row.unknownStatus)) === 'skip') {
        labelSkipped += 1
        continue
      }
      if (leftOut.has(index)) {
        if (isLoneReversal(row)) reversedSkipped += 1
        else {
          leftOutKeys.push(rowKey(row))
          if (syncedRows.has(index)) syncedSkipped += 1
        }
        continue
      }
      // Identical rows within one file are legitimate (two coffees, same day), so number them.
      const baseKey = `${accountId}|${rowKey(row)}`
      const occurrence = (occurrences.get(baseKey) ?? 0) + 1
      occurrences.set(baseKey, occurrence)
      const externalId = `${baseKey}|${occurrence}`
      if (seen.has(externalId)) {
        duplicates += 1
        continue
      }
      if (isLoneReversal(row)) keptKeys.push(rowKey(row))

      const choice = picked.get(index)
      const resolved = resolveImportRow({ ...row, accountId }, rules, { categoryIds, platformLimit, edits })
      const { kind, categoryId } = choice === undefined ? resolved : applyChoice(row, choice)
      if (choice === undefined && (resolved.source === 'pinned' || resolved.source === 'amount' || resolved.source === 'merchant' || resolved.source === 'bank')) learnedCount += 1

      newRows.push({
        accountId,
        statementId: statement.id,
        date: `${row.date}T12:00:00.000Z`,
        description: row.description,
        amount: row.amount,
        direction: row.direction,
        kind,
        // Transfers move money between your own accounts, so they never carry a spending category.
        categoryId: kind === 'transfer' ? null : categoryId,
        bankCategory: row.category || null,
        externalId,
        // A category you picked in the preview is your own choice; one the app filled in is not.
        handSet: choice !== undefined && choice !== '',
      })
    }

    // All rows or none, so a failed import never leaves half a statement behind.
    try {
      await db.transaction(async tx => {
        for (let start = 0; start < newRows.length; start += 200) await tx.insert(transactions).values(newRows.slice(start, start + 200))
        // Remembered, so an overlapping statement or a re-check doesn't bring them back.
        if (leftOutKeys.length) await tx.insert(settings).values({ key: leftOutKey(statement.id), value: JSON.stringify(leftOutKeys) })
        if (keptKeys.length) await tx.insert(settings).values({ key: keptKey(statement.id), value: JSON.stringify(keptKeys) })
      })
    } catch (error) {
      await db.update(statements).set({ status: 'failed', importedCount: 0 }).where(eq(statements.id, statement.id))
      throw error
    }
    const imported = newRows.length

    await db
      .update(statements)
      .set({ status: 'imported', importedCount: imported, skippedCount: preview.skippedRows + duplicates + labelSkipped + reversedSkipped + leftOutKeys.length })
      .where(eq(statements.id, statement.id))

    const parts = [`Imported ${imported} transaction${imported === 1 ? '' : 's'}`]
    if (learnedCount) parts.push(`${learnedCount} categorized from your past choices`)
    if (duplicates) parts.push(`skipped ${duplicates} already imported`)
    if (syncedSkipped) parts.push(`skipped ${syncedSkipped} possible duplicate${syncedSkipped === 1 ? '' : 's'} from Plaid`)
    if (leftOutKeys.length > syncedSkipped) parts.push(`skipped ${leftOutKeys.length - syncedSkipped} you chose not to import`)
    if (reversedSkipped) parts.push(`skipped ${reversedSkipped} reversed`)
    const wallet = await loadWalletData(db)
    return { ok: true, message: `${parts.join(', ')}.${stillBehind(wallet, accountId)}`, review: recurringReview(wallet.transactions, wallet.reviewedCharges) }
  })
}

/** After an import: the other accounts whose data is out of date, as a sentence to add to the message ('' if none). */
function stillBehind(data: WalletData, importedAccountId: number | null): string {
  const { byAccount } = accountFreshness(data.accounts, data.transactions)
  const behind = data.accounts.filter(account => account.id !== importedAccountId && !account.closed && byAccount.get(account.id)?.behind)
  if (!behind.length) return ''
  const day = (value: string) => new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const names = behind.slice(0, 3).map(account => `${account.nickname} (through ${day(byAccount.get(account.id)!.coveredThrough)})`)
  const more = behind.length > 3 ? ` and ${behind.length - 3} more` : ''
  return ` Still behind: ${names.join(', ')}${more}. Import them, or mark “No new activity”.`
}

// ---------- Your account (the sign-in) ----------

export async function updateProfile(input: { name: string; email: string }): Promise<ActionResult> {
  return run(async () => {
    const { db, account } = await signedIn()
    const name = input.name.trim()
    const email = normalizeEmail(input.email)
    if (!name) throw new Error('Please enter your name.')
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.')
    await db.update(admins).set({ name, email }).where(eq(admins.id, account.id))
    return { ok: true, message: 'Saved your details.' }
  })
}

/** Changes the password. Every other signed-in browser or phone has to sign in again. */
export async function changePassword(current: string, next: string): Promise<ActionResult> {
  return run(async () => {
    const { db, account } = await signedIn()
    const row = found((await db.select().from(admins).where(eq(admins.id, account.id)))[0])
    if (!(await verifyPassword(current, row))) throw new Error('Your current password is incorrect.')
    checkPassword(next)
    await db.update(admins).set(await hashPassword(next)).where(eq(admins.id, account.id))
    await startSession(account.id)
    return { ok: true, message: 'Changed your password.' }
  })
}

// ---------- Bank and card accounts ----------

export type FinancialAccountInput = { nickname: string; institution: string; accountType: string; lastFour: string }

export async function updateFinancialAccount(id: number, input: FinancialAccountInput): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const nickname = input.nickname.trim()
    const institution = input.institution.trim()
    const lastFour = input.lastFour.trim()
    if (!nickname || !institution) throw new Error('Give the account a nickname and institution.')
    if (!(ACCOUNT_TYPES as readonly string[]).includes(input.accountType)) throw new Error('Choose an account type.')
    if (lastFour && !/^\d{1,4}$/.test(lastFour)) throw new Error('The last four should be up to four digits.')
    const accountType = input.accountType as (typeof ACCOUNT_TYPES)[number]
    found((await db.update(financialAccounts).set({ nickname, institution, accountType, lastFour: lastFour || null }).where(eq(financialAccounts.id, id)).returning())[0])
    return { ok: true, message: `Saved ${nickname}.` }
  })
}

// ---------- Correcting an import ----------

/** Moves every transaction from one statement import to a different account. */
export async function moveStatement(statementId: number, accountId: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const statement = found((await db.select().from(statements).where(eq(statements.id, statementId)))[0])
    if (statement.accountId === accountId) return { ok: true }
    const target = found((await db.select().from(financialAccounts).where(eq(financialAccounts.id, accountId)))[0])

    if (await isSynced(db, accountId)) throw new Error(SYNCED_ACCOUNT)

    const rows = await db.select().from(transactions).where(eq(transactions.statementId, statementId))
    const existing = await db.select({ externalId: transactions.externalId }).from(transactions).where(eq(transactions.accountId, accountId))
    const taken = new Set(existing.map(row => row.externalId).filter(Boolean))

    let moved = 0
    let merged = 0
    await db.transaction(async tx => {
      for (const row of rows) {
        // The duplicate-detection key starts with the account id, so it moves with the row.
        const externalId = row.externalId ? `${accountId}|${row.externalId.split('|').slice(1).join('|')}` : null
        if (externalId && taken.has(externalId)) {
          // Already in the target account (e.g. imported there separately): keep that copy only.
          await tx.delete(transactions).where(eq(transactions.id, row.id))
          merged += 1
          continue
        }
        await tx.update(transactions).set({ accountId, externalId }).where(eq(transactions.id, row.id))
        if (externalId) taken.add(externalId)
        moved += 1
      }
      await tx.update(statements).set({ accountId }).where(eq(statements.id, statementId))
    })

    const parts = [`Moved ${moved} transaction${moved === 1 ? '' : 's'} to ${target.nickname}`]
    if (merged) parts.push(`${merged} already there ${merged === 1 ? 'was' : 'were'} merged`)
    return { ok: true, message: `${parts.join('; ')}.` }
  })
}

/** Deletes a statement import: its transactions, the statement record and the saved CSV file. */
export async function undoStatement(statementId: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const statement = found((await db.select().from(statements).where(eq(statements.id, statementId)))[0])
    const file = (await db.select().from(media).where(eq(media.id, statement.fileId)))[0]
    const removed = await db.transaction(async tx => {
      const rows = await tx.delete(transactions).where(eq(transactions.statementId, statementId)).returning({ id: transactions.id })
      await tx.delete(statements).where(eq(statements.id, statementId))
      await tx.delete(settings).where(inArray(settings.key, [leftOutKey(statementId), keptKey(statementId)]))
      if (file) await tx.delete(media).where(eq(media.id, file.id))
      return rows.length
    })
    // The file may already be gone; the import itself has been removed.
    if (file?.filename) await deleteUpload(file.filename).catch(() => {})
    return { ok: true, message: `Removed ${statement.displayName} and its ${removed} transaction${removed === 1 ? '' : 's'}.` }
  })
}

// ---------- Re-checking past imports ----------

/** What re-reading your statement files would change. The token ties a review to the data it was made from. */
export type RecheckReview = RecheckPlan & { token: string }

async function buildRecheck(db: Database, userName: string, statementId: number | null): Promise<RecheckReview> {
  const [rows, statementRows, mediaRows, categories, { platformLimit }, ruleEdits, statusLabels, leftOut, kept] = await Promise.all([
    db.select().from(transactions).orderBy(asc(transactions.id)),
    db.select().from(statements).where(eq(statements.status, 'imported')).orderBy(asc(statements.id)),
    db.select().from(media),
    db.select().from(expenseCategories),
    loadSettings(db),
    loadRuleEdits(db),
    loadStatusLabels(db),
    loadLeftOut(db),
    loadLeftOut(db, KEPT_PREFIX),
  ])
  const labels = labelsByKey(statusLabels)
  const fileNames = new Map(mediaRows.map(row => [row.id, row.filename]))
  const holderNames = [userName, ...holderNamesFromText(rows.map(row => row.description))].filter(Boolean)
  const files: SavedStatement[] = await Promise.all(statementRows.map(async statement => {
    const filename = fileNames.get(statement.fileId)
    const source = filename ? await readUpload(filename) : null
    let parsed: SavedStatement['parsed'] = null
    try {
      if (source !== null) parsed = applyStatusLabels(parseStatementCSV(source, statement.displayName, { holderNames }), labels)
    } catch {
      // Left as unreadable, so its transactions are kept as they are.
    }
    return { id: statement.id, accountId: statement.accountId, name: statement.displayName, parsed, leftOut: leftOut.get(statement.id), kept: kept.get(statement.id) }
  }))
  if (statementId !== null) found(files.find(file => file.id === statementId))

  const history = rows.map(toTransactionData)
  const categoryIds = new Map(categories.map(row => [row.name.trim().toLowerCase(), row.id]))
  const plan = planRecheck(history, files, learnFromHistory(history), { categoryIds, platformLimit, edits: editsByKey(ruleEdits) }, statementId)
  return { ...plan, token: createHash('sha256').update(JSON.stringify(plan)).digest('hex') }
}

/** Reads your imported files again (or just one) and lists what would change. Changes nothing. */
export async function checkImports(statementId: number | null = null): Promise<{ ok: true; review: RecheckReview } | { ok: false; error: string }> {
  return run(async () => {
    const { db, userName } = await signedIn()
    return { ok: true, review: await buildRecheck(db, userName, statementId) }
  })
}

/**
 * Applies the reviewed changes you kept: `include` holds their ids, `choices` the categories you
 * picked for them. The database is backed up first, and it's all or nothing.
 */
export async function applyRecheck(input: { statementId: number | null; token: string; include: string[]; choices: Record<string, string> }): Promise<ActionResult> {
  return run(async () => {
    const { db, userName } = await signedIn()
    const review = await buildRecheck(db, userName, input.statementId)
    if (review.token !== input.token) throw new Error('Your data has changed since this check. Close it and check again.')
    const wanted = new Set(input.include)
    const items = review.items.filter(item => wanted.has(item.id))
    if (!items.length) return { ok: true }
    const knownCategoryIds = new Set((await db.select({ id: expenseCategories.id }).from(expenseCategories)).map(row => row.id))
    const choices = new Map(Object.entries(input.choices).filter(([, choice]) =>
      typeof choice === 'string' && isValidChoice(choice) && (!/^\d+$/.test(choice) || knownCategoryIds.has(Number(choice)))))

    await backUpDatabase('before-recheck')
    await db.transaction(async tx => {
      for (const item of items) {
        if (!item.after) {
          await tx.delete(transactions).where(eq(transactions.id, item.transactionId!))
          continue
        }
        const { date, description, amount, direction } = item.after
        const choice = choices.get(item.id)
        const { kind, categoryId } = choice === undefined ? item.after : applyChoice(item.after, choice)
        const values = { date: `${date}T12:00:00.000Z`, description, amount, direction, kind, categoryId }
        if (item.transactionId === null) {
          await tx.insert(transactions).values({ ...values, accountId: item.accountId, statementId: item.statementId, bankCategory: item.bankCategory || null, handSet: Boolean(choice), externalId: `${item.accountId}|${rowKey(item.after)}|1` })
          continue
        }
        // A category that stays is still yours; one that was filled in or dropped is not.
        const kept = choiceOf(item.before!) === choiceOf({ kind, categoryId })
        await tx.update(transactions).set({
          ...values,
          handSet: choice === undefined ? kept && item.handSet : choice !== '',
          reimbursed: item.reimbursed > 0 && canReimburse({ kind, direction }) ? Math.min(item.reimbursed, amount) : null,
          countedIn: item.countedIn.length > 0 && canReimburse({ kind, direction }) ? JSON.stringify(resizeShares(item.countedIn, amount)) : null,
        }).where(eq(transactions.id, item.transactionId))
      }

      // Identical rows are numbered from 1 so a later import recognises them. Close any gaps.
      for (const accountId of new Set(items.map(item => item.accountId))) {
        const counts = new Map<string, number>()
        for (const row of await tx.select().from(transactions).where(eq(transactions.accountId, accountId)).orderBy(asc(transactions.id))) {
          const key = `${accountId}|${rowKey(toTransactionData(row))}`
          const number = (counts.get(key) ?? 0) + 1
          counts.set(key, number)
          const externalId = `${key}|${number}`
          if (row.externalId && row.externalId !== externalId) await tx.update(transactions).set({ externalId }).where(eq(transactions.id, row.id))
        }
      }
    })

    const count = (type: string) => items.filter(item => item.type === type).length
    const parts = [[count('remove'), 'removed'], [count('add'), 'added'], [count('change'), 'changed']].filter(([n]) => n).map(([n, verb]) => `${n} ${verb}`)
    return { ok: true, message: `Re-checked your imports: ${parts.join(', ')}. A backup was saved first.` }
  })
}

// ---------- Transactions and categories ----------

/**
 * Sets the category (or Transfer / Income) of some transactions. This counts as your own choice,
 * which imports learn from; `byHand: false` is for putting back a category the app had filled in.
 */
export async function categorizeTransactions(transactionIds: number[], choice: string, byHand = true): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!isValidChoice(choice)) throw new Error('Unknown category.')
    const ids = transactionIds.filter(id => Number.isInteger(id))
    if (!ids.length) return { ok: true }
    if (choice.match(/^\d+$/)) found((await db.select({ id: expenseCategories.id }).from(expenseCategories).where(eq(expenseCategories.id, Number(choice))))[0])
    const rows = await db.select().from(transactions).where(inArray(transactions.id, ids))
    // Each row is updated on its own because the resulting type depends on its direction.
    await db.transaction(async tx => {
      for (const row of rows) {
        const next = applyChoice({ kind: row.kind, direction: row.direction }, choice)
        // A reimbursement or a move/split only applies to spending, so it goes if the row becomes a transfer or income.
        const spending = canReimburse({ kind: next.kind, direction: row.direction })
        const reimbursed = spending ? row.reimbursed : null
        const countedIn = spending ? row.countedIn : null
        await tx.update(transactions).set({ kind: next.kind, categoryId: next.categoryId, reimbursed, countedIn, handSet: byHand && choice !== '' }).where(eq(transactions.id, row.id))
      }
    })
    return ids.length > 1 ? { ok: true, message: `Updated ${rows.length} transactions.` } : { ok: true }
  })
}

/** Records how much of a purchase or fee was paid back to you (or, with null, removes it). Spending counts only the rest. */
export async function setReimbursed(transactionId: number, amount: number | null): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const row = found((await db.select().from(transactions).where(eq(transactions.id, transactionId)))[0])
    const save = (reimbursed: number | null) => db.update(transactions).set({ reimbursed }).where(eq(transactions.id, row.id))
    if (amount === null) {
      await save(null)
      return { ok: true }
    }
    if (!canReimburse(row)) throw new Error('Only purchases and fees can be reimbursed.')
    const cents = Math.round(amount * 100)
    if (!Number.isFinite(amount) || cents <= 0) throw new Error('Enter an amount above zero.')
    if (cents > Math.round(row.amount * 100)) throw new Error('The reimbursement can’t be more than the purchase.')
    await save(cents / 100)
    return { ok: true }
  })
}

/** Counts a purchase or fee in other months than the one it was paid in (or, with null, back in that one). Its date and amount stay. */
export async function moveOrSplit(transactionId: number, shares: MonthShare[] | null): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const row = found((await db.select().from(transactions).where(eq(transactions.id, transactionId)))[0])
    const save = (countedIn: string | null) => db.update(transactions).set({ countedIn }).where(eq(transactions.id, row.id))
    // All of it in the month it was paid is the same as not moving it.
    if (shares === null || (shares.length === 1 && shares[0].month === row.date.slice(0, 7))) {
      await save(null)
      return { ok: true }
    }
    if (!canReimburse(row)) throw new Error('Only purchases and fees can be moved or split.')
    const problem = sharesProblem(row.amount, shares)
    if (problem) throw new Error(problem)
    await save(JSON.stringify(shares.map(share => ({ month: share.month, amount: Math.round(share.amount * 100) / 100 })).sort((a, b) => a.month.localeCompare(b.month))))
    return { ok: true }
  })
}

export type RuleEditInput = {
  /** A merchant name or key, e.g. "Costco" or "costco whse"; '' for everything else on an account. */
  merchant: string
  /** Only for transactions in this account; leave out for every account. */
  accountId?: number | null
  /** An exact amount, or null for the merchant in general. */
  amount: number | null
  direction?: 'debit' | 'credit'
  /** A category id, kind:transfer or kind:income; null turns the rule off. */
  choice: string | null
}

type RuleTarget = { merchant: string; accountId: number | null; direction: 'debit' | 'credit' | null; amountCents: number | null }

/** Finds the rule an input describes: its merchant key, account, direction and amount in cents. */
function ruleTarget(input: Pick<RuleEditInput, 'merchant' | 'amount' | 'direction' | 'accountId'>): RuleTarget {
  const accountId = input.accountId ?? null
  if (accountId !== null && !Number.isInteger(accountId)) throw new Error('Choose an account.')
  if (!input.merchant.trim()) {
    // A rule for everything else on an account.
    if (accountId === null) throw new Error('Enter a merchant name, or choose an account.')
    if (input.amount !== null) throw new Error('An exact amount needs a merchant too.')
    return { merchant: '', accountId, direction: null, amountCents: null }
  }
  const merchant = merchantKey(input.merchant)
  if (!merchant) throw new Error('Enter a merchant name.')
  if (input.amount === null) return { merchant, accountId, direction: null, amountCents: null }
  const amountCents = Math.round(input.amount * 100)
  if (!Number.isFinite(input.amount) || amountCents <= 0) throw new Error('Enter an amount above zero, or leave it empty.')
  return { merchant, accountId, direction: input.direction === 'credit' ? 'credit' as const : 'debit' as const, amountCents }
}

const sameRule = (target: RuleTarget) => and(
  eq(categoryRules.merchant, target.merchant),
  target.accountId === null ? isNull(categoryRules.accountId) : eq(categoryRules.accountId, target.accountId),
  target.amountCents === null ? isNull(categoryRules.amountCents) : and(eq(categoryRules.amountCents, target.amountCents), eq(categoryRules.direction, target.direction ?? 'debit')),
)

/** Pins a category for a merchant (or a merchant and exact amount), or turns its rule off. */
export async function saveRuleEdit(input: RuleEditInput): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const target = ruleTarget(input)
    if (target.accountId !== null) found((await db.select({ id: financialAccounts.id }).from(financialAccounts).where(eq(financialAccounts.id, target.accountId)))[0])
    const { choice } = input
    if (choice !== null) {
      if (choice === '' || !isValidChoice(choice)) throw new Error('Choose a category.')
      if (/^\d+$/.test(choice)) found((await db.select({ id: expenseCategories.id }).from(expenseCategories).where(eq(expenseCategories.id, Number(choice))))[0])
      // "Venmo" alone says nothing about a payment, so a category needs an amount.
      if (target.merchant !== '' && target.amountCents === null && platformOf(target.merchant)) throw new Error('Payments through apps like Venmo need an exact amount for a category rule.')
    }
    await db.transaction(async tx => {
      await tx.delete(categoryRules).where(sameRule(target))
      await tx.insert(categoryRules).values({ ...target, choice })
    })
    return { ok: true }
  })
}

/** Removes a rule you set, so what you've chosen in the past applies again. */
export async function removeRuleEdit(input: Pick<RuleEditInput, 'merchant' | 'amount' | 'direction' | 'accountId'>): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    await db.delete(categoryRules).where(sameRule(ruleTarget(input)))
    return { ok: true }
  })
}

const MERCHANT_NAME_LIMIT = 60

/**
 * Saves a merchant group: `members` are the bank names (merchant keys) in it, shown as `name`.
 * `previous` are the names it had before, so ones you took out go back to standing on their own
 * (and stay out of a built-in group). With no members, the group is gone. Groups never change
 * categories.
 */
export async function saveMerchantGroup(input: { name: string; members: string[]; previous: string[] }): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const name = input.name.trim().replace(/\s+/g, ' ')
    const members = [...new Set(input.members.map(key => key.trim()).filter(Boolean))]
    if (members.some(key => key.startsWith('group:'))) throw new Error('Choose bank names, not groups.')
    if (members.length && !name) throw new Error('Give the group a name.')
    if (name.length > MERCHANT_NAME_LIMIT) throw new Error(`Keep the name under ${MERCHANT_NAME_LIMIT} characters.`)
    const removed = input.previous.map(key => key.trim()).filter(key => key && !members.includes(key))
    await db.transaction(async tx => {
      if (removed.length) await tx.delete(merchantGroups).where(inArray(merchantGroups.merchant, removed))
      // Taken out of a built-in group (DoorDash, Uber…): remember to keep it on its own.
      const keepApart = removed.filter(key => builtInGroup(key) !== null)
      if (keepApart.length) await tx.insert(merchantGroups).values(keepApart.map(merchant => ({ merchant, name: '' })))
      for (const merchant of members) {
        await tx.insert(merchantGroups).values({ merchant, name }).onConflictDoUpdate({ target: merchantGroups.merchant, set: { name, updatedAt: new Date().toISOString() } })
      }
    })
    return { ok: true, message: members.length ? `Saved ${name}.` : 'Ungrouped.' }
  })
}

/** Puts a merchant you took out of a built-in group back into it. */
export async function restoreMerchantGroup(merchant: string): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    await db.delete(merchantGroups).where(and(eq(merchantGroups.merchant, merchant), eq(merchantGroups.name, '')))
    return { ok: true }
  })
}

/** Remembers that the merchants in a suggestion are different merchants, or (keep false) forgets it so it's suggested again. */
export async function keepMerchantsSeparate(key: string, keep = true): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!key || key.length > 1000) throw new Error('That suggestion is no longer there.')
    const settingKey = `${KEPT_SEPARATE_PREFIX}${key}`
    if (keep) await db.insert(settings).values({ key: settingKey, value: '1' }).onConflictDoNothing()
    else await db.delete(settings).where(eq(settings.key, settingKey))
    return { ok: true }
  })
}

/** Remembers whether a bank's rows with this status are imported or skipped; null forgets it. */
export async function saveStatusLabel(source: string, status: string, label: StatusLabel | null): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!source.trim() || !status.trim()) throw new Error('Choose a status.')
    if (label !== null && label !== 'import' && label !== 'skip') throw new Error('Choose to import or skip these rows.')
    const key = `${STATUS_PREFIX}${statusKey(source, status)}`
    if (label === null) await db.delete(settings).where(eq(settings.key, key))
    else await db.insert(settings).values({ key, value: label }).onConflictDoUpdate({ target: settings.key, set: { value: label } })
    return { ok: true, message: label === null ? `Wallet will ask about “${statusName(status)}” again.` : 'Saved. Use Re-check past imports to apply it to earlier files.' }
  })
}

/** Sets the amount above which Venmo, Zelle and similar payments are left for you to categorize. */
export async function savePlatformLimit(amount: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter an amount of zero or more.')
    const value = String(Math.round(amount * 100) / 100)
    await db.insert(settings).values({ key: PLATFORM_LIMIT_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
    return { ok: true, message: 'Saved.' }
  })
}

/**
 * "Got it" on a recurring charge: remembers the amount you saw (in cents, 0 for a bill), so it
 * stays hidden until its price goes up.
 */
export async function markChargeReviewed(key: string, amountCents: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!key || key.length > 200) throw new Error('Unknown charge.')
    if (!Number.isInteger(amountCents) || amountCents < 0) throw new Error('Unknown amount.')
    const value = String(amountCents)
    await db.insert(settings).values({ key: `${REVIEWED_PREFIX}${key}`, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
    return { ok: true }
  })
}

/** Saves your yearly estimate of a card's benefits that never show on a statement; null or 0 clears it. */
export async function saveCardBenefits(accountId: number, amount: number | null): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const [account] = await db.select({ type: financialAccounts.accountType }).from(financialAccounts).where(eq(financialAccounts.id, accountId))
    if (found(account).type !== 'credit-card') throw new Error('Only a credit card can have card benefits.')
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new Error('Enter an amount of zero or more.')
    const key = cardBenefitsKey(accountId)
    if (!amount) {
      await db.delete(settings).where(eq(settings.key, key))
      return { ok: true, message: 'Benefits estimate cleared.' }
    }
    const value = String(Math.round(amount * 100) / 100)
    await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } })
    return { ok: true, message: 'Benefits estimate saved.' }
  })
}

export async function createCategory(name: string): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Enter a category name.')
    const existing = await db.select().from(expenseCategories)
    if (existing.some(row => row.name.toLowerCase() === trimmed.toLowerCase())) throw new Error('That category already exists.')
    await db.insert(expenseCategories).values({ name: trimmed, color: CATEGORY_COLORS[existing.length % CATEGORY_COLORS.length], active: true })
    return { ok: true }
  })
}

/** Deletes a category. Its transactions are kept and become Uncategorized. */
export async function deleteCategory(categoryId: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const category = found((await db.select().from(expenseCategories).where(eq(expenseCategories.id, categoryId)))[0])
    const count = await db.transaction(async tx => {
      const rows = await tx.update(transactions).set({ categoryId: null, handSet: false }).where(eq(transactions.categoryId, categoryId)).returning({ id: transactions.id })
      await tx.delete(expenseCategories).where(eq(expenseCategories.id, categoryId))
      // Rules you pinned to it no longer apply.
      await tx.delete(categoryRules).where(eq(categoryRules.choice, String(categoryId)))
      return rows.length
    })
    return { ok: true, message: `Deleted ${category.name}${count ? `; ${count} transaction${count === 1 ? ' is' : 's are'} now uncategorized` : ''}.` }
  })
}

export async function renameCategory(categoryId: number, name: string): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Category names cannot be empty.')
    const others = await db.select().from(expenseCategories)
    found(others.find(row => row.id === categoryId))
    if (others.some(row => row.id !== categoryId && row.name.toLowerCase() === trimmed.toLowerCase())) throw new Error('That category already exists.')
    await db.update(expenseCategories).set({ name: trimmed }).where(eq(expenseCategories.id, categoryId))
    return { ok: true }
  })
}

// ---------- Net worth: holdings and their yearly values ----------

const ASSET_TYPES = ['checking', 'savings', 'cash', 'brokerage', 'retirement', 'crypto', 'property', 'vehicle', 'other'] as const
const LIABILITY_TYPES = ['credit-card', 'mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'other'] as const
type HoldingTypeValue = (typeof ASSET_TYPES)[number] | (typeof LIABILITY_TYPES)[number]

export type HoldingInput = {
  name: string
  side: 'asset' | 'liability'
  holdingType: string
  institution?: string
  closed?: boolean
}

/** Where a value is recorded: an existing holding, or an imported account that has no holding yet. */
export type HoldingRef = { holdingId: number } | { accountId: number }

function checkHolding(input: HoldingInput) {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a name.')
  if (input.side !== 'asset' && input.side !== 'liability') throw new Error('Choose asset or liability.')
  const allowed: readonly string[] = input.side === 'asset' ? ASSET_TYPES : LIABILITY_TYPES
  if (!allowed.includes(input.holdingType)) throw new Error('Choose a type.')
  return {
    name,
    side: input.side,
    holdingType: input.holdingType as HoldingTypeValue,
    institution: input.institution?.trim() || null,
    closed: Boolean(input.closed),
  }
}

/** Imported bank and card accounts get a holding the first time a value is entered for them. */
async function resolveHolding(db: Database, ref: HoldingRef): Promise<number> {
  if ('holdingId' in ref) return found((await db.select({ id: holdings.id }).from(holdings).where(eq(holdings.id, ref.holdingId)))[0]).id
  const existing = (await db.select({ id: holdings.id }).from(holdings).where(eq(holdings.accountId, ref.accountId)).limit(1))[0]
  if (existing) return existing.id
  const account = found((await db.select().from(financialAccounts).where(eq(financialAccounts.id, ref.accountId)))[0])
  const [holding] = await db
    .insert(holdings)
    .values({
      name: account.nickname,
      side: account.accountType === 'credit-card' ? 'liability' : 'asset',
      holdingType: account.accountType,
      institution: account.institution,
      accountId: account.id,
      closed: account.active === false,
    })
    .returning({ id: holdings.id })
  return holding.id
}

/** Closing an imported account also closes its net-worth holding, and the reverse, so every view agrees. */
async function syncClosed(db: Database, link: { accountId?: number | null; holdingId?: number }, closed: boolean) {
  if (!link.accountId) return
  if (closed) await stopSyncingAccount(db, link.accountId)
  await db.update(financialAccounts).set({ active: !closed }).where(eq(financialAccounts.id, link.accountId))
  const linked = await db.select().from(holdings).where(eq(holdings.accountId, link.accountId))
  for (const holding of linked) {
    if (holding.id !== link.holdingId && Boolean(holding.closed) !== closed) await db.update(holdings).set({ closed }).where(eq(holdings.id, holding.id))
  }
}

/** Closes or reopens an imported bank or card account. */
export async function setAccountClosed(accountId: number, closed: boolean): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const account = found((await db.select().from(financialAccounts).where(eq(financialAccounts.id, accountId)))[0])
    await syncClosed(db, { accountId }, closed)
    return { ok: true, message: `${closed ? 'Closed' : 'Reopened'} ${account.nickname}.` }
  })
}

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))

/** "No new activity": the account had nothing new up to `through` (the day you said so), so it isn't behind. */
export async function markNoNewActivity(accountId: number, through: string): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!isDay(through)) throw new Error('That date isn’t valid.')
    const account = found((await db.select().from(financialAccounts).where(eq(financialAccounts.id, accountId)))[0])
    await db.update(financialAccounts).set({ noActivityThrough: through }).where(eq(financialAccounts.id, accountId))
    return { ok: true, message: `Marked ${account.nickname} as having no new activity.` }
  })
}

const yearEndOrToday = (year: number) => {
  const today = new Date().toISOString().slice(0, 10)
  return `${year < Number(today.slice(0, 4)) ? `${year}-12-31` : today}T12:00:00.000Z`
}

async function writeValue(db: Database, holdingId: number, year: number, value: number | null) {
  const where = and(eq(holdingBalances.holdingId, holdingId), eq(holdingBalances.year, year))
  const current = (await db.select().from(holdingBalances).where(where).limit(1))[0]
  if (value === null) {
    if (current) await db.delete(holdingBalances).where(eq(holdingBalances.id, current.id))
    return
  }
  const data = { value, asOf: yearEndOrToday(year) }
  if (current) await db.update(holdingBalances).set(data).where(eq(holdingBalances.id, current.id))
  else await db.insert(holdingBalances).values({ ...data, holdingId, year })
}

/** Sets (or, with null, clears) a holding's value for a year: the year-end value, or today's for the current year. */
export async function saveHoldingValue(ref: HoldingRef, year: number, value: number | null): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid year.')
    if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error('Enter a value of zero or more.')
    const holdingId = await resolveHolding(db, ref)
    await writeValue(db, holdingId, year, value === null ? null : Math.round(value * 100) / 100)
    return { ok: true }
  })
}

export async function createHolding(input: HoldingInput, value: number | null, year = new Date().getFullYear()): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid year.')
    if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error('Enter a value of zero or more.')
    const [holding] = await db.insert(holdings).values(checkHolding(input)).returning()
    if (value !== null) await writeValue(db, holding.id, year, Math.round(value * 100) / 100)
    return { ok: true, message: `Added ${holding.name}.` }
  })
}

export async function updateHolding(id: number, input: HoldingInput): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const data = checkHolding(input)
    const holding = found((await db.update(holdings).set(data).where(eq(holdings.id, id)).returning())[0])
    if (holding.accountId) await syncClosed(db, { accountId: holding.accountId, holdingId: id }, data.closed)
    return { ok: true }
  })
}

/** Deletes a holding and all its yearly values. */
export async function deleteHolding(id: number): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedIn()
    const holding = found((await db.select().from(holdings).where(eq(holdings.id, id)))[0])
    await db.transaction(async tx => {
      await tx.delete(holdingBalances).where(eq(holdingBalances.holdingId, id))
      await tx.delete(holdings).where(eq(holdings.id, id))
    })
    return { ok: true, message: `Deleted ${holding.name}.` }
  })
}

// ---------- Tax returns ----------

export type TaxReturnInput = {
  year: number
  wages: number | null
  interestIncome: number | null
  capitalGains: number | null
  taxPaid: number | null
  otherIncome: Array<{ label: string; amount: number }>
  notes: string
}

/** Saves one year's tax return figures, replacing whatever was saved for that year. */
export async function saveTaxReturn(input: TaxReturnInput): Promise<ActionResult> {
  return run(async () => {
    const { db, account } = await signedIn()
    const { year } = input
    const forms = taxFormsFor(account.currency)
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid tax year.')
    const amount = (value: number | null, label: string, allowNegative = false) => {
      if (value === null) return null
      if (!Number.isFinite(value) || (!allowNegative && value < 0)) throw new Error(`Enter a valid amount for ${label}.`)
      return Math.round(value * 100) / 100
    }
    const otherIncome = input.otherIncome
      .filter(item => item.label.trim() || item.amount)
      .map(item => {
        if (!item.label.trim()) throw new Error('Name each other income line.')
        return { label: item.label.trim(), amount: amount(item.amount, item.label.trim(), true) ?? 0 }
      })
    const data = {
      year,
      wages: amount(input.wages, forms.wages.name),
      interestIncome: amount(input.interestIncome, 'interest income'),
      capitalGains: amount(input.capitalGains, 'capital gains', true),
      taxPaid: amount(input.taxPaid, 'tax paid'),
      otherIncome,
      notes: input.notes.trim() || null,
    }
    await db.transaction(async tx => {
      const existing = (await tx.select({ id: taxReturns.id }).from(taxReturns).where(eq(taxReturns.year, year)).limit(1))[0]
      const { otherIncome: lines, ...fields } = data
      const id = existing
        ? (await tx.update(taxReturns).set(fields).where(eq(taxReturns.id, existing.id)).returning({ id: taxReturns.id }))[0].id
        : (await tx.insert(taxReturns).values(fields).returning({ id: taxReturns.id }))[0].id
      await tx.delete(taxReturnsOtherIncome).where(eq(taxReturnsOtherIncome.parentId, id))
      if (lines.length) {
        await tx.insert(taxReturnsOtherIncome).values(lines.map((line, order) => ({ ...line, order: order + 1, parentId: id, id: randomBytes(12).toString('hex') })))
      }
    })
    return { ok: true, message: `Saved your ${forms.yearLabel(year)} tax return.` }
  })
}

export async function deleteTaxReturn(id: number): Promise<ActionResult> {
  return run(async () => {
    const { db, account } = await signedIn()
    const row = found((await db.select().from(taxReturns).where(eq(taxReturns.id, id)))[0])
    await db.transaction(async tx => {
      await tx.delete(taxReturnsOtherIncome).where(eq(taxReturnsOtherIncome.parentId, id))
      await tx.delete(taxReturns).where(eq(taxReturns.id, id))
    })
    return { ok: true, message: `Deleted your ${taxFormsFor(account.currency).yearLabel(row.year)} tax return.` }
  })
}
