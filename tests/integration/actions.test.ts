import fs from 'node:fs'
import path from 'node:path'
import { asc, eq } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readStatement } from '../helpers/fixtures'
import { startDatabase, type TestDatabase } from '../helpers/database'

// The dashboard's server actions, run on a fresh, migrated database.
// Next.js's request cookies are replaced by a test double so a test can be signed in or out.

const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => request.cookies.set(name, value),
  }),
}))

let app: TestDatabase
let actions: typeof import('@/app/(frontend)/actions')
let db: typeof import('@/db')
let auth: typeof import('@/lib/auth')

beforeAll(async () => {
  app = await startDatabase()
  actions = await import('@/app/(frontend)/actions')
  db = await import('@/db')
  auth = await import('@/lib/auth')
  await auth.createAccount(db.getDb(), { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' })
})

afterAll(async () => {
  await app?.close()
})

async function signIn() {
  const account = await auth.signIn(db.getDb(), 'tester@example.com', 'correct horse battery')
  request.cookies = new Map([[auth.SESSION_COOKIE, await auth.sessionToken(db.getDb(), account.id)]])
}

/** Every row of a table, oldest first. */
const rowsOf = <T extends SQLiteTable>(table: T) => db.getDb().select().from(table as SQLiteTable).orderBy(asc((table as unknown as { id: never }).id)) as unknown as Promise<T['$inferSelect'][]>

/** Empties the finance tables so each test starts clean. */
async function clearData() {
  for (const table of [db.transactions, db.statements, db.holdingBalances, db.holdings, db.taxReturnsOtherIncome, db.taxReturns, db.expenseCategories, db.financialAccounts, db.media, db.settings, db.categoryRules, db.merchantGroups]) {
    await db.getDb().delete(table)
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
  return db.getDb().select().from(db.transactions).orderBy(asc(db.transactions.date), asc(db.transactions.id))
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
    expect((await rowsOf(db.expenseCategories)).length).toBe(0)
  })
})

describe('importStatement', () => {
  it('imports a CSV into a new account, keeps the original file and records the statement', async () => {
    const result = await actions.importStatement(csvForm('chase-card.csv', newCard))
    expect(result).toMatchObject({ ok: true, message: 'Imported 6 transactions.' })

    const accounts = (await rowsOf(db.financialAccounts))
    expect(accounts).toMatchObject([{ nickname: 'Test card', institution: 'Chase', accountType: 'credit-card', lastFour: '1234', active: true }])
    const [statement] = (await rowsOf(db.statements))
    expect(statement).toMatchObject({ displayName: 'chase-card.csv', status: 'imported', importedCount: 6, skippedCount: 0, accountId: accounts[0].id })
    expect(statement.periodStart.slice(0, 10)).toBe('2026-02-01')
    expect(statement.periodEnd.slice(0, 10)).toBe('2026-02-09')
    const media = (await rowsOf(db.media)).find(row => row.id === statement.fileId)!
    // Kept in the uploads folder as chase-card-original.csv.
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
    expect(rows.every(t => t.statementId === statement.id && t.accountId === accounts[0].id)).toBe(true)
  })

  it('matches bank categories to your categories by name, and never creates categories', async () => {
    await actions.createCategory('shopping')
    await actions.createCategory('Groceries')
    await actions.importStatement(csvForm('amex.csv', { ...newCard, accountInstitution: 'Amex' }))
    const categories = (await rowsOf(db.expenseCategories))
    const idOf = (name: string) => categories.find(c => c.name === name)!.id
    expect(categories).toHaveLength(2)
    const rows = await transactions()
    // "Merchandise & Supplies-Groceries" matches Groceries; "Restaurant-Restaurant" matches nothing.
    expect(rows.map(t => [t.description, t.categoryId])).toEqual([
      ['AplPay UBER EATS', null],
      ['WHOLE FOODS MARKET', idOf('Groceries')],
      ['AUTOPAY PAYMENT - THANK YOU', null],
      ['WHOLE FOODS MARKET', idOf('Groceries')],
    ])
  })

  it('returns the recurring charges to review, and "Got it" hides one', async () => {
    const { loadReviewedCharges } = await import('@/lib/wallet-data')
    const months = 'Date,Description,Amount\n08/25/2026,HLU*HULUPLUS HULU.COM/BILL,13.25\n09/25/2026,HLU*HULUPLUS HULU.COM/BILL,13.25\n09/28/2026,TRADER JOES #552,31.20\n'
    const result = await actions.importStatement(csvForm('sep.csv', newCard, months))
    expect(result).toMatchObject({ ok: true, message: 'Imported 3 transactions.' })
    expect(result.ok && result.review.items.map(item => [item.key, item.type, item.amount])).toEqual([['hlu huluplu', 'new', 13.25]])
    expect(await actions.markChargeReviewed('hlu huluplu', 1325)).toEqual({ ok: true })
    expect(await loadReviewedCharges(db.getDb())).toEqual({ 'hlu huluplu': 1325 })
    expect(await actions.markChargeReviewed('hlu huluplu', 1399)).toEqual({ ok: true })
    expect(await loadReviewedCharges(db.getDb())).toEqual({ 'hlu huluplu': 1399 })
    expect(await actions.markChargeReviewed('', 1)).toEqual({ ok: false, error: 'Unknown charge.' })
    expect(await actions.markChargeReviewed('x', -1)).toEqual({ ok: false, error: 'Unknown amount.' })

    const [account] = (await rowsOf(db.financialAccounts))
    const october = 'Date,Description,Amount\n10/25/2026,HLU*HULUPLUS HULU.COM/BILL,13.25\n'
    expect(await actions.importStatement(csvForm('oct.csv', { accountId: String(account.id) }, october))).toMatchObject({ ok: true, message: 'Imported 1 transaction.', review: { items: [] } })
  })

  it('skips rows already imported into the same account, but keeps identical rows within one file', async () => {
    const twoCoffees = 'Date,Description,Amount\n01/02/2026,COFFEE,4.50\n01/02/2026,COFFEE,4.50\n01/03/2026,PAYMENT RECEIVED,-9.00\n'
    expect(await actions.importStatement(csvForm('jan.csv', newCard, twoCoffees))).toMatchObject({ ok: true, message: 'Imported 3 transactions.' })
    const [account] = (await rowsOf(db.financialAccounts))
    const overlapping = `${twoCoffees}01/04/2026,BAGEL,3.00\n`
    expect(await actions.importStatement(csvForm('jan-again.csv', { accountId: String(account.id) }, overlapping))).toMatchObject({
      ok: true,
      message: 'Imported 1 transaction, skipped 3 already imported.',
    })
    expect(await transactions()).toHaveLength(4)
    const statements = (await rowsOf(db.statements))
    expect(statements.map(s => [s.importedCount, s.skippedCount])).toEqual([[3, 0], [1, 3]])
  })

  it('reuses your past choices for the same merchant', async () => {
    await actions.createCategory('Coffee')
    const [coffee] = (await rowsOf(db.expenseCategories))
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const starbucks = (await transactions()).find(t => t.description.startsWith('STARBUCKS'))!
    expect(await actions.categorizeTransactions([starbucks.id], String(coffee.id))).toEqual({ ok: true })
    const next = 'Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n03/01/2026,03/01/2026,STARBUCKS STORE 00999,Food & Drink,Sale,-5.00,\n'
    const [account] = (await rowsOf(db.financialAccounts))
    expect(await actions.importStatement(csvForm('march.csv', { accountId: String(account.id) }, next))).toMatchObject({
      ok: true,
      message: 'Imported 1 transaction, 1 categorized from your past choices.',
    })
    const march = (await transactions()).find(t => t.description === 'STARBUCKS STORE 00999')!
    expect(march.categoryId).toBe(coffee.id)
    // Your choice is marked as yours; what the import filled in is not, so it can't reinforce itself.
    expect((await transactions()).filter(t => t.handSet).map(t => t.id)).toEqual([starbucks.id])
  })

  it('leaves Venmo payments uncategorized unless you have categorized that exact amount twice, up to your limit', async () => {
    await actions.createCategory('Utilities')
    const [utilities] = (await rowsOf(db.expenseCategories))
    const venmo = (rows: Array<[string, number]>) => `Date,Description,Amount\n${rows.map(([date, amount], index) => `${date},VENMO PAYMENT 10${index}${amount} WEB ID: 3264681992,${amount.toFixed(2)}`).join('\n')}\n`
    await actions.importStatement(csvForm('jan.csv', newCard, venmo([['01/05/2026', 72], ['01/20/2026', 300], ['01/21/2026', 14]])))
    const [account] = (await rowsOf(db.financialAccounts))
    const first = await transactions()
    const idOf = (amount: number) => first.find(t => t.amount === amount)!.id

    // One choice for "Venmo" is not a rule for every Venmo payment.
    await actions.categorizeTransactions([idOf(72), idOf(300)], String(utilities.id))
    await actions.importStatement(csvForm('feb.csv', { accountId: String(account.id) }, venmo([['02/05/2026', 72], ['02/20/2026', 300], ['02/21/2026', 45]])))
    expect((await transactions()).filter(t => t.date.startsWith('2026-02')).map(t => t.categoryId)).toEqual([null, null, null])

    // The same amount, chosen twice, is. Above the limit it still isn't, until the limit is raised.
    const february = await transactions()
    await actions.categorizeTransactions(february.filter(t => t.date.startsWith('2026-02') && t.amount !== 45).map(t => t.id), String(utilities.id))
    const march = venmo([['03/05/2026', 72], ['03/20/2026', 300], ['03/21/2026', 45]])
    // Two of the March payments ($72 and $300 on the 5th and 20th of each month) are recurring now.
    expect(await actions.importStatement(csvForm('mar.csv', { accountId: String(account.id) }, march))).toMatchObject({ ok: true, message: 'Imported 3 transactions, 1 categorized from your past choices.', review: { items: [{ key: 'venmo@30000' }, { key: 'venmo@7200' }] } })
    expect((await transactions()).filter(t => t.date.startsWith('2026-03')).map(t => [t.amount, t.categoryId])).toEqual([[72, utilities.id], [300, null], [45, null]])

    expect(await actions.savePlatformLimit(-1)).toEqual({ ok: false, error: 'Enter an amount of zero or more.' })
    expect(await actions.savePlatformLimit(500)).toEqual({ ok: true, message: 'Saved.' })
    const april = venmo([['04/20/2026', 300]])
    await actions.importStatement(csvForm('apr.csv', { accountId: String(account.id) }, april))
    expect((await transactions()).find(t => t.date.startsWith('2026-04'))).toMatchObject({ categoryId: utilities.id, handSet: false })
  })

  it('applies the rules you set: pins first, even above the limit, and nothing for a rule turned off', async () => {
    await actions.createCategory('Rent')
    await actions.createCategory('Groceries')
    const [rent, groceries] = (await rowsOf(db.expenseCategories))
    expect(await actions.saveRuleEdit({ merchant: 'ZELLE PAYMENT TO LANDLORD', amount: 1900, choice: String(rent.id) })).toEqual({ ok: true })
    expect(await actions.saveRuleEdit({ merchant: 'Corner Shop', amount: null, choice: null })).toEqual({ ok: true })
    // Saving again replaces the rule rather than adding a second one.
    expect(await actions.saveRuleEdit({ merchant: 'safeway', amount: null, choice: 'kind:transfer' })).toEqual({ ok: true })
    expect(await actions.saveRuleEdit({ merchant: 'SAFEWAY #12', amount: null, choice: String(groceries.id) })).toEqual({ ok: true })
    expect((await rowsOf(db.categoryRules)).map(r => [r.merchant, r.direction, r.amountCents, r.choice])).toEqual([
      ['zelle', 'debit', 190000, String(rent.id)],
      ['corner shop', null, null, null],
      ['safeway', null, null, String(groceries.id)],
    ])

    const source = 'Date,Description,Amount\n05/01/2026,ZELLE PAYMENT TO LANDLORD,1900.00\n05/02/2026,CORNER SHOP,8.00\n05/03/2026,SAFEWAY #3,41.00\n'
    expect(await actions.importStatement(csvForm('may.csv', newCard, source))).toMatchObject({ ok: true, message: 'Imported 3 transactions, 2 categorized from your past choices.' })
    expect((await transactions()).map(t => [t.description, t.categoryId, t.handSet])).toEqual([
      ['ZELLE PAYMENT TO LANDLORD', rent.id, false],
      ['CORNER SHOP', null, false],
      ['SAFEWAY #3', groceries.id, false],
    ])

    // Removing a rule lets learning apply again; deleting a category removes rules pinned to it.
    expect(await actions.removeRuleEdit({ merchant: 'corner shop', amount: null })).toEqual({ ok: true })
    await actions.deleteCategory(rent.id)
    expect((await rowsOf(db.categoryRules)).map(r => r.merchant)).toEqual(['safeway'])
  })

  it('limits a rule to one account, or covers everything else on an account', async () => {
    await actions.createCategory('Dining')
    await actions.createCategory('Groceries')
    const [dining, groceries] = (await rowsOf(db.expenseCategories))
    const source = 'Date,Description,Amount\n05/01/2026,COSTCO WHSE #1,80.00\n05/02/2026,NEW BISTRO,30.00\n'
    await actions.importStatement(csvForm('may.csv', newCard, source))
    const [card] = (await rowsOf(db.financialAccounts))
    expect(await actions.saveRuleEdit({ merchant: 'Costco', accountId: card.id, amount: null, choice: String(groceries.id) })).toEqual({ ok: true })
    expect(await actions.saveRuleEdit({ merchant: '', accountId: card.id, amount: null, choice: String(dining.id) })).toEqual({ ok: true })
    expect((await rowsOf(db.categoryRules)).map(r => [r.merchant, r.accountId, r.choice])).toEqual([
      ['costco', card.id, String(groceries.id)],
      ['', card.id, String(dining.id)],
    ])

    // On that card: Costco by its rule, the new place by the card's rule. On another card: neither.
    await actions.importStatement(csvForm('june.csv', { accountId: String(card.id) }, source.replaceAll('05/', '06/')))
    await actions.importStatement(csvForm('june-other.csv', { ...newCard, accountNickname: 'Other card' }, source.replaceAll('05/', '06/')))
    const june = (await transactions()).filter(t => t.date.startsWith('2026-06'))
    // "Costco" covers "COSTCO WHSE" too.
    expect(june.map(t => [t.accountId === card.id, t.description, t.categoryId]).sort((a, b) => Number(b[0]) - Number(a[0]))).toEqual([
      [true, 'COSTCO WHSE #1', groceries.id],
      [true, 'NEW BISTRO', dining.id],
      [false, 'COSTCO WHSE #1', null],
      [false, 'NEW BISTRO', null],
    ])

    expect(await actions.removeRuleEdit({ merchant: '', accountId: card.id, amount: null })).toEqual({ ok: true })
    expect((await rowsOf(db.categoryRules)).map(r => r.merchant)).toEqual(['costco'])
    expect(await actions.saveRuleEdit({ merchant: '', accountId: null, amount: null, choice: String(dining.id) })).toEqual({ ok: false, error: 'Enter a merchant name, or choose an account.' })
    expect(await actions.saveRuleEdit({ merchant: '', accountId: card.id, amount: 5, choice: String(dining.id) })).toEqual({ ok: false, error: 'An exact amount needs a merchant too.' })
    expect(await actions.saveRuleEdit({ merchant: 'Shop', accountId: 9999, amount: null, choice: String(dining.id) })).toEqual({ ok: false, error: 'Not Found' })
  })

  it('checks the rules you set', async () => {
    await actions.createCategory('Fun')
    const [fun] = (await rowsOf(db.expenseCategories))
    expect(await actions.saveRuleEdit({ merchant: 'VENMO PAYMENT 123', amount: null, choice: String(fun.id) })).toEqual({ ok: false, error: 'Payments through apps like Venmo need an exact amount for a category rule.' })
    expect(await actions.saveRuleEdit({ merchant: 'Venmo', amount: null, choice: null })).toEqual({ ok: true })
    expect(await actions.saveRuleEdit({ merchant: '#123', amount: null, choice: String(fun.id) })).toEqual({ ok: false, error: 'Enter a merchant name.' })
    expect(await actions.saveRuleEdit({ merchant: 'Shop', amount: -2, choice: String(fun.id) })).toEqual({ ok: false, error: 'Enter an amount above zero, or leave it empty.' })
    expect(await actions.saveRuleEdit({ merchant: 'Shop', amount: null, choice: '' })).toEqual({ ok: false, error: 'Choose a category.' })
    expect(await actions.saveRuleEdit({ merchant: 'Shop', amount: null, choice: '9999' })).toEqual({ ok: false, error: 'Not Found' })
  })

  it('saves the categories you pick in the preview as your own choices', async () => {
    await actions.createCategory('Coffee')
    const [coffee] = (await rowsOf(db.expenseCategories))
    const source = 'Date,Description,Amount\n01/02/2026,COFFEE,4.50\n01/03/2026,BAGEL,3.00\n01/04/2026,TEA,2.00\n01/05/2026,CAKE,6.00\n'
    // Row positions in the file; an unknown category and a made-up value are ignored.
    const choices = JSON.stringify({ 0: String(coffee.id), 1: 'kind:transfer', 2: '9999', 3: 'nonsense' })
    expect(await actions.importStatement(csvForm('jan.csv', { ...newCard, choices }, source))).toMatchObject({ ok: true, message: 'Imported 4 transactions.' })
    expect((await transactions()).map(t => [t.description, t.kind, t.categoryId, t.handSet])).toEqual([
      ['COFFEE', 'expense', coffee.id, true],
      ['BAGEL', 'transfer', null, true],
      ['TEA', 'expense', null, false],
      ['CAKE', 'expense', null, false],
    ])
  })

  it('treats Zelle to the signed-in person as a transfer', async () => {
    await actions.importStatement(csvForm('chase-checking.csv', { ...newCard, accountType: 'checking' }))
    const zelle = (await transactions()).find(t => t.description.startsWith('Zelle payment from JANE TESTER'))!
    expect(zelle.kind).toBe('transfer')
  })

  it('explains what is wrong with a bad upload, and imports nothing', async () => {
    expect(await actions.importStatement(new FormData())).toMatchObject({ ok: false, error: 'Choose a CSV file to import.' })
    expect(await actions.importStatement(csvForm('x.csv', newCard, 'Foo,Bar\n1,2\n'))).toMatchObject({ ok: false, error: expect.stringContaining('not recognized yet') })
    expect(await actions.importStatement(csvForm('chase-card.csv', { accountNickname: 'Card' }))).toMatchObject({ ok: false, error: 'Give the new account a nickname and institution.' })
    expect(await actions.importStatement(csvForm('chase-card.csv', { ...newCard, accountType: 'boat' }))).toMatchObject({ ok: false, error: 'Choose an account type.' })
    const big = new FormData()
    big.set('file', new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.csv'))
    expect(await actions.importStatement(big)).toMatchObject({ ok: false, error: 'The CSV must be smaller than 10 MB.' })
    expect(await transactions()).toEqual([])
  })
})

describe('moveStatement and undoStatement', () => {
  it('moves an import to another account, merging rows that are already there', async () => {
    await actions.importStatement(csvForm('bilt.csv', { ...newCard, accountNickname: 'Wrong card' }))
    await actions.importStatement(csvForm('bilt.csv', { ...newCard, accountNickname: 'Right card' }, readStatement('bilt.csv').split('\n').slice(0, 2).join('\n')))
    const accounts = (await rowsOf(db.financialAccounts))
    const right = accounts.find(a => a.nickname === 'Right card')!
    const statements = (await rowsOf(db.statements))
    expect(await actions.moveStatement(statements[0].id, right.id)).toEqual({ ok: true, message: 'Moved 2 transactions to Right card; 1 already there was merged.' })
    const rows = await transactions()
    expect(rows).toHaveLength(3)
    expect(rows.every(t => t.accountId === right.id)).toBe(true)
    expect(rows.every(t => t.externalId?.startsWith(`${right.id}|`))).toBe(true)
    expect(((await rowsOf(db.statements)).find(row => row.id === statements[0].id)!).accountId).toBe(right.id)
    // Moving to the account it's already in does nothing.
    expect(await actions.moveStatement(statements[0].id, right.id)).toEqual({ ok: true })
  })

  it('undoes an import: its transactions, the statement and the saved file', async () => {
    await actions.importStatement(csvForm('wells-fargo.csv', newCard))
    const [statement] = (await rowsOf(db.statements))
    expect(await actions.undoStatement(statement.id)).toEqual({ ok: true, message: 'Removed wells-fargo.csv and its 3 transactions.' })
    expect(await transactions()).toEqual([])
    expect((await rowsOf(db.statements)).length).toBe(0)
    expect((await rowsOf(db.media)).length).toBe(0)
  })
})

describe('checkImports and applyRecheck', () => {
  const header = 'Date,Time,Cardholder,Amount,Points,Balance,Status,Type,Merchant,Description'
  const line = (day: number, amount: number, status: string, merchant: string) => `2026-09-0${day},10:00:00,Jane Tester,${amount}.00,0,,${status},Purchase,${merchant},${merchant}`
  const uploads = () => path.join(app.dir, 'uploads')

  /** Imports a file as if every row had posted, then puts the bank's real statuses back in the saved copy. */
  async function importWithOldBug(lines: string[]) {
    const real = [header, ...lines].join('\n')
    await actions.importStatement(csvForm('old.csv', newCard, real.replaceAll('Declined', 'Posted')))
    const [saved] = await rowsOf(db.media)
    fs.writeFileSync(path.join(uploads(), saved.filename!), real)
  }

  async function check(statementId: number | null = null) {
    const result = await actions.checkImports(statementId)
    if (!result.ok) throw new Error(result.error)
    return result.review
  }

  it('lists declined charges without changing anything, then removes them after a backup', async () => {
    await importWithOldBug([line(1, 25, 'Posted', 'Diner'), line(2, 310, 'Declined', 'Tickets'), line(3, 40, 'Declined', 'Hotel'), line(3, 40, 'Posted', 'Hotel')])
    const rows = await transactions()
    await actions.createCategory('Travel')
    const [travel] = await rowsOf(db.expenseCategories)
    // You categorized the second of two identical Hotel rows, so that's the one to keep.
    await actions.categorizeTransactions([rows[3].id], String(travel.id))

    const review = await check()
    expect(review.items.map(item => [item.type, item.before?.description, item.heldBecause])).toEqual([['remove', 'Hotel', ''], ['remove', 'Tickets', '']])
    expect(await transactions()).toHaveLength(4)

    const include = review.items.map(item => item.id)
    expect(await actions.applyRecheck({ statementId: null, token: review.token, include, choices: {} })).toEqual({ ok: true, message: 'Re-checked your imports: 2 removed. A backup was saved first.' })
    const after = await transactions()
    expect(after.map(t => [t.description, t.categoryId, t.handSet])).toEqual([['Diner', null, false], ['Hotel', travel.id, true]])
    // Renumbered, so importing the same rows again still recognises them.
    expect(after[1].externalId).toMatch(/\|1$/)
    expect(await actions.importStatement(csvForm('again.csv', { accountId: String(after[1].accountId) }, [header, line(3, 40, 'Posted', 'Hotel')].join('\n')))).toMatchObject({ ok: true, message: expect.stringContaining('Imported 0') })
    expect(fs.readdirSync(path.join(app.dir, 'backups')).some(name => name.endsWith('before-recheck.db'))).toBe(true)
    expect((await check()).items).toEqual([])
  })

  it('adds a missing row with the category you picked, and only what you included', async () => {
    await importWithOldBug([line(1, 25, 'Posted', 'Diner'), line(2, 310, 'Declined', 'Tickets')])
    const [diner] = await transactions()
    await db.getDb().delete(db.transactions).where(eq(db.transactions.id, diner.id))
    await actions.createCategory('Dining')
    const [dining] = await rowsOf(db.expenseCategories)
    const review = await check(diner.statementId)
    const add = review.items.find(item => item.type === 'add')!
    expect(add).toMatchObject({ uncategorized: true, after: { description: 'Diner', amount: 25 } })
    expect(await actions.applyRecheck({ statementId: diner.statementId, token: review.token, include: [add.id], choices: { [add.id]: String(dining.id) } })).toMatchObject({ ok: true })
    const after = await transactions()
    expect(after.map(t => [t.description, t.categoryId, t.handSet])).toEqual([['Diner', dining.id, true], ['Tickets', null, false]])
    expect(after[0].externalId).toBe(diner.externalId)
  })

  it('remembers what a bank status means, for imports and re-checks', async () => {
    const source = [header, line(1, 25, 'Posted', 'Diner'), line(2, 50, 'Other', 'Subscription')].join('\n')
    await actions.importStatement(csvForm('first.csv', newCard, source))
    expect(await transactions()).toHaveLength(2)
    expect((await check()).items).toEqual([])

    expect(await actions.saveStatusLabel('Robinhood', 'Other', 'skip')).toMatchObject({ ok: true })
    expect((await check()).items.map(item => [item.type, item.before?.description, item.reason])).toEqual([['remove', 'Subscription', 'You always skip “Other”']])
    await actions.importStatement(csvForm('second.csv', { ...newCard, accountNickname: 'Second' }, source))
    expect((await transactions()).map(t => t.description)).toEqual(['Diner', 'Diner', 'Subscription'])

    // Another bank's "Other" isn't affected, and taking it back imports them again.
    expect(await actions.saveStatusLabel('Robinhood', 'other', null)).toMatchObject({ ok: true })
    expect(await actions.saveStatusLabel('Citi', 'Other', 'skip')).toMatchObject({ ok: true })
    expect((await check()).items.map(item => [item.type, item.after?.description])).toEqual([['add', 'Subscription']])
    expect(await actions.saveStatusLabel('Citi', 'Other', 'maybe' as never)).toMatchObject({ ok: false })
  })

  it('leaves out the rows you chose, and remembers them until the import is undone', async () => {
    const source = [header, line(1, 25, 'Posted', 'Diner'), line(2, 50, 'Posted', 'Coffee'), line(2, 50, 'Posted', 'Coffee')].join('\n')
    expect(await actions.importStatement(csvForm('first.csv', { ...newCard, leftOut: '[0, 1]' }, source))).toMatchObject({ ok: true, message: expect.stringContaining('skipped 2 you chose not to import') })
    const rows = await transactions()
    expect(rows.map(t => t.description)).toEqual(['Coffee'])
    // The one that was kept is numbered first, so the next import recognises it.
    expect(rows[0].externalId).toMatch(/\|1$/)
    const { loadWalletData } = await import('@/lib/wallet-data')
    expect((await loadWalletData(db.getDb())).leftOutRows).toEqual([`${rows[0].accountId}|2026-09-01|debit|2500|diner`, `${rows[0].accountId}|2026-09-02|debit|5000|coffee`])
    expect((await check()).items.map(item => [item.type, item.after?.description, item.heldBecause])).toEqual([
      ['add', 'Coffee', 'you chose not to import it'],
      ['add', 'Diner', 'you chose not to import it'],
    ])
    await actions.undoStatement(rows[0].statementId!)
    expect(await db.getDb().select().from(db.settings)).toEqual([])
  })

  it('keeps a reversed charge out without remembering it as your choice, and keeps one you included', async () => {
    const source = [header, line(1, 25, 'Posted', 'Diner'), line(2, 76, 'Reversed', 'Book Fair')].join('\n')
    expect(await actions.importStatement(csvForm('first.csv', { ...newCard, leftOut: '[1]' }, source))).toMatchObject({ ok: true, message: expect.stringContaining('skipped 1 reversed') })
    expect((await transactions()).map(t => t.description)).toEqual(['Diner'])
    expect(await db.getDb().select().from(db.settings)).toEqual([])
    expect((await check()).items).toEqual([])

    await actions.importStatement(csvForm('second.csv', { ...newCard, accountNickname: 'Second', leftOut: '[]' }, source))
    const kept = (await transactions()).find(t => t.description === 'Book Fair')!
    expect((await check()).items).toEqual([])
    await actions.undoStatement(kept.statementId!)
    expect(await db.getDb().select().from(db.settings)).toEqual([])
  })

  it('refuses a review made from older data, and keeps rows whose file is gone', async () => {
    await importWithOldBug([line(1, 25, 'Posted', 'Diner'), line(2, 310, 'Declined', 'Tickets')])
    const review = await check()
    const rows = await transactions()
    await actions.setReimbursed(rows[1].id, 10)
    expect(await actions.applyRecheck({ statementId: null, token: review.token, include: review.items.map(item => item.id), choices: {} })).toMatchObject({ ok: false, error: expect.stringContaining('changed since') })
    expect((await check()).items[0]).toMatchObject({ reimbursed: 10, heldBecause: 'you marked it reimbursed' })
    fs.rmSync(path.join(uploads(), (await rowsOf(db.media))[0].filename!))
    expect(await check()).toMatchObject({ items: [], filesRead: 0, unreadable: ['old.csv'] })
    expect(await transactions()).toHaveLength(2)
  })
})

describe('categories', () => {
  it('creates, renames and deletes categories, leaving their transactions uncategorized', async () => {
    expect(await actions.createCategory('  Food  ')).toEqual({ ok: true })
    expect(await actions.createCategory('food')).toEqual({ ok: false, error: 'That category already exists.' })
    expect(await actions.createCategory('   ')).toEqual({ ok: false, error: 'Enter a category name.' })
    const [food] = (await rowsOf(db.expenseCategories))
    expect(food).toMatchObject({ name: 'Food', color: '#314b5c' })

    expect(await actions.renameCategory(food.id, ' Dining ')).toEqual({ ok: true })
    expect(await actions.renameCategory(food.id, ' ')).toEqual({ ok: false, error: 'Category names cannot be empty.' })

    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const ids = (await transactions()).slice(0, 2).map(t => t.id)
    expect(await actions.categorizeTransactions(ids, String(food.id))).toEqual({ ok: true, message: 'Updated 2 transactions.' })
    expect(await actions.deleteCategory(food.id)).toEqual({ ok: true, message: 'Deleted Dining; 2 transactions are now uncategorized.' })
    expect((await transactions()).filter(t => t.categoryId)).toEqual([])
  })

  it('categorizeTransactions changes the type with the category', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const rows = await transactions()
    const payment = rows.find(t => t.kind === 'transfer')!
    const coffee = rows.find(t => t.description.startsWith('STARBUCKS'))!
    await actions.createCategory('Misc')
    const [misc] = (await rowsOf(db.expenseCategories))

    expect(await actions.categorizeTransactions([coffee.id], 'kind:transfer')).toEqual({ ok: true })
    expect(await actions.categorizeTransactions([payment.id], String(misc.id))).toEqual({ ok: true })
    const after = await transactions()
    expect(after.find(t => t.id === coffee.id)).toMatchObject({ kind: 'transfer', categoryId: null })
    // A credit given a spending category becomes a refund.
    expect(after.find(t => t.id === payment.id)).toMatchObject({ kind: 'refund', categoryId: misc.id })

    expect(await actions.categorizeTransactions([coffee.id], 'kind:nonsense')).toEqual({ ok: false, error: 'Unknown category.' })
    expect(await actions.categorizeTransactions([], '')).toEqual({ ok: true })
  })
})

describe('reimbursements', () => {
  it('records full and partial reimbursements on purchases, and removes them', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const rows = await transactions()
    const coffee = rows.find(t => t.description.startsWith('STARBUCKS'))!
    const payment = rows.find(t => t.kind === 'transfer')!

    expect(await actions.setReimbursed(coffee.id, coffee.amount)).toEqual({ ok: true })
    expect((await transactions()).find(t => t.id === coffee.id)).toMatchObject({ reimbursed: coffee.amount, handSet: false })
    expect(await actions.setReimbursed(coffee.id, 2.005)).toEqual({ ok: true })
    expect((await transactions()).find(t => t.id === coffee.id)?.reimbursed).toBe(2.01)

    expect(await actions.setReimbursed(coffee.id, coffee.amount + 0.01)).toEqual({ ok: false, error: 'The reimbursement can’t be more than the purchase.' })
    expect(await actions.setReimbursed(coffee.id, 0)).toEqual({ ok: false, error: 'Enter an amount above zero.' })
    expect(await actions.setReimbursed(payment.id, 1)).toEqual({ ok: false, error: 'Only purchases and fees can be reimbursed.' })

    expect(await actions.setReimbursed(coffee.id, null)).toEqual({ ok: true })
    expect((await transactions()).find(t => t.id === coffee.id)?.reimbursed).toBeNull()
  })

  it('drops the reimbursement when a purchase becomes a transfer', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const coffee = (await transactions()).find(t => t.description.startsWith('STARBUCKS'))!
    await actions.setReimbursed(coffee.id, 1)
    await actions.categorizeTransactions([coffee.id], '')
    expect((await transactions()).find(t => t.id === coffee.id)?.reimbursed).toBe(1)
    await actions.categorizeTransactions([coffee.id], 'kind:transfer')
    expect((await transactions()).find(t => t.id === coffee.id)?.reimbursed).toBeNull()
  })
})

describe('moving and splitting charges', () => {
  const saved = async (id: number) => JSON.parse((await transactions()).find(t => t.id === id)?.countedIn ?? 'null')

  it('saves the months a charge counts in, and puts it back', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const rows = await transactions()
    const coffee = rows.find(t => t.description.startsWith('STARBUCKS'))!
    const payment = rows.find(t => t.kind === 'transfer')!

    expect(await actions.moveOrSplit(coffee.id, [{ month: '2030-02', amount: coffee.amount - 1 }, { month: '2030-01', amount: 1 }])).toEqual({ ok: true })
    expect(await saved(coffee.id)).toEqual([{ month: '2030-01', amount: 1 }, { month: '2030-02', amount: Math.round((coffee.amount - 1) * 100) / 100 }])
    expect((await transactions()).find(t => t.id === coffee.id)).toMatchObject({ date: coffee.date, amount: coffee.amount, handSet: false })

    expect(await actions.moveOrSplit(coffee.id, [{ month: '2030-01', amount: 1 }])).toEqual({ ok: false, error: 'The amounts must add up to the charge.' })
    expect(await actions.moveOrSplit(payment.id, [{ month: '2030-01', amount: payment.amount }])).toEqual({ ok: false, error: 'Only purchases and fees can be moved or split.' })
    expect(await saved(coffee.id)).toHaveLength(2)

    // All of it in the month it was paid is the same as undoing it.
    expect(await actions.moveOrSplit(coffee.id, [{ month: coffee.date.slice(0, 7), amount: coffee.amount }])).toEqual({ ok: true })
    expect(await saved(coffee.id)).toBeNull()
  })

  it('goes when the charge becomes a transfer', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const coffee = (await transactions()).find(t => t.description.startsWith('STARBUCKS'))!
    await actions.moveOrSplit(coffee.id, [{ month: '2030-01', amount: coffee.amount }])
    await actions.categorizeTransactions([coffee.id], '')
    expect(await saved(coffee.id)).toHaveLength(1)
    await actions.categorizeTransactions([coffee.id], 'kind:transfer')
    expect(await saved(coffee.id)).toBeNull()
  })
})

describe('net worth', () => {
  const lastYear = new Date().getFullYear() - 1

  it('creates a holding with a value, updates it, and deletes it with its values', async () => {
    expect(await actions.createHolding({ name: ' House ', side: 'asset', holdingType: 'property' }, 250000.456, lastYear)).toEqual({ ok: true, message: 'Added House.' })
    const [house] = (await rowsOf(db.holdings))
    let balances = (await rowsOf(db.holdingBalances))
    expect(balances).toMatchObject([{ holdingId: house.id, year: lastYear, value: 250000.46 }])
    expect(balances[0].asOf.slice(0, 10)).toBe(`${lastYear}-12-31`)

    expect(await actions.saveHoldingValue({ holdingId: house.id }, lastYear, 260000)).toEqual({ ok: true })
    balances = (await rowsOf(db.holdingBalances))
    expect(balances.map(b => b.value)).toEqual([260000])
    expect(await actions.saveHoldingValue({ holdingId: house.id }, lastYear, null)).toEqual({ ok: true })
    expect((await rowsOf(db.holdingBalances)).length).toBe(0)

    expect(await actions.updateHolding(house.id, { name: 'Home', side: 'asset', holdingType: 'property', institution: ' County ' })).toEqual({ ok: true })
    expect((await rowsOf(db.holdings)).find(row => row.id === house.id)!).toMatchObject({ name: 'Home', institution: 'County' })

    await actions.saveHoldingValue({ holdingId: house.id }, lastYear, 1)
    expect(await actions.deleteHolding(house.id)).toEqual({ ok: true, message: 'Deleted Home.' })
    expect((await rowsOf(db.holdingBalances)).length).toBe(0)
  })

  it('checks holding input', async () => {
    expect(await actions.createHolding({ name: ' ', side: 'asset', holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Enter a name.' })
    expect(await actions.createHolding({ name: 'X', side: 'other' as never, holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Choose asset or liability.' })
    expect(await actions.createHolding({ name: 'X', side: 'liability', holdingType: 'property' }, null)).toEqual({ ok: false, error: 'Choose a type.' })
    expect(await actions.createHolding({ name: 'X', side: 'asset', holdingType: 'cash' }, -1)).toEqual({ ok: false, error: 'Enter a value of zero or more.' })
    expect(await actions.createHolding({ name: 'X', side: 'asset', holdingType: 'cash' }, 1, new Date().getFullYear() + 1)).toEqual({ ok: false, error: 'Choose a valid year.' })
    expect((await rowsOf(db.holdings)).length).toBe(0)
  })

  it('gives an imported account a holding the first time it gets a value, and keeps closing in step', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const [card] = (await rowsOf(db.financialAccounts))
    expect(await actions.saveHoldingValue({ accountId: card.id }, lastYear, 1200)).toEqual({ ok: true })
    expect(await actions.saveHoldingValue({ accountId: card.id }, lastYear, 1300)).toEqual({ ok: true })
    const holdings = (await rowsOf(db.holdings))
    expect(holdings).toMatchObject([{ name: 'Test card', side: 'liability', holdingType: 'credit-card', institution: 'Chase', accountId: card.id, closed: false }])
    expect((await rowsOf(db.holdingBalances)).map(b => b.value)).toEqual([1300])

    expect(await actions.setAccountClosed(card.id, true)).toEqual({ ok: true, message: 'Closed Test card.' })
    expect((await rowsOf(db.holdings)).find(row => row.id === holdings[0].id)!).toMatchObject({ closed: true })
    expect((await rowsOf(db.financialAccounts)).find(row => row.id === card.id)!).toMatchObject({ active: false })

    // Reopening the holding reopens its account.
    expect(await actions.updateHolding(holdings[0].id, { name: 'Test card', side: 'liability', holdingType: 'credit-card', closed: false })).toEqual({ ok: true })
    expect((await rowsOf(db.financialAccounts)).find(row => row.id === card.id)!).toMatchObject({ active: true })
  })
})

describe('accounts that are behind or unused', () => {
  it('records "No new activity"', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const [card] = (await rowsOf(db.financialAccounts))
    expect(await actions.markNoNewActivity(card.id, '2026-12-15')).toEqual({ ok: true, message: 'Marked Test card as having no new activity.' })
    expect((await rowsOf(db.financialAccounts))[0]).toMatchObject({ noActivityThrough: '2026-12-15' })
    expect(await actions.markNoNewActivity(card.id, 'soon')).toEqual({ ok: false, error: 'That date isn’t valid.' })
  })

  it('says after an import which other accounts are now behind', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const later = 'Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n05/20/2026,05/21/2026,CAFE,Food & Drink,Sale,-4.00,\n'
    const result = await actions.importStatement(csvForm('may.csv', { ...newCard, accountNickname: 'Other card', accountLastFour: '9999' }, later))
    expect(result).toMatchObject({ ok: true, message: 'Imported 1 transaction. Still behind: Test card (through Feb 9). Import them, or mark “No new activity”.' })
  })
})

describe('tax returns', () => {
  const lastYear = new Date().getFullYear() - 1
  const input = { year: lastYear, wages: 100000.555, interestIncome: 12, capitalGains: -500, taxPaid: null, otherIncome: [{ label: ' Gift ', amount: 50 }, { label: '', amount: 0 }], notes: '  ' }

  it('saves one return per year, replacing the saved one', async () => {
    expect(await actions.saveTaxReturn(input)).toEqual({ ok: true, message: `Saved your ${lastYear} tax return.` })
    expect(await actions.saveTaxReturn({ ...input, wages: 1, otherIncome: [] })).toMatchObject({ ok: true })
    const docs = (await rowsOf(db.taxReturns))
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ year: lastYear, wages: 1, interestIncome: 12, capitalGains: -500, taxPaid: null, notes: null })
    expect(await rowsOf(db.taxReturnsOtherIncome)).toEqual([])
  })

  it('rounds amounts to cents and keeps named other income lines', async () => {
    await actions.saveTaxReturn(input)
    const [doc] = (await rowsOf(db.taxReturns))
    expect(doc.wages).toBe(100000.56)
    expect(await rowsOf(db.taxReturnsOtherIncome)).toMatchObject([{ parentId: doc.id, order: 1, label: 'Gift', amount: 50 }])
  })

  it('checks the input', async () => {
    expect(await actions.saveTaxReturn({ ...input, year: 1800 })).toEqual({ ok: false, error: 'Choose a valid tax year.' })
    expect(await actions.saveTaxReturn({ ...input, wages: -1 })).toEqual({ ok: false, error: 'Enter a valid amount for W-2 wages.' })
    expect(await actions.saveTaxReturn({ ...input, taxPaid: Number.NaN })).toEqual({ ok: false, error: 'Enter a valid amount for tax paid.' })
    expect(await actions.saveTaxReturn({ ...input, otherIncome: [{ label: ' ', amount: 5 }] })).toEqual({ ok: false, error: 'Name each other income line.' })
  })

  it('deletes a return', async () => {
    await actions.saveTaxReturn(input)
    const [doc] = (await rowsOf(db.taxReturns))
    expect(await actions.deleteTaxReturn(doc.id)).toEqual({ ok: true, message: `Deleted your ${lastYear} tax return.` })
    expect((await rowsOf(db.taxReturns)).length).toBe(0)
  })
  it('names Indian financial years and salary in a rupee Wallet', async () => {
    await db.getDb().update(db.admins).set({ currency: 'INR' })
    try {
      expect(await actions.saveTaxReturn(input)).toEqual({ ok: true, message: `Saved your FY ${lastYear}–${String((lastYear + 1) % 100).padStart(2, '0')} tax return.` })
      expect(await actions.saveTaxReturn({ ...input, wages: -1 })).toEqual({ ok: false, error: 'Enter a valid amount for salary.' })
      const [doc] = await rowsOf(db.taxReturns)
      expect(doc.year).toBe(lastYear)
      expect(await actions.deleteTaxReturn(doc.id)).toMatchObject({ message: expect.stringMatching(/^Deleted your FY \d{4}–\d{2} tax return\.$/) })
    } finally {
      await db.getDb().update(db.admins).set({ currency: 'USD' })
    }
  })
})

describe('bank and card accounts', () => {
  it('edits an account', async () => {
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const [card] = await rowsOf(db.financialAccounts)
    const input = { nickname: ' Sapphire ', institution: ' Chase ', accountType: 'credit-card', lastFour: '9876' }
    expect(await actions.updateFinancialAccount(card.id, input)).toEqual({ ok: true, message: 'Saved Sapphire.' })
    expect((await rowsOf(db.financialAccounts))[0]).toMatchObject({ nickname: 'Sapphire', institution: 'Chase', accountType: 'credit-card', lastFour: '9876' })
    expect(await actions.updateFinancialAccount(card.id, { ...input, lastFour: '' })).toMatchObject({ ok: true })
    expect((await rowsOf(db.financialAccounts))[0].lastFour).toBeNull()

    expect(await actions.updateFinancialAccount(card.id, { ...input, nickname: ' ' })).toEqual({ ok: false, error: 'Give the account a nickname and institution.' })
    expect(await actions.updateFinancialAccount(card.id, { ...input, accountType: 'boat' })).toEqual({ ok: false, error: 'Choose an account type.' })
    expect(await actions.updateFinancialAccount(card.id, { ...input, lastFour: '12a' })).toEqual({ ok: false, error: 'The last four should be up to four digits.' })
    expect(await actions.updateFinancialAccount(card.id + 100, input)).toEqual({ ok: false, error: 'Not Found' })
  })

  it('saves and clears a card’s yearly benefits estimate', async () => {
    const { loadCardBenefits } = await import('@/lib/wallet-data')
    await actions.importStatement(csvForm('chase-card.csv', newCard))
    const [card] = await rowsOf(db.financialAccounts)
    expect(await actions.saveCardBenefits(card.id, 350.555)).toEqual({ ok: true, message: 'Benefits estimate saved.' })
    expect(await loadCardBenefits(db.getDb())).toEqual({ [card.id]: 350.56 })
    expect(await actions.saveCardBenefits(card.id, -5)).toEqual({ ok: false, error: 'Enter an amount of zero or more.' })
    expect(await actions.saveCardBenefits(card.id + 100, 10)).toEqual({ ok: false, error: 'Not Found' })
    expect(await actions.saveCardBenefits(card.id, null)).toEqual({ ok: true, message: 'Benefits estimate cleared.' })
    expect(await loadCardBenefits(db.getDb())).toEqual({})

    await actions.updateFinancialAccount(card.id, { nickname: 'Checking', institution: 'Chase', accountType: 'checking', lastFour: '' })
    expect(await actions.saveCardBenefits(card.id, 10)).toEqual({ ok: false, error: 'Only a credit card can have card benefits.' })
  })
})

describe('your details', () => {
  it('changes your name and email', async () => {
    expect(await actions.updateProfile({ name: ' Jane Q ', email: ' Tester@Example.com ' })).toEqual({ ok: true, message: 'Saved your details.' })
    expect(await rowsOf(db.admins)).toMatchObject([{ name: 'Jane Q', email: 'tester@example.com' }])
    expect(await actions.updateProfile({ name: '', email: 'tester@example.com' })).toEqual({ ok: false, error: 'Please enter your name.' })
    expect(await actions.updateProfile({ name: 'Jane', email: 'nope' })).toEqual({ ok: false, error: 'Enter a valid email address.' })
    await actions.updateProfile({ name: 'Jane Tester', email: 'tester@example.com' })
  })

  it('changes your password, keeping this browser signed in and signing out the others', async () => {
    const other = request.cookies.get(auth.SESSION_COOKIE)!
    expect(await actions.changePassword('wrong', 'a brand new password')).toEqual({ ok: false, error: 'Your current password is incorrect.' })
    expect(await actions.changePassword('correct horse battery', 'short')).toEqual({ ok: false, error: 'Use at least 8 characters for your password.' })
    expect(await actions.changePassword('correct horse battery', 'a brand new password')).toEqual({ ok: true, message: 'Changed your password.' })
    // This browser got a new session; the old one no longer works.
    expect(request.cookies.get(auth.SESSION_COOKIE)).not.toBe(other)
    expect(await actions.createCategory('Still signed in')).toEqual({ ok: true })
    expect(await auth.accountForToken(db.getDb(), other)).toBeNull()
    await expect(auth.signIn(db.getDb(), 'tester@example.com', 'correct horse battery')).rejects.toThrow('incorrect')
    // Put it back for the other tests.
    await actions.changePassword('a brand new password', 'correct horse battery')
  })
})

describe('merchant groups', () => {
  const groupRows = async () => (await db.getDb().select().from(db.merchantGroups)).map(row => [row.merchant, row.name]).sort()

  it('saves a group, renames it, takes a name out and ungroups it', async () => {
    expect(await actions.saveMerchantGroup({ name: ' Costco ', members: ['costco whse', 'costco gas'], previous: [] })).toMatchObject({ ok: true })
    expect(await groupRows()).toEqual([['costco gas', 'Costco'], ['costco whse', 'Costco']])
    expect(await actions.saveMerchantGroup({ name: 'Costco Wholesale', members: ['costco whse'], previous: ['costco whse', 'costco gas'] })).toMatchObject({ ok: true })
    expect(await groupRows()).toEqual([['costco whse', 'Costco Wholesale']])
    expect(await actions.saveMerchantGroup({ name: 'Costco Wholesale', members: [], previous: ['costco whse'] })).toMatchObject({ ok: true, message: 'Ungrouped.' })
    expect(await groupRows()).toEqual([])
  })

  it('keeps a name taken out of a built-in group on its own, until you put it back', async () => {
    await actions.saveMerchantGroup({ name: 'DoorDash', members: ['doordash thai'], previous: ['doordash thai', 'doordash dashpas'] })
    expect(await groupRows()).toEqual([['doordash dashpas', ''], ['doordash thai', 'DoorDash']])
    await actions.restoreMerchantGroup('doordash dashpas')
    expect(await groupRows()).toEqual([['doordash thai', 'DoorDash']])
  })

  it('refuses a group with no name, or with a group in it', async () => {
    expect(await actions.saveMerchantGroup({ name: ' ', members: ['costco gas'], previous: [] })).toMatchObject({ ok: false, error: 'Give the group a name.' })
    expect(await actions.saveMerchantGroup({ name: 'X', members: ['group:costco'], previous: [] })).toMatchObject({ ok: false })
    expect(await groupRows()).toEqual([])
  })

  it('remembers suggestions you kept separate, and forgets them when asked', async () => {
    await actions.keepMerchantsSeparate('uber eat|uber trip')
    const { loadMerchantGroups } = await import('@/lib/wallet-data')
    expect((await loadMerchantGroups(db.getDb())).keptSeparate).toEqual(['uber eat|uber trip'])
    await actions.keepMerchantsSeparate('uber eat|uber trip', false)
    expect((await loadMerchantGroups(db.getDb())).keptSeparate).toEqual([])
  })
})
