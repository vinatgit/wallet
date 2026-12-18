import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStatement } from '../helpers/fixtures'
import { startPayload, type TestPayload } from '../helpers/payload'

// The dashboard's server actions, run against a real Payload on a fresh, migrated database.
// Next.js's request cookies are replaced by a test double so a test can be signed in or out.

const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined) }),
}))

let app: TestPayload
let actions: typeof import('@/app/(frontend)/actions')
const all = { depth: 0, pagination: false, overrideAccess: true } as const

beforeAll(async () => {
  app = await startPayload()
  actions = await import('@/app/(frontend)/actions')
  await app.payload.create({ collection: 'admins', data: { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' }, overrideAccess: true })
})

afterAll(async () => {
  await app?.close()
})

async function signIn() {
  const { getDb } = await import('@/db')
  const auth = await import('@/lib/auth')
  const account = await auth.signIn(getDb(), 'tester@example.com', 'correct horse battery')
  request.cookies = new Map([[auth.SESSION_COOKIE, await auth.sessionToken(getDb(), account.id)]])
}

/** Empties the finance collections so each test starts clean. */
async function clearData() {
  for (const collection of ['transactions', 'statements', 'holding-balances', 'holdings', 'tax-returns', 'expense-categories', 'financial-accounts', 'media'] as const) {
    await app.payload.delete({ collection, where: { id: { exists: true } }, overrideAccess: true })
  }
}

function csvForm(name: string, fields: Record<string, string> = {}, source = readStatement(name)) {
  const form = new FormData()
  form.set('file', new File([source], name, { type: 'text/csv' }))
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return form
}

const newCard = { accountNickname: 'Test card', accountInstitution: 'Chase', accountType: 'credit-card', accountLastFour: '12345' }

async function transactions() {
  return (await app.payload.find({ collection: 'transactions', sort: 'date', ...all })).docs
}

beforeEach(async () => {
  await clearData()
  await signIn()
})

describe('signing in', () => {
  it('refuses every action without a valid session', async () => {
    request.cookies = new Map()
    expect(await actions.createCategory('Food')).toEqual({ ok: false, error: 'Your session has expired. Reload the page to sign in again.' })
    request.cookies = new Map([['wallet-session', '1.99999999999999.forged']])
    expect(await actions.importStatement(csvForm('chase-card.csv', newCard))).toMatchObject({ ok: false, error: expect.stringContaining('session has expired') })
    expect((await app.payload.find({ collection: 'expense-categories', ...all })).totalDocs).toBe(0)
  })
})

describe('importStatement', () => {
  it('imports a CSV into a new account, keeps the original file and records the statement', async () => {
    const result = await actions.importStatement(csvForm('chase-card.csv', newCard))
    expect(result).toEqual({ ok: true, message: 'Imported 6 transactions.' })

    const accounts = (await app.payload.find({ collection: 'financial-accounts', ...all })).docs
    expect(accounts).toMatchObject([{ nickname: 'Test card', institution: 'Chase', accountType: 'credit-card', lastFour: '1234', active: true }])
    const [statement] = (await app.payload.find({ collection: 'statements', ...all })).docs
    expect(statement).toMatchObject({ displayName: 'chase-card.csv', status: 'imported', importedCount: 6, skippedCount: 0, account: accounts[0].id })
    expect(statement.periodStart.slice(0, 10)).toBe('2026-02-01')
    expect(statement.periodEnd.slice(0, 10)).toBe('2026-02-09')
    const media = await app.payload.findByID({ collection: 'media', id: statement.file as number, overrideAccess: true })
    // Kept in the uploads folder (Payload names it chase-card-original.csv).
    expect(fs.readFileSync(path.join(process.env.WALLET_UPLOADS_DIR!, media.filename!), 'utf8')).toBe(readStatement('chase-card.csv'))

    const rows = await transactions()
    expect(rows.map(t => [t.date.slice(0, 10), t.description, t.amount, t.direction, t.kind, t.bankCategory ?? null])).toEqual([
      ['2026-02-01', 'STARBUCKS STORE 00001', 6.45, 'debit', 'expense', 'Food & Drink'],
      ['2026-02-03', 'AMAZON MKTPL*AB12CD34', 29.99, 'debit', 'expense', 'Shopping'],
      ['2026-02-05', 'Payment Thank You-Mobile', 500, 'credit', 'transfer', null],
      ['2026-02-06', 'AMAZON MKTPL*AB12CD34', 29.99, 'credit', 'refund', 'Shopping'],
      ['2026-02-08', 'LATE FEE', 39, 'debit', 'fee', 'Fees & Adjustments'],
      ['2026-02-09', 'SHELL OIL 12345', 41.1, 'debit', 'expense', 'Gas'],
    ])
    expect(rows.every(t => t.statement === statement.id && t.account === accounts[0].id)).toBe(true)
  })

  it('matches bank categories to your categories by name, and never creates categories', async () => {
    await actions.createCategory('shopping')
    await actions.createCategory('Groceries')
    await actions.importStatement(csvForm('amex.csv', { ...newCard, accountInstitution: 'Amex' }))
    const categories = (await app.payload.find({ collection: 'expense-categories', ...all })).docs
    const idOf = (name: string) => categories.find(c => c.name === name)!.id
    expect(categories).toHaveLength(2)
    const rows = await transactions()
    // "Merchandise & Supplies-Groceries" matches Groceries; "Restaurant-Restaurant" matches nothing.
    expect(rows.map(t => [t.description, t.category ?? null])).toEqual([
      ['AplPay UBER EATS', null],
      ['WHOLE FOODS MARKET', idOf('Groceries')],
      ['AUTOPAY PAYMENT - THANK YOU', null],
      ['WHOLE FOODS MARKET', idOf('Groceries')],
    ])
  })

  it('skips rows already imported into the same account, but keeps identical rows within one file', async () => {
    const twoCoffees = 'Date,Description,Amount\n01/02/2026,COFFEE,4.50\n01/02/2026,COFFEE,4.50\n01/03/2026,PAYMENT RECEIVED,-9.00\n'
    expect(await actions.importStatement(csvForm('jan.csv', newCard, twoCoffees))).toEqual({ ok: true, message: 'Imported 3 transactions.' })
    const [account] = (await app.payload.find({ collection: 'financial-accounts', ...all })).docs
    const overlapping = `${twoCoffees}01/04/2026,BAGEL,3.00\n`
    expect(await actions.importStatement(csvForm('jan-again.csv', { accountId: String(account.id) }, overlapping))).toEqual({
      ok: true,
      message: 'Imported 1 transaction, skipped 3 already imported.',
    })
    expect(await transactions()).toHaveLength(4)
    const statements = (await app.payload.find({ collection: 'statements', sort: 'createdAt', ...all })).docs
    expect(statements.map(s => [s.importedCount, s.skippedCount])).toEqual([[3, 0], [1, 3]])
  })

  it('reuses your past choices for the same merchant', async () => {
    await actions.createCategory('Coffee')
    const [coffee] = (await app.payload.find({ collection: 'expense-categories', ...all })).docs
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const starbucks = (await transactions()).find(t => t.description.startsWith('STARBUCKS'))!
    // A change made after import counts as yours once the row has been saved more than 5 seconds after it was created.
    vi.useFakeTimers({ now: Date.now() + 10_000, toFake: ['Date'] })
    try {
      expect(await actions.categorizeTransactions([starbucks.id], String(coffee.id))).toEqual({ ok: true })
    } finally {
      vi.useRealTimers()
    }
    const next = 'Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n03/01/2026,03/01/2026,STARBUCKS STORE 00999,Food & Drink,Sale,-5.00,\n'
    const [account] = (await app.payload.find({ collection: 'financial-accounts', ...all })).docs
    expect(await actions.importStatement(csvForm('march.csv', { accountId: String(account.id) }, next))).toEqual({
      ok: true,
      message: 'Imported 1 transaction, 1 categorized from your past choices.',
    })
    const march = (await transactions()).find(t => t.description === 'STARBUCKS STORE 00999')!
    expect(march.category).toBe(coffee.id)
  })

  it('treats Zelle to the signed-in person as a transfer', async () => {
    await actions.importStatement(csvForm('chase-checking.csv', { ...newCard, accountType: 'checking' }))
    const zelle = (await transactions()).find(t => t.description.startsWith('Zelle payment from JANE TESTER'))!
    expect(zelle.kind).toBe('transfer')
  })

  it('explains what is wrong with a bad upload, and imports nothing', async () => {
    expect(await actions.importStatement(new FormData())).toEqual({ ok: false, error: 'Choose a CSV file to import.' })
    expect(await actions.importStatement(csvForm('x.csv', newCard, 'Foo,Bar\n1,2\n'))).toMatchObject({ ok: false, error: expect.stringContaining('not recognized yet') })
    expect(await actions.importStatement(csvForm('chase-card.csv', { accountNickname: 'Card' }))).toEqual({ ok: false, error: 'Give the new account a nickname and institution.' })
    expect(await actions.importStatement(csvForm('chase-card.csv', { ...newCard, accountType: 'boat' }))).toEqual({ ok: false, error: 'Choose an account type.' })
    const big = new FormData()
    big.set('file', new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.csv'))
    expect(await actions.importStatement(big)).toEqual({ ok: false, error: 'The CSV must be smaller than 10 MB.' })
    expect(await transactions()).toEqual([])
  })
})

describe('moveStatement and undoStatement', () => {
  it('moves an import to another account, merging rows that are already there', async () => {
    await actions.importStatement(csvForm('bilt.csv', { ...newCard, accountNickname: 'Wrong card' }))
    await actions.importStatement(csvForm('bilt.csv', { ...newCard, accountNickname: 'Right card' }, readStatement('bilt.csv').split('\n').slice(0, 2).join('\n')))
    const accounts = (await app.payload.find({ collection: 'financial-accounts', ...all })).docs
    const right = accounts.find(a => a.nickname === 'Right card')!
    const statements = (await app.payload.find({ collection: 'statements', sort: 'createdAt', ...all })).docs
    expect(await actions.moveStatement(statements[0].id, right.id)).toEqual({ ok: true, message: 'Moved 2 transactions to Right card; 1 already there was merged.' })
    const rows = await transactions()
    expect(rows).toHaveLength(3)
    expect(rows.every(t => t.account === right.id)).toBe(true)
    expect(rows.every(t => t.externalId?.startsWith(`${right.id}|`))).toBe(true)
    expect((await app.payload.findByID({ collection: 'statements', id: statements[0].id, depth: 0, overrideAccess: true })).account).toBe(right.id)
    // Moving to the account it's already in does nothing.
    expect(await actions.moveStatement(statements[0].id, right.id)).toEqual({ ok: true })
  })

  it('undoes an import: its transactions, the statement and the saved file', async () => {
    await actions.importStatement(csvForm('wells-fargo.csv', newCard))
    const [statement] = (await app.payload.find({ collection: 'statements', ...all })).docs
    expect(await actions.undoStatement(statement.id)).toEqual({ ok: true, message: 'Removed wells-fargo.csv and its 3 transactions.' })
    expect(await transactions()).toEqual([])
    expect((await app.payload.find({ collection: 'statements', ...all })).totalDocs).toBe(0)
    expect((await app.payload.find({ collection: 'media', ...all })).totalDocs).toBe(0)
  })
})

describe('rows saved by Payload, with their history', () => {
  it('can still be undone and deleted', async () => {
    // Payload kept a history row for every save; some of its columns can't be emptied.
    const account = await app.payload.create({ collection: 'financial-accounts', data: { nickname: 'Old', institution: 'Bank', accountType: 'checking', currency: 'USD' }, overrideAccess: true })
    const csv = Buffer.from('Date,Description,Amount\n01/02/2026,GROCER,12.50\n')
    const file = await app.payload.create({ collection: 'media', data: { alt: 'old.csv' }, file: { data: csv, mimetype: 'text/csv', name: 'old.csv', size: csv.length }, overrideAccess: true })
    const statement = await app.payload.create({
      collection: 'statements',
      data: { displayName: 'old.csv', file: file.id, account: account.id, periodStart: '2026-01-01T12:00:00.000Z', periodEnd: '2026-01-31T12:00:00.000Z', status: 'imported' },
      overrideAccess: true,
    })
    await app.payload.create({ collection: 'transactions', data: { date: '2026-01-02T12:00:00.000Z', description: 'GROCER', amount: 12.5, direction: 'debit', kind: 'expense', account: account.id, statement: statement.id }, overrideAccess: true })
    expect(await actions.undoStatement(statement.id)).toEqual({ ok: true, message: 'Removed old.csv and its 1 transaction.' })
    expect((await app.payload.find({ collection: 'media', ...all })).totalDocs).toBe(0)

    const holding = await app.payload.create({ collection: 'holdings', data: { name: 'Car', side: 'asset', holdingType: 'vehicle' }, overrideAccess: true })
    await app.payload.create({ collection: 'holding-balances', data: { holding: holding.id, year: 2025, asOf: '2025-12-31T12:00:00.000Z', value: 9000 }, overrideAccess: true })
    expect(await actions.deleteHolding(holding.id)).toEqual({ ok: true, message: 'Deleted Car.' })
    expect((await app.payload.find({ collection: 'holdings', ...all })).totalDocs).toBe(0)
  })
})

describe('categories', () => {
  it('creates, renames and deletes categories, leaving their transactions uncategorized', async () => {
    expect(await actions.createCategory('  Food  ')).toEqual({ ok: true })
    expect(await actions.createCategory('food')).toEqual({ ok: false, error: 'That category already exists.' })
    expect(await actions.createCategory('   ')).toEqual({ ok: false, error: 'Enter a category name.' })
    const [food] = (await app.payload.find({ collection: 'expense-categories', ...all })).docs
    expect(food).toMatchObject({ name: 'Food', color: '#314b5c' })

    expect(await actions.renameCategory(food.id, ' Dining ')).toEqual({ ok: true })
    expect(await actions.renameCategory(food.id, ' ')).toEqual({ ok: false, error: 'Category names cannot be empty.' })

    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const ids = (await transactions()).slice(0, 2).map(t => t.id)
    expect(await actions.categorizeTransactions(ids, String(food.id))).toEqual({ ok: true, message: 'Updated 2 transactions.' })
    expect(await actions.deleteCategory(food.id)).toEqual({ ok: true, message: 'Deleted Dining; 2 transactions are now uncategorized.' })
    expect((await transactions()).filter(t => t.category)).toEqual([])
  })

  it('categorizeTransactions changes the type with the category', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const rows = await transactions()
    const payment = rows.find(t => t.kind === 'transfer')!
    const coffee = rows.find(t => t.description.startsWith('STARBUCKS'))!
    await actions.createCategory('Misc')
    const [misc] = (await app.payload.find({ collection: 'expense-categories', ...all })).docs

    expect(await actions.categorizeTransactions([coffee.id], 'kind:transfer')).toEqual({ ok: true })
    expect(await actions.categorizeTransactions([payment.id], String(misc.id))).toEqual({ ok: true })
    const after = await transactions()
    expect(after.find(t => t.id === coffee.id)).toMatchObject({ kind: 'transfer', category: null })
    // A credit given a spending category becomes a refund.
    expect(after.find(t => t.id === payment.id)).toMatchObject({ kind: 'refund', category: misc.id })

    expect(await actions.categorizeTransactions([coffee.id], 'kind:nonsense')).toEqual({ ok: false, error: 'Unknown category.' })
    expect(await actions.categorizeTransactions([], '')).toEqual({ ok: true })
  })
})

describe('net worth', () => {
  const lastYear = new Date().getFullYear() - 1

  it('creates a holding with a value, updates it, and deletes it with its values', async () => {
    expect(await actions.createHolding({ name: ' House ', side: 'asset', holdingType: 'property' }, 250000.456, lastYear)).toEqual({ ok: true, message: 'Added House.' })
    const [house] = (await app.payload.find({ collection: 'holdings', ...all })).docs
    let balances = (await app.payload.find({ collection: 'holding-balances', ...all })).docs
    expect(balances).toMatchObject([{ holding: house.id, year: lastYear, value: 250000.46 }])
    expect(balances[0].asOf.slice(0, 10)).toBe(`${lastYear}-12-31`)

    expect(await actions.saveHoldingValue({ holdingId: house.id }, lastYear, 260000)).toEqual({ ok: true })
    balances = (await app.payload.find({ collection: 'holding-balances', ...all })).docs
    expect(balances.map(b => b.value)).toEqual([260000])
    expect(await actions.saveHoldingValue({ holdingId: house.id }, lastYear, null)).toEqual({ ok: true })
    expect((await app.payload.find({ collection: 'holding-balances', ...all })).totalDocs).toBe(0)

    expect(await actions.updateHolding(house.id, { name: 'Home', side: 'asset', holdingType: 'property', institution: ' County ' })).toEqual({ ok: true })
    expect(await app.payload.findByID({ collection: 'holdings', id: house.id, overrideAccess: true })).toMatchObject({ name: 'Home', institution: 'County' })

    await actions.saveHoldingValue({ holdingId: house.id }, lastYear, 1)
    expect(await actions.deleteHolding(house.id)).toEqual({ ok: true, message: 'Deleted Home.' })
    expect((await app.payload.find({ collection: 'holding-balances', ...all })).totalDocs).toBe(0)
  })

  it('checks holding input', async () => {
    expect(await actions.createHolding({ name: ' ', side: 'asset', holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Enter a name.' })
    expect(await actions.createHolding({ name: 'X', side: 'other' as never, holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Choose asset or liability.' })
    expect(await actions.createHolding({ name: 'X', side: 'liability', holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Choose a type.' })
    expect(await actions.createHolding({ name: 'X', side: 'asset', holdingType: 'cash' }, -1)).toEqual({ ok: false, error: 'Enter a value of zero or more.' })
    expect(await actions.createHolding({ name: 'X', side: 'asset', holdingType: 'cash' }, 1, new Date().getFullYear() + 1)).toEqual({ ok: false, error: 'Choose a valid year.' })
    expect((await app.payload.find({ collection: 'holdings', ...all })).totalDocs).toBe(0)
  })

  it('gives an imported account a holding the first time it gets a value, and keeps closing in step', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const [card] = (await app.payload.find({ collection: 'financial-accounts', ...all })).docs
    expect(await actions.saveHoldingValue({ accountId: card.id }, lastYear, 1200)).toEqual({ ok: true })
    expect(await actions.saveHoldingValue({ accountId: card.id }, lastYear, 1300)).toEqual({ ok: true })
    const holdings = (await app.payload.find({ collection: 'holdings', ...all })).docs
    expect(holdings).toMatchObject([{ name: 'Test card', side: 'liability', holdingType: 'credit-card', institution: 'Chase', account: card.id, closed: false }])
    expect((await app.payload.find({ collection: 'holding-balances', ...all })).docs.map(b => b.value)).toEqual([1300])

    expect(await actions.setAccountClosed(card.id, true)).toEqual({ ok: true, message: 'Closed Test card.' })
    expect(await app.payload.findByID({ collection: 'holdings', id: holdings[0].id, overrideAccess: true })).toMatchObject({ closed: true })
    expect(await app.payload.findByID({ collection: 'financial-accounts', id: card.id, overrideAccess: true })).toMatchObject({ active: false })

    // Reopening the holding reopens its account.
    expect(await actions.updateHolding(holdings[0].id, { name: 'Test card', side: 'liability', holdingType: 'credit-card', closed: false })).toEqual({ ok: true })
    expect(await app.payload.findByID({ collection: 'financial-accounts', id: card.id, overrideAccess: true })).toMatchObject({ active: true })
  })
})

describe('tax returns', () => {
  const lastYear = new Date().getFullYear() - 1
  const input = { year: lastYear, wages: 100000.555, interestIncome: 12, capitalGains: -500, taxPaid: null, otherIncome: [{ label: ' Gift ', amount: 50 }, { label: '', amount: 0 }], notes: '  ' }

  it('saves one return per year, replacing the saved one', async () => {
    expect(await actions.saveTaxReturn(input)).toEqual({ ok: true, message: `Saved your ${lastYear} tax return.` })
    expect(await actions.saveTaxReturn({ ...input, wages: 1, otherIncome: [] })).toMatchObject({ ok: true })
    const docs = (await app.payload.find({ collection: 'tax-returns', ...all })).docs
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ year: lastYear, wages: 1, interestIncome: 12, capitalGains: -500, taxPaid: null, otherIncome: [], notes: null })
  })

  it('rounds amounts to cents and keeps named other income lines', async () => {
    await actions.saveTaxReturn(input)
    const [doc] = (await app.payload.find({ collection: 'tax-returns', ...all })).docs
    expect(doc.wages).toBe(100000.56)
    expect(doc.otherIncome).toMatchObject([{ label: 'Gift', amount: 50 }])
  })

  it('checks the input', async () => {
    expect(await actions.saveTaxReturn({ ...input, year: 1800 })).toEqual({ ok: false, error: 'Choose a valid tax year.' })
    expect(await actions.saveTaxReturn({ ...input, wages: -1 })).toEqual({ ok: false, error: 'Enter a valid amount for W-2 wages.' })
    expect(await actions.saveTaxReturn({ ...input, taxPaid: Number.NaN })).toEqual({ ok: false, error: 'Enter a valid amount for tax paid.' })
    expect(await actions.saveTaxReturn({ ...input, otherIncome: [{ label: ' ', amount: 5 }] })).toEqual({ ok: false, error: 'Name each other income line.' })
  })

  it('deletes a return', async () => {
    await actions.saveTaxReturn(input)
    const [doc] = (await app.payload.find({ collection: 'tax-returns', ...all })).docs
    expect(await actions.deleteTaxReturn(doc.id)).toEqual({ ok: true, message: `Deleted your ${lastYear} tax return.` })
    expect((await app.payload.find({ collection: 'tax-returns', ...all })).totalDocs).toBe(0)
  })
})
