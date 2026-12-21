import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startDatabase, type TestDatabase } from '../helpers/database'

// loadWalletData reads the tables the migrations create, through Drizzle, on a fresh database.

let app: TestDatabase
let db: typeof import('@/db')
let loadWalletData: typeof import('@/lib/wallet-data').loadWalletData

beforeAll(async () => {
  app = await startDatabase()
  db = await import('@/db')
  ;({ loadWalletData } = await import('@/lib/wallet-data'))
})

afterAll(async () => {
  await app?.close()
})

describe('loadWalletData', () => {
  it("shapes the database's rows into the dashboard's plain data", async () => {
    const d = db.getDb()
    await d.insert(db.financialAccounts).values([
      { id: 1, nickname: 'Checking', institution: 'Bank', accountType: 'checking', lastFour: '1234', active: true },
      { id: 2, nickname: 'Old card', institution: 'Bank', accountType: 'credit-card', active: false, noActivityThrough: '2025-06-30', keepOpenUntil: '2026-06-30' },
    ])
    await d.insert(db.expenseCategories).values({ id: 3, name: 'Food', color: '#000' })
    await d.insert(db.media).values({ id: 5, alt: 'jan.csv', filename: 'jan-original.csv' })
    await d.insert(db.statements).values({
      id: 20, displayName: 'Jan', accountId: 1, fileId: 5, periodStart: '2026-01-01T12:00:00.000Z', periodEnd: '2026-01-31T12:00:00.000Z',
      status: 'imported', importedCount: 2, createdAt: '2026-02-01T00:00:00.000Z',
    })
    await d.insert(db.transactions).values([
      {
        id: 10, date: '2026-01-02T12:00:00.000Z', description: 'CAFE', amount: 4.5, direction: 'debit', kind: 'expense', categoryId: 3,
        accountId: 1, statementId: 20, handSet: true, bankCategory: 'Dining',
      },
      { id: 11, date: '2026-01-03T12:00:00.000Z', description: 'PAY', amount: 9, direction: 'credit', kind: 'income', accountId: 1 },
    ])
    await d.insert(db.holdings).values({ id: 30, name: 'House', side: 'asset', holdingType: 'property' })
    await d.insert(db.holdingBalances).values({ holdingId: 30, year: 2025, value: 100, asOf: '2025-12-31T12:00:00.000Z' })
    await d.insert(db.taxReturns).values({ id: 40, year: 2025, wages: 10 })
    await d.insert(db.settings).values([{ key: 'cardBenefits:2', value: '300' }, { key: 'cardBenefits:9', value: 'oops' }, { key: 'recurringReviewed:spotify', value: '1199' }, { key: 'recurringReviewed:verizon', value: '0' }, { key: 'recurringReviewed:bad', value: 'x' }])
    await d.insert(db.taxReturnsOtherIncome).values([
      { id: 'b', parentId: 40, order: 2, label: 'Prize', amount: -1 },
      { id: 'a', parentId: 40, order: 1, label: 'Gift', amount: 5 },
    ])

    const data = await loadWalletData(d)

    expect(data.accounts).toEqual([
      { id: 1, nickname: 'Checking', institution: 'Bank', accountType: 'checking', lastFour: '1234', transactionCount: 2, closed: false,
        statementThrough: '2026-01-31', noActivityThrough: '', keepOpenUntil: '' },
      { id: 2, nickname: 'Old card', institution: 'Bank', accountType: 'credit-card', lastFour: '', transactionCount: 0, closed: true,
        statementThrough: '', noActivityThrough: '2025-06-30', keepOpenUntil: '2026-06-30' },
    ])
    expect(data.categories).toEqual([{ id: 3, name: 'Food', color: '#000' }])
    // Newest first.
    expect(data.transactions[1]).toEqual({
      id: 10, date: '2026-01-02', description: 'CAFE', merchant: '', amount: 4.5, direction: 'debit', kind: 'expense',
      categoryId: 3, accountId: 1, statementId: 20, notes: '', manual: true, bankCategory: 'Dining', reimbursed: 0,
    })
    expect(data.transactions[0]).toMatchObject({ id: 11, categoryId: null, statementId: null, manual: false, bankCategory: '' })
    expect(data.statements).toEqual([
      { id: 20, displayName: 'Jan', accountId: 1, periodStart: '2026-01-01', periodEnd: '2026-01-31', status: 'imported', importedCount: 2, skippedCount: 0, createdAt: '2026-02-01T00:00:00.000Z' },
    ])
    expect(data.holdings).toEqual([
      { id: 30, name: 'House', side: 'asset', holdingType: 'property', institution: '', accountId: null, closed: false, balances: [{ year: 2025, value: 100, asOf: '2025-12-31' }] },
    ])
    expect(data.taxReturns).toEqual([
      { id: 40, year: 2025, wages: 10, interestIncome: 0, capitalGains: 0, taxPaid: 0, otherIncome: [{ label: 'Gift', amount: 5 }, { label: 'Prize', amount: -1 }], notes: '' },
    ])
    expect(data.cardBenefits).toEqual({ 2: 300 })
    expect(data.reviewedCharges).toEqual({ spotify: 1199, verizon: 0 })
  })
})

describe('loadSettings', () => {
  it('starts the Venmo-style limit at a round amount in your home currency, until you set one', async () => {
    const { loadSettings } = await import('@/lib/wallet-data')
    const d = db.getDb()
    expect(await loadSettings(d)).toEqual({ platformLimit: 100 })
    await d.insert(db.admins).values({ email: 'jane@example.com', currency: 'INR' })
    expect(await loadSettings(d)).toEqual({ platformLimit: 10_000 })
    await d.insert(db.settings).values({ key: 'platformLimit', value: '2500' })
    expect(await loadSettings(d)).toEqual({ platformLimit: 2500 })
    await d.delete(db.settings)
    await d.delete(db.admins)
  })
})

describe('the Drizzle schema', () => {
  it('matches the tables the migrations create, column for column', async () => {
    const tables = (Object.values(db) as unknown[]).filter((value): value is SQLiteTable => typeof value === 'object' && value !== null && Symbol.for('drizzle:IsDrizzleTable') in value)
    expect(tables.length).toBe(12)
    const client = (db.getDb() as unknown as { $client: { execute: (sql: string) => Promise<{ rows: Array<Record<string, unknown>> }> } }).$client
    for (const table of tables) {
      const config = getTableConfig(table)
      const { rows } = await client.execute(`PRAGMA table_info(\`${config.name}\`)`)
      const onDisk = new Map(rows.map(row => [String(row.name), Boolean(row.notnull)]))
      for (const column of config.columns) {
        expect(onDisk.has(column.name), `${config.name}.${column.name} exists`).toBe(true)
        expect(onDisk.get(column.name), `${config.name}.${column.name} NOT NULL`).toBe(column.notNull)
      }
    }
  })
})
