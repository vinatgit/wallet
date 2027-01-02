import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@libsql/client'
import { afterAll, describe, expect, it } from 'vitest'
import { fixturesDir } from '../helpers/fixtures'
import { startDatabase, type TestDatabase } from '../helpers/database'

// How the database is created on a first launch, and how a database from the Payload versions of
// Wallet (up to 1.0.x) is upgraded, each on a throwaway database.

const opened: TestDatabase[] = []
afterAll(async () => {
  for (const database of opened) await database.close()
})

async function open(options?: Parameters<typeof startDatabase>[0]) {
  const database = await startDatabase(options)
  opened.push(database)
  const { getDb, migrateDatabase } = await import('@/db')
  const client = getDb().$client
  const rows = async (sql: string) => (await client.execute(sql)).rows.map(row => ({ ...row }))
  return { ...database, client, rows, migrate: () => migrateDatabase(() => {}) }
}

type Opened = Awaited<ReturnType<typeof open>>

const tableNames = async (db: Opened) =>
  (await db.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map(row => String(row.name))

/** Each table's columns and indexes, to compare two databases' shapes. */
async function shape(db: Opened) {
  const result: Record<string, unknown> = {}
  for (const table of await tableNames(db)) {
    const columns = (await db.rows(`PRAGMA table_info(\`${table}\`)`)).map(c => [c.name, c.type, c.notnull, c.dflt_value, c.pk]).sort()
    const indexes = (await db.rows(`SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = '${table}' AND sql IS NOT NULL ORDER BY name`)).map(i => i.sql)
    const keys = (await db.rows(`PRAGMA foreign_key_list(\`${table}\`)`)).map(k => [k.from, k.table, k.to, k.on_delete]).sort()
    result[table] = { columns, indexes, keys }
  }
  return result
}

const payloadEraSchema = fs.readFileSync(path.join(fixturesDir, 'payload-era-schema.sql'), 'utf8')

const ALL_MIGRATIONS = ['0001_baseline', '0002_reimbursed', '0003_home_currency', '0004_category_rules', '0005_category_rule_edits', '0006_account_rules', '0007_account_freshness', '0008_merchant_groups', '0009_counted_in', '0010_plaid']

const WALLET_TABLES = ['admins', 'category_rules', 'expense_categories', 'financial_accounts', 'holding_balances', 'holdings', 'media', 'merchant_groups', 'plaid_accounts', 'plaid_banks', 'plaid_held', 'settings', 'statements', 'tax_returns', 'tax_returns_other_income', 'transactions', 'wallet_migrations']

describe('a new, empty database', () => {
  it('gets every table, once', async () => {
    const db = await open({ migrate: false })
    expect(await db.migrate()).toEqual(ALL_MIGRATIONS)
    expect(await tableNames(db)).toEqual(WALLET_TABLES)
    expect(await db.migrate()).toEqual([])
    // Nothing to back up on a first launch.
    expect(fs.existsSync(path.join(db.dir, 'backups'))).toBe(false)
  })

  it('is created along with its folder', async () => {
    const db = await open({ migrate: false })
    const nested = path.join(db.dir, 'a', 'b', 'wallet.db')
    process.env.DATABASE_URI = `file:${nested}`
    const { migrateDatabase } = await import('@/db')
    await migrateDatabase(() => {})
    expect(fs.existsSync(nested)).toBe(true)
  })
})

/** A Payload-era database with a little of everything in it, including Payload's own history rows. */
async function payloadEraDatabase() {
  const db = await open({ migrate: false, sql: payloadEraSchema })
  await db.client.executeMultiple(`
    INSERT INTO admins (id, email, name, hash, salt, login_attempts, reset_password_token) VALUES (1, 'jane@example.com', 'Jane', 'pbkdf2-sha256-v1:abc', 'salt', 0, 'old-token');
    INSERT INTO admins_sessions (_order, _parent_id, id, expires_at) VALUES (1, 1, 'session', '2030-01-01T00:00:00.000Z');
    INSERT INTO financial_accounts (id, nickname, institution, account_type) VALUES (1, 'Checking', 'Bank', 'checking');
    INSERT INTO expense_categories (id, name) VALUES (1, 'Food');
    INSERT INTO media (id, alt, filename) VALUES (1, 'jan.csv', 'jan-original.csv');
    INSERT INTO statements (id, display_name, account_id, file_id, period_start, period_end) VALUES (1, 'jan.csv', 1, 1, '2026-01-01', '2026-01-31');
    INSERT INTO _statements_v (parent_id, version_display_name, version_account_id, version_file_id, version_period_start, version_period_end, version_status) VALUES (1, 'jan.csv', 1, 1, '2026-01-01', '2026-01-31', 'imported');
    INSERT INTO transactions (id, account_id, statement_id, date, description, amount, direction, kind, category_id, bank_category) VALUES (1, 1, 1, '2026-01-02T12:00:00.000Z', 'CAFE', 4.5, 'debit', 'expense', 1, 'Dining');
    INSERT INTO holdings (id, name, side, holding_type) VALUES (1, 'House', 'asset', 'property');
    INSERT INTO holding_balances (id, holding_id, year, as_of, value) VALUES (1, 1, 2025, '2025-12-31', 100);
    INSERT INTO tax_returns (id, year, wages) VALUES (1, 2025, 10);
    INSERT INTO tax_returns_other_income (_order, _parent_id, id, label, amount) VALUES (1, 1, 'a', 'Gift', 5);
    INSERT INTO payload_preferences (key, value) VALUES ('nav', '{}');
  `)
  return db
}

describe('a database from the Payload versions of Wallet', () => {
  it('keeps every row of your data', async () => {
    const db = await payloadEraDatabase()
    const before = Object.fromEntries(await Promise.all(WALLET_TABLES.filter(t => t !== 'admins' && t !== 'wallet_migrations' && t !== 'settings' && t !== 'category_rules' && t !== 'merchant_groups' && !t.startsWith('plaid_')).map(async t => [t, await db.rows(`SELECT * FROM \`${t}\` ORDER BY 1`)])))
    expect(await db.migrate()).toEqual(ALL_MIGRATIONS)
    for (const [table, rows] of Object.entries(before)) {
      const after = await db.rows(`SELECT * FROM \`${table}\` ORDER BY 1`)
      // Columns added since the Payload versions start out empty.
      const added = table === 'transactions' ? ['reimbursed', 'hand_set', 'counted_in', 'source', 'plaid_id'] : table === 'financial_accounts' ? ['no_activity_through', 'keep_open_until'] : []
      for (const row of after) for (const column of added) expect(row[column], `${table}.${column}`).toBeNull()
      expect(after.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !added.includes(key)))), table).toEqual(rows)
    }
  })

  it("drops Payload's own tables, and its password-reset columns, keeping the sign-in", async () => {
    const db = await payloadEraDatabase()
    await db.migrate()
    expect(await tableNames(db)).toEqual(WALLET_TABLES)
    expect(await db.rows('SELECT id, email, name, hash, salt, currency FROM admins')).toEqual([{ id: 1, email: 'jane@example.com', name: 'Jane', hash: 'pbkdf2-sha256-v1:abc', salt: 'salt', currency: 'USD' }])
    expect((await db.rows('PRAGMA table_info(admins)')).map(c => c.name)).not.toContain('reset_password_token')
    expect(await db.rows('PRAGMA foreign_key_check')).toEqual([])
  })

  it('ends up the same shape as a new database', async () => {
    const upgraded = await payloadEraDatabase()
    await upgraded.migrate()
    const fresh = await open()
    expect(await shape(upgraded)).toEqual(await shape(fresh))
  })

  it('saves a copy of the database first', async () => {
    const db = await payloadEraDatabase()
    await db.migrate()
    const backups = fs.readdirSync(path.join(db.dir, 'backups'))
    expect(backups).toHaveLength(1)
    expect(backups[0]).toMatch(/^wallet-.*-before-0001_baseline\.db$/)
    const copy = createClient({ url: `file:${path.join(db.dir, 'backups', backups[0])}` })
    const tables = (await copy.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map(row => String(row.name))
    expect(tables).toContain('payload_migrations')
    expect((await copy.execute('SELECT count(*) AS n FROM transactions')).rows[0].n).toBe(1)
    copy.close()
  })

  it('refuses a database from before the last Payload migration, and changes nothing', async () => {
    const db = await payloadEraDatabase()
    await db.client.execute("DELETE FROM payload_migrations WHERE name = '20261028_061322_tax_returns'")
    await expect(db.migrate()).rejects.toThrow('Open it once with Wallet 1.0.1')
    expect(await tableNames(db)).toContain('payload_preferences')
    expect(await db.rows('SELECT * FROM wallet_migrations')).toEqual([])
  })
})

describe('the schema the app uses', () => {
  it('has every column it reads and writes in the database the migrations build', async () => {
    const db = await open()
    const schema = await import('@/db/schema')
    const { getTableConfig, SQLiteTable } = await import('drizzle-orm/sqlite-core')
    for (const table of Object.values(schema).filter(value => value instanceof SQLiteTable)) {
      const config = getTableConfig(table)
      // The database can have more (media keeps Payload's unused image columns), never fewer.
      const columns = (await db.rows(`PRAGMA table_info(\`${config.name}\`)`)).map(c => String(c.name))
      expect(columns, config.name).toEqual(expect.arrayContaining(config.columns.map(c => c.name)))
    }
  })
})

describe('marking the categories you chose yourself', () => {
  it('carries over the old guess once: rows saved again after their import, that have a category', async () => {
    const db = await open()
    const { migrations } = await import('@/db/migrate')
    // Back to how the database was before this migration.
    await db.client.executeMultiple("DROP TABLE settings; ALTER TABLE transactions DROP COLUMN hand_set; DELETE FROM wallet_migrations WHERE name = '0004_category_rules';")
    const row = (id: number, updatedAt: string, category: string, kind = 'expense') =>
      `INSERT INTO transactions (id, account_id, date, description, amount, direction, kind, category_id, created_at, updated_at) VALUES (${id}, 1, '2026-01-02T12:00:00.000Z', 'CAFE', 4.5, 'debit', '${kind}', ${category}, '2026-01-02T00:00:00.000Z', '${updatedAt}');`
    await db.client.executeMultiple(`
      INSERT INTO financial_accounts (id, nickname, institution, account_type, created_at, updated_at) VALUES (1, 'Checking', 'Bank', 'checking', '', '');
      INSERT INTO expense_categories (id, name, created_at, updated_at) VALUES (1, 'Food', '', '');
      ${row(1, '2026-01-02T00:00:02.000Z', '1')}
      ${row(2, '2026-01-09T00:00:00.000Z', '1')}
      ${row(3, '2026-01-09T00:00:00.000Z', 'NULL')}
      ${row(4, '2026-01-09T00:00:00.000Z', 'NULL', 'transfer')}
    `)
    expect(await db.migrate()).toEqual(['0004_category_rules'])
    expect(migrations.map(migration => migration.name)).toEqual(ALL_MIGRATIONS)
    expect(await db.rows('SELECT id, hand_set FROM transactions ORDER BY id')).toEqual([
      { id: 1, hand_set: null },
      { id: 2, hand_set: 1 },
      { id: 3, hand_set: null },
      { id: 4, hand_set: 1 },
    ])
  })
})

describe('the migration runner', () => {
  it('rolls back a migration that fails, and leaves it to run again', async () => {
    const db = await open()
    const { migrate } = await import('@/db/migrate')
    const failing = { name: '0002_test', up: async (tx: import('@libsql/client').Transaction) => { await tx.execute('CREATE TABLE half_done (id integer)'); throw new Error('boom') } }
    await expect(migrate(db.client, { list: [failing], log: () => {} })).rejects.toThrow('boom')
    expect(await tableNames(db)).not.toContain('half_done')
    expect((await db.rows('SELECT name FROM wallet_migrations')).map(row => row.name)).toEqual(ALL_MIGRATIONS)
    // Foreign keys are back on afterwards.
    expect(await db.rows('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }])
  })
})
