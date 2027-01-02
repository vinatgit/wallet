import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Client, Transaction } from '@libsql/client'
import { baseline } from './migrations/0001_baseline'
import { reimbursed } from './migrations/0002_reimbursed'
import { homeCurrency } from './migrations/0003_home_currency'
import { categoryRules } from './migrations/0004_category_rules'
import { categoryRuleEdits } from './migrations/0005_category_rule_edits'
import { accountRules } from './migrations/0006_account_rules'
import { accountFreshness } from './migrations/0007_account_freshness'
import { merchantGroups } from './migrations/0008_merchant_groups'
import { countedIn } from './migrations/0009_counted_in'
import { plaid } from './migrations/0010_plaid'

// Brings the database up to date when the server starts (see src/instrumentation.ts).
//
// Each migration runs once, in order, inside a transaction, and is recorded in wallet_migrations.
// Before changing a database that already has data, a copy is saved next to it in backups/.
// To change the schema: edit src/db/schema.ts, add a migration below that makes the same change,
// and the schema test in tests/integration/migrations.test.ts checks that the two agree.

export type Migration = { name: string; up: (tx: Transaction) => Promise<void> }

export const migrations: Migration[] = [baseline, reimbursed, homeCurrency, categoryRules, categoryRuleEdits, accountRules, accountFreshness, merchantGroups, countedIn, plaid]

/** The database file behind a file: URL, or null for other URLs (e.g. :memory:). */
export function databaseFile(url: string): string | null {
  if (!url.startsWith('file:')) return null
  try {
    return url.startsWith('file://') ? fileURLToPath(url) : path.resolve(url.slice('file:'.length))
  } catch {
    return null
  }
}

/** Saves a copy of the database in backups/ next to it, and returns the copy's path. */
export async function backUp(client: Client, file: string, label: string): Promise<string> {
  const backups = path.join(path.dirname(file), 'backups')
  fs.mkdirSync(backups, { recursive: true })
  const copy = path.join(backups, `${path.basename(file, path.extname(file))}-${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.db`)
  await client.execute({ sql: 'VACUUM INTO ?', args: [copy] })
  return copy
}

/** Runs any migrations that haven't run yet; returns their names. */
export async function migrate(client: Client, { url, list = migrations, log = console.log }: { url?: string; list?: Migration[]; log?: (message: string) => void } = {}): Promise<string[]> {
  await client.execute('CREATE TABLE IF NOT EXISTS `wallet_migrations` (`name` text PRIMARY KEY NOT NULL, `ran_at` text NOT NULL)')
  const done = new Set((await client.execute('SELECT name FROM wallet_migrations')).rows.map(row => String(row.name)))
  const pending = list.filter(migration => !done.has(migration.name))
  if (!pending.length) return []

  const file = url ? databaseFile(url) : null
  const tables = Number((await client.execute("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT IN ('wallet_migrations') AND name NOT LIKE 'sqlite_%'")).rows[0].n)
  if (file && tables > 0) {
    const copy = await backUp(client, file, `before-${pending[0].name}`)
    log(`Saved a copy of the database before updating it: ${copy}`)
  }

  try {
    for (const migration of pending) {
      // Tables are dropped and rebuilt, so foreign keys are checked once at the end instead of per
      // step. (A transaction takes over the client's connection, so this is set each time.)
      await client.execute('PRAGMA foreign_keys = OFF')
      const tx = await client.transaction('write')
      try {
        await migration.up(tx)
        const broken = await tx.execute('PRAGMA foreign_key_check')
        if (broken.rows.length) throw new Error(`Migration ${migration.name} left ${broken.rows.length} broken references.`)
        await tx.execute({ sql: 'INSERT INTO wallet_migrations (name, ran_at) VALUES (?, ?)', args: [migration.name, new Date().toISOString()] })
        await tx.commit()
        log(`Migrated: ${migration.name}`)
      } catch (error) {
        await tx.rollback()
        throw error
      } finally {
        tx.close()
      }
    }
  } finally {
    await client.execute('PRAGMA foreign_keys = ON')
  }
  return pending.map(migration => migration.name)
}
