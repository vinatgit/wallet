import fs from 'node:fs'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startDatabase, type TestDatabase } from '../helpers/database'
import { FakeBank, FakePlaid, type FakeTransaction } from '../helpers/fake-plaid'

// Bank sync against a stand-in for Plaid (tests/helpers/fake-plaid.ts), through the same server
// actions and route the dashboard uses.

const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => request.cookies.set(name, value),
  }),
}))

let app: TestDatabase
let plaid: FakePlaid
let db: typeof import('@/db')
let actions: typeof import('@/app/(frontend)/actions')
let bank: typeof import('@/app/(frontend)/bank-actions')
let route: typeof import('@/app/api/bank-sync/route')
let data: typeof import('@/lib/wallet-data')
let session: Map<string, string>

const keys = { clientId: 'fake-client-id', secret: 'fake-production-secret' }

beforeAll(async () => {
  app = await startDatabase()
  plaid = await new FakePlaid().start()
  process.env.WALLET_PLAID_URL = plaid.url
  process.env.WALLET_SECRETS_KEY = 'ab'.repeat(32)
  db = await import('@/db')
  actions = await import('@/app/(frontend)/actions')
  bank = await import('@/app/(frontend)/bank-actions')
  route = await import('@/app/api/bank-sync/route')
  data = await import('@/lib/wallet-data')
  const auth = await import('@/lib/auth')
  const account = await auth.createAccount(db.getDb(), { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' })
  session = new Map([[auth.SESSION_COOKIE, await auth.sessionToken(db.getDb(), (account as { id: number }).id)]])
})

afterAll(async () => {
  await plaid?.stop()
  await app?.close()
})

beforeEach(async () => {
  for (const table of [db.transactions, db.statements, db.plaidHeld, db.plaidAccounts, db.plaidBanks, db.expenseCategories, db.financialAccounts, db.media, db.settings]) await db.getDb().delete(table)
  request.cookies = new Map(session)
  plaid.down = false
  plaid.secret = keys.secret
  plaid.calls = []
})

const sync = async (force = true) => {
  const response = await route.POST(new Request('http://wallet/api/bank-sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ force }) }))
  return await response.json() as import('@/app/api/bank-sync/route').BankSyncResponse
}
const rows = () => db.getDb().select().from(db.transactions).orderBy(asc(db.transactions.date), asc(db.transactions.id))
const brief = async () => (await rows()).map(row => [row.date.slice(0, 10), row.description, row.direction === 'credit' ? row.amount : -row.amount])
const load = () => data.loadWalletData(db.getDb())

async function account(nickname = 'Everyday Visa', values: Partial<typeof db.financialAccounts.$inferInsert> = {}) {
  const [row] = await db.getDb().insert(db.financialAccounts).values({ nickname, institution: 'Testbank', accountType: 'credit-card', ...values }).returning()
  return row.id
}
const have = (accountId: number, date: string, description: string, amount: number) => db.getDb().insert(db.transactions).values({ accountId, date: `${date}T12:00:00.000Z`, description, amount, direction: 'debit', kind: 'expense' })

let nextId = 0
const spent = (date: string, name: string, amount: number, more: Partial<FakeTransaction> = {}): FakeTransaction => ({ transaction_id: `t${++nextId}`, account_id: 'card', date, name, amount, ...more })
const testbank = () => new FakeBank('Testbank', [
  { account_id: 'card', name: 'Visa Signature', mask: '4821', type: 'credit', subtype: 'credit card' },
  { account_id: 'checking', name: 'Total Checking', mask: '0917', type: 'depository', subtype: 'checking' },
  { account_id: 'loan', name: 'Car loan', mask: '1111', type: 'loan', subtype: 'auto' },
])

/** Saves the keys and signs in to `fake`; returns its bank as the dashboard sees it. */
async function connect(fake: FakeBank) {
  expect(await bank.savePlaidKeys(keys)).toMatchObject({ ok: true })
  plaid.next = fake
  const started = await bank.startBankSignIn(null)
  if (!started.ok) throw new Error(started.error)
  expect(await bank.checkBankSignIn()).toEqual({ ok: true, result: { state: 'waiting' } })
  plaid.finish(started.url.split('/').at(-1)!)
  const checked = await bank.checkBankSignIn()
  if (!checked.ok || checked.result.state !== 'done') throw new Error(JSON.stringify(checked))
  const id = checked.result.bankId
  return (await load()).banks.list.find(item => item.id === id)!
}

/** Connects and matches accounts by their Plaid name. */
async function connectAndMatch(fake: FakeBank, matches: Record<string, number | 'new' | null>) {
  const connected = await connect(fake)
  expect(await bank.matchBankAccounts(connected.id, Object.fromEntries(connected.accounts.map(item => [item.id, matches[item.name] ?? null])))).toEqual({ ok: true })
  return connected.id
}

describe('keys', () => {
  it('are checked with Plaid first, and saved encrypted', async () => {
    expect(await bank.savePlaidKeys({ ...keys, secret: 'sandbox' })).toMatchObject({ ok: false, error: expect.stringContaining('Production secret') })
    expect((await load()).banks.hasKeys).toBe(false)
    expect(await bank.savePlaidKeys(keys)).toMatchObject({ ok: true })
    const saved = JSON.stringify(await db.getDb().select().from(db.settings))
    expect(saved).not.toContain(keys.secret)
    expect(saved).not.toContain(keys.clientId)
    const shown = await load()
    expect(shown.banks.hasKeys).toBe(true)
    expect(JSON.stringify(shown)).not.toContain(keys.secret)
  })

  it('need a session, and a dollar Wallet', async () => {
    request.cookies = new Map()
    expect(await bank.savePlaidKeys(keys)).toMatchObject({ ok: false, error: expect.stringContaining('session has expired') })
    expect(await sync()).toMatchObject({ ok: false, error: expect.stringContaining('session has expired') })
    expect(plaid.calls).toEqual([])
  })

  it('can be removed once no bank is connected', async () => {
    const connected = await connect(testbank())
    expect(await bank.removePlaidKeys()).toMatchObject({ ok: false, error: expect.stringContaining('Disconnect your banks first') })
    await bank.disconnectPlaidBank(connected.id, false)
    expect(await bank.removePlaidKeys()).toMatchObject({ ok: true })
    expect((await load()).banks).toMatchObject({ hasKeys: false, connectionsUsed: 1, list: [] })
  })
})

describe('connecting', () => {
  it('lists the accounts that have transactions, and keeps the access token encrypted', async () => {
    const connected = await connect(testbank())
    expect(connected).toMatchObject({ name: 'Testbank', status: 'active' })
    expect(connected.accounts.map(item => [item.name, item.lastFour, item.accountType])).toEqual([['Visa Signature', '4821', 'credit-card'], ['Total Checking', '0917', 'checking']])
    expect((await db.getDb().select().from(db.plaidBanks))[0].accessToken).not.toContain('access-')
    expect((await load()).banks.connectionsUsed).toBe(1)
  })

  it('says when you closed the page, and picks up a sign-in finished later at the next sync', async () => {
    await bank.savePlaidKeys(keys)
    plaid.next = testbank()
    const started = await bank.startBankSignIn(null)
    if (!started.ok) throw new Error(started.error)
    const link = started.url.split('/').at(-1)!
    plaid.finish(link, false)
    expect(await bank.checkBankSignIn()).toEqual({ ok: true, result: { state: 'left' } })
    plaid.finish(link)
    await sync(false)
    expect((await load()).banks.list).toHaveLength(1)
    // The dialog, if it's still open, hears about it too, and it's counted once.
    expect(await bank.checkBankSignIn()).toMatchObject({ result: { state: 'done' } })
    expect((await load()).banks).toMatchObject({ connectionsUsed: 1, signingIn: false })
  })
})

describe('syncing', () => {
  it('starts the day after the account\'s latest transaction, by the day things posted', async () => {
    const card = await account()
    await have(card, '2026-12-28', 'Corner Shop', 12)
    const fake = testbank()
    fake.add(
      spent('2026-12-20', 'Old Cafe', 5),
      // Made before the start but posted after it: not in the last statement yet.
      spent('2026-12-30', 'Book Store', 20, { authorized_date: '2026-12-28' }),
      spent('2026-12-29', 'Grocer', 64.18),
    )
    await connectAndMatch(fake, { 'Visa Signature': card })
    expect(await sync()).toMatchObject({ ok: true, message: 'Brought in 2 new transactions from Testbank, 2 uncategorized.' })
    expect(await brief()).toEqual([['2026-12-28', 'Corner Shop', -12], ['2026-12-28', 'Book Store', -20], ['2026-12-29', 'Grocer', -64.18]])
    // Again: nothing twice.
    expect(await sync()).toMatchObject({ ok: true, message: '' })
    expect(await rows()).toHaveLength(3)
  })

  it('brings in the whole history of a new account, over several pages', async () => {
    const fake = testbank()
    fake.add(...[1, 2, 3, 4, 5].map(day => spent(`2025-03-0${day}`, `Shop ${day}`, day)))
    await connectAndMatch(fake, { 'Visa Signature': 'new' })
    await sync()
    expect(await rows()).toHaveLength(5)
    const [created] = (await load()).accounts
    expect(created).toMatchObject({ nickname: 'Visa Signature', institution: 'Testbank', lastFour: '4821', accountType: 'credit-card', sync: 'on', transactionCount: 5 })
  })

  it('leaves pending transactions out until they post', async () => {
    const fake = testbank()
    const pending = spent('2026-12-30', 'Gas Pump', 1, { pending: true })
    fake.add(pending)
    await connectAndMatch(fake, { 'Visa Signature': 'new' })
    await sync()
    expect(await rows()).toHaveLength(0)
    fake.remove(pending.transaction_id)
    fake.add(spent('2026-12-31', 'Gas Pump', 41.1))
    await sync()
    expect(await brief()).toEqual([['2026-12-31', 'Gas Pump', -41.1]])
  })

  it('corrects and removes what the bank corrects and removes, keeping your category', async () => {
    const fake = testbank()
    const dinner = spent('2026-12-30', 'Bistro', 50)
    const gone = spent('2026-12-30', 'Mistake', 9)
    fake.add(dinner, gone)
    await connectAndMatch(fake, { 'Visa Signature': 'new' })
    await sync()
    const [category] = await db.getDb().insert(db.expenseCategories).values({ name: 'Dining' }).returning()
    await db.getDb().update(db.transactions).set({ categoryId: category.id, handSet: true }).where(eq(db.transactions.description, 'Bistro'))
    fake.modify(dinner.transaction_id, { amount: 60 })
    fake.remove(gone.transaction_id)
    await sync()
    expect(await rows()).toMatchObject([{ description: 'Bistro', amount: 60, categoryId: category.id, handSet: true }])
  })

  it('keeps your category when the bank sends the same transaction under a new id', async () => {
    const fake = testbank()
    const first = spent('2026-12-30', 'Bistro', 50)
    fake.add(first)
    await connectAndMatch(fake, { 'Visa Signature': 'new' })
    await sync()
    const [before] = await rows()
    fake.remove(first.transaction_id)
    fake.add({ ...first, transaction_id: 'replacement' })
    await sync()
    expect(await rows()).toMatchObject([{ id: before.id, plaidId: 'replacement' }])
  })

  it('uses the categories you already chose, and knows card payments aren\'t spending', async () => {
    const card = await account()
    const [category] = await db.getDb().insert(db.expenseCategories).values({ name: 'Groceries' }).returning()
    for (const [index, day] of ['01', '08', '15'].entries()) await db.getDb().insert(db.transactions).values({ accountId: card, date: `2026-12-${day}T12:00:00.000Z`, description: 'GREEN GROCER 12', amount: 30 + index, direction: 'debit', kind: 'expense', categoryId: category.id, handSet: true })
    const fake = testbank()
    fake.add(spent('2026-12-30', 'GREEN GROCER 12', 44), spent('2026-12-31', 'AUTOPAY', -500, { personal_finance_category: { primary: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' } }))
    await connectAndMatch(fake, { 'Visa Signature': card })
    await sync()
    expect((await rows()).slice(3)).toMatchObject([{ kind: 'expense', categoryId: category.id }, { kind: 'transfer', direction: 'credit', categoryId: null }])
  })

  it('without being asked, syncs a bank at most once an hour', async () => {
    await connectAndMatch(testbank(), { 'Visa Signature': 'new' })
    await sync(false)
    plaid.calls = []
    await sync(false)
    expect(plaid.calls).toEqual([])
    await sync(true)
    expect(plaid.calls).toContain('/transactions/sync')
  })
})

describe('possible duplicates', () => {
  async function overlap() {
    const card = await account()
    await have(card, '2026-12-27', 'JOE COFFEE COMPANY', 6.5)
    await have(card, '2026-12-28', 'Corner Shop', 12)
    const fake = testbank()
    fake.add(
      // Posted after the start, two days at most from one you have, under another name.
      spent('2026-12-29', 'Blue Bottle', 6.5),
      // Certainly the same: same day, same merchant.
      spent('2026-12-29', 'CORNER SHOP', 12, { authorized_date: '2026-12-28' }),
    )
    await connectAndMatch(fake, { 'Visa Signature': card })
    return { card, fake, result: await sync() }
  }

  it('are held for review when unsure, and skipped when certain', async () => {
    const { result } = await overlap()
    expect(result).toMatchObject({ ok: true, message: '1 possible duplicate to review under Accounts.' })
    expect(await rows()).toHaveLength(2)
    expect((await load()).banks.held).toMatchObject([{ row: { description: 'Blue Bottle', amount: 6.5 }, match: { description: 'JOE COFFEE COMPANY', date: '2026-12-27' } }])
  })

  it('come in when you say so, and stay out when you don\'t', async () => {
    await overlap()
    const [held] = (await load()).banks.held
    expect(await bank.resolveDuplicates({ add: [], skip: [held.plaidId] })).toMatchObject({ ok: true })
    expect((await load()).banks.held).toEqual([])
    await sync()
    expect((await load()).banks.held).toEqual([])
    expect(await rows()).toHaveLength(2)

    await db.getDb().update(db.plaidHeld).set({ status: 'review' })
    expect(await bank.resolveDuplicates({ add: [held.plaidId], skip: [] })).toMatchObject({ ok: true, message: 'Imported 1 transaction.' })
    expect(await rows()).toHaveLength(3)
    await sync()
    expect(await rows()).toHaveLength(3)
  })

  it('come in by themselves once the transaction they matched is gone', async () => {
    await overlap()
    await db.getDb().delete(db.transactions).where(eq(db.transactions.description, 'JOE COFFEE COMPANY'))
    await sync()
    expect((await brief()).map(row => row[1])).toEqual(['Corner Shop', 'Blue Bottle'])
  })
})

describe('matching accounts', () => {
  it('moving a synced account takes its transactions along, and stopping leaves them', async () => {
    const wrong = await account('Wrong card')
    const right = await account('Right card')
    const fake = testbank()
    fake.add(spent('2026-12-30', 'Bistro', 50))
    const id = await connectAndMatch(fake, { 'Visa Signature': wrong })
    await sync()
    const visa = (await load()).banks.list[0].accounts[0]
    expect(visa).toMatchObject({ accountId: wrong, fromPlaid: 1 })
    expect(await bank.matchBankAccounts(id, { [visa.id]: right })).toEqual({ ok: true })
    await sync()
    expect((await rows()).map(row => row.accountId)).toEqual([right])

    expect(await bank.matchBankAccounts(id, { [visa.id]: null })).toEqual({ ok: true })
    await sync()
    expect(await rows()).toMatchObject([{ accountId: right, plaidId: null }])
    expect((await load()).accounts.find(item => item.id === right)!.sync).toBeUndefined()
  })

  it('refuses two accounts into one', async () => {
    const card = await account()
    const connected = await connect(testbank())
    expect(await bank.matchBankAccounts(connected.id, Object.fromEntries(connected.accounts.map(item => [item.id, card])))).toMatchObject({ ok: false, error: 'Everyday Visa can sync with only one account.' })
  })

  it('stops when you close the account', async () => {
    const card = await account()
    await connectAndMatch(testbank(), { 'Visa Signature': card })
    expect(await actions.setAccountClosed(card, true)).toMatchObject({ ok: true })
    expect((await load()).banks.list[0].accounts.every(item => item.accountId === null)).toBe(true)
  })
})

describe('when the connection breaks', () => {
  const statement = (accountId: number) => {
    const form = new FormData()
    form.set('file', new File(['Date,Description,Amount\n2027-01-05,Hardware Store,25.00\n'], 'statement.csv', { type: 'text/csv' }))
    form.set('accountId', String(accountId))
    return form
  }

  it('statements are refused while it works, accepted while it doesn\'t, and signing in again repairs it', async () => {
    const card = await account()
    const fake = testbank()
    const id = await connectAndMatch(fake, { 'Visa Signature': card })
    await sync()
    expect(await actions.importStatement(statement(card))).toMatchObject({ ok: false, error: expect.stringContaining('synced by Plaid') })

    fake.error = 'ITEM_LOGIN_REQUIRED'
    await sync()
    expect((await load()).banks.list[0].status).toBe('login')
    expect((await load()).accounts[0].sync).toBe('stopped')
    expect(await actions.importStatement(statement(card))).toMatchObject({ ok: true })

    const started = await bank.startBankSignIn(id)
    if (!started.ok) throw new Error(started.error)
    plaid.finish(started.url.split('/').at(-1)!)
    expect(await bank.checkBankSignIn()).toEqual({ ok: true, result: { state: 'done', bankId: id } })
    fake.add(spent('2027-01-06', 'HARDWARE STORE #4', 25))
    expect(await sync()).toMatchObject({ ok: true, message: '1 possible duplicate to review under Accounts.' })
    expect((await load()).banks).toMatchObject({ connectionsUsed: 1, list: [{ status: 'active' }] })
  })

  it('a passing problem at Plaid changes nothing for a week', async () => {
    await connectAndMatch(testbank(), { 'Visa Signature': 'new' })
    await sync()
    plaid.down = true
    expect(await sync()).toMatchObject({ ok: true, result: { problem: 'Testbank: Plaid is having trouble.' } })
    expect((await load()).banks.list[0].status).toBe('active')
    await db.getDb().update(db.plaidBanks).set({ syncedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() })
    await sync()
    expect((await load()).banks.list[0].status).toBe('stale')
    plaid.down = false
    await sync()
    expect((await load()).banks.list[0].status).toBe('active')
  })

  it('says when Plaid stops accepting the keys, and when this computer can\'t read them', async () => {
    await connectAndMatch(testbank(), { 'Visa Signature': 'new' })
    plaid.secret = 'rotated'
    await sync()
    expect((await load()).banks.list[0].status).toBe('keys')
    const key = process.env.WALLET_SECRETS_KEY
    process.env.WALLET_SECRETS_KEY = 'cd'.repeat(32)
    await sync()
    process.env.WALLET_SECRETS_KEY = key
    expect((await load()).banks.list[0].status).toBe('unreadable')
  })

  it('connecting again after access was ended takes over the accounts', async () => {
    const card = await account()
    const old = testbank()
    old.add(spent('2026-12-30', 'Bistro', 50))
    await connectAndMatch(old, { 'Visa Signature': card })
    await sync()
    old.removed = true
    await sync()
    expect((await load()).banks.list[0].status).toBe('gone')
    const again = new FakeBank('Testbank', [{ account_id: 'card2', name: 'Visa Signature', mask: '4821', type: 'credit', subtype: 'credit card' }])
    again.add(spent('2026-12-30', 'Bistro', 50, { account_id: 'card2' }), spent('2027-01-02', 'Cinema', 15, { account_id: 'card2' }))
    await connectAndMatch(again, { 'Visa Signature': card })
    await sync()
    expect(await brief()).toEqual([['2026-12-30', 'Bistro', -50], ['2027-01-02', 'Cinema', -15]])
    expect((await load()).banks.list).toMatchObject([{ status: 'active' }])
  })
})

describe('disconnecting', () => {
  it('ends the access at Plaid and keeps the transactions, or deletes the ones it brought in', async () => {
    for (const deleteToo of [false, true]) {
      const card = await account()
      await have(card, '2026-12-28', 'Corner Shop', 12)
      const fake = testbank()
      fake.add(spent('2026-12-30', 'Bistro', 50))
      const id = await connectAndMatch(fake, { 'Visa Signature': card })
      await sync()
      expect(await bank.disconnectPlaidBank(id, deleteToo)).toMatchObject({ ok: true, message: 'Disconnected Testbank.' })
      expect(fake.removed).toBe(true)
      expect((await rows()).filter(row => row.accountId === card).map(row => row.description)).toEqual(deleteToo ? ['Corner Shop'] : ['Corner Shop', 'Bistro'])
      expect((await load()).banks.list).toEqual([])
    }
    expect(fs.readdirSync(`${app.dir}/backups`).some(name => name.includes('before-disconnect'))).toBe(true)
  })

  it('waits when Plaid can\'t be reached, so no access is left open', async () => {
    const connected = await connect(testbank())
    plaid.down = true
    expect(await bank.disconnectPlaidBank(connected.id, false)).toMatchObject({ ok: false })
    expect((await load()).banks.list).toHaveLength(1)
  })
})
