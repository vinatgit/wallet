import { createPayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrations } from '@/migrations'
import { schemaChangesNeeded, sqlite, startPayload, tableNames, type TestPayload } from '../helpers/payload'

// A first launch of the desktop app (or a fresh clone) starts from an empty database and runs
// every migration in order. These tests do the same on a throwaway database.

let app: TestPayload

beforeAll(async () => {
  app = await startPayload({ migrate: false })
})

afterAll(async () => {
  await app?.close()
})

describe('migrations on a fresh, empty database', () => {
  it('are listed in order, each with up and down', () => {
    const names = migrations.map(m => m.name)
    expect(names).toEqual([...names].sort())
    expect(new Set(names).size).toBe(names.length)
    for (const migration of migrations) {
      expect(typeof migration.up).toBe('function')
      expect(typeof migration.down).toBe('function')
    }
  })

  it('all run, in one batch', async () => {
    const { payload } = app
    expect(await tableNames(payload)).toEqual([])
    await sqlite(payload).migrate({ migrations })
    const ran = await payload.find({ collection: 'payload-migrations', pagination: false, sort: 'name', overrideAccess: true })
    expect(ran.docs.map(doc => [doc.name, doc.batch])).toEqual(migrations.map(m => [m.name, 1]))
  })

  it('create a table for every collection', async () => {
    const tables = await tableNames(app.payload)
    for (const table of [
      'admins', 'admins_sessions', 'media', 'financial_accounts', 'expense_categories', 'statements', 'transactions',
      'holdings', 'holding_balances', 'tax_returns', 'tax_returns_other_income',
      'payload_locked_documents', 'payload_locked_documents_rels', 'payload_preferences', 'payload_preferences_rels', 'payload_migrations',
    ]) expect(tables).toContain(table)
  })

  it('leave the database matching the collections in payload.config.ts (no missing migration)', async () => {
    // Drizzle compares the live database with the schema Payload builds from the config. Any
    // statement it would run means a collection changed without a migration to go with it:
    // run `pnpm payload migrate:create` and commit the new migration.
    expect(await schemaChangesNeeded(app.payload)).toEqual([])
  })

  it('running them again changes nothing', async () => {
    const { payload } = app
    await sqlite(payload).migrate({ migrations })
    const ran = await payload.find({ collection: 'payload-migrations', pagination: false, overrideAccess: true })
    expect(ran.totalDocs).toBe(migrations.length)
  })

  it('leave a database every collection can be written to and read from', async () => {
    const { payload } = app
    const account = await payload.create({ collection: 'financial-accounts', data: { nickname: 'Test checking', institution: 'Test Bank', accountType: 'checking', currency: 'USD' }, overrideAccess: true })
    const category = await payload.create({ collection: 'expense-categories', data: { name: 'Groceries', color: '#314b5c' }, overrideAccess: true })
    const csv = Buffer.from('Date,Description,Amount\n01/02/2026,GROCER,12.50\n')
    const file = await payload.create({ collection: 'media', data: { alt: 'January' }, file: { data: csv, mimetype: 'text/csv', name: 'january.csv', size: csv.length }, overrideAccess: true })
    const statement = await payload.create({
      collection: 'statements',
      data: { displayName: 'January', file: file.id, account: account.id, periodStart: '2026-01-01T12:00:00.000Z', periodEnd: '2026-01-31T12:00:00.000Z', status: 'imported' },
      overrideAccess: true,
    })
    const transaction = await payload.create({
      collection: 'transactions',
      data: {
        date: '2026-01-02T12:00:00.000Z', description: 'GROCER', amount: 12.5, direction: 'debit', kind: 'expense',
        account: account.id, category: category.id, statement: statement.id, bankCategory: 'Groceries', externalId: `${account.id}|x`,
      },
      overrideAccess: true,
    })
    const holding = await payload.create({ collection: 'holdings', data: { name: 'House', side: 'asset', holdingType: 'property' }, overrideAccess: true })
    await payload.create({ collection: 'holding-balances', data: { holding: holding.id, year: 2025, value: 100000, asOf: '2025-12-31T12:00:00.000Z' }, overrideAccess: true })
    await payload.create({ collection: 'tax-returns', data: { year: 2025, wages: 1000, otherIncome: [{ label: 'Gift', amount: 10 }] }, overrideAccess: true })
    await payload.create({ collection: 'admins', data: { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' }, overrideAccess: true })

    const found = await payload.findByID({ collection: 'transactions', id: transaction.id, depth: 1, overrideAccess: true })
    expect(found).toMatchObject({ description: 'GROCER', amount: 12.5, bankCategory: 'Groceries', category: { name: 'Groceries' }, account: { nickname: 'Test checking' } })
    const taxes = await payload.find({ collection: 'tax-returns', overrideAccess: true })
    expect(taxes.docs[0].otherIncome).toMatchObject([{ label: 'Gift', amount: 10 }])
  })

  it('can all be rolled back, newest first, to an empty database', async () => {
    const { payload } = app
    // Each migration's down(), newest first, as `payload migrate:reset` runs them.
    const req = await createPayloadRequest({ payload })
    for (const migration of [...migrations].reverse()) await migration.down({ db: sqlite(payload).drizzle, payload, req } as never)
    // The first migration's down() drops the migrations table too.
    expect(await tableNames(payload)).toEqual([])
  })

  it('run again cleanly after a rollback', async () => {
    const { payload } = app
    await sqlite(payload).migrate({ migrations })
    expect(await schemaChangesNeeded(payload)).toEqual([])
  })

  it('the missing-migration check above really notices a schema difference', async () => {
    const { payload } = app
    await sqlite(payload).execute({ drizzle: sqlite(payload).drizzle, raw: 'ALTER TABLE `transactions` DROP COLUMN `bank_category`' })
    expect((await schemaChangesNeeded(payload)).join('\n')).toMatch(/bank_category/)
  })
})
