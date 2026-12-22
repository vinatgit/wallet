import fs from 'node:fs'
import path from 'node:path'
import { createClient, type Client } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { backUp, databaseFile, migrate } from './migrate'
import * as schema from './schema'

export * from './schema'

export type Database = LibSQLDatabase<typeof schema> & { $client: Client }

// One connection per database file, kept across Next.js hot reloads.
const cache = globalThis as unknown as { walletDatabases?: Map<string, Database> }

const databaseURL = () => process.env.DATABASE_URI || 'file:./data/wallet.db'

/** The app's SQLite database (DATABASE_URI, or ./data/wallet.db). */
export function getDb(): Database {
  const url = databaseURL()
  cache.walletDatabases ??= new Map()
  let db = cache.walletDatabases.get(url)
  if (!db) {
    const file = databaseFile(url)
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true })
    const client = createClient({ url })
    db = drizzle(client, { schema })
    cache.walletDatabases.set(url, db)
  }
  return db
}

/** Creates the database on first launch, or brings it up to date. Run once when the server starts. */
export async function migrateDatabase(log?: (message: string) => void) {
  return migrate(getDb().$client, { url: databaseURL(), log })
}

/** Saves a copy of the database in its backups/ folder, before a change you may want to go back on. */
export async function backUpDatabase(label: string) {
  const file = databaseFile(databaseURL())
  if (file) await backUp(getDb().$client, file, label)
}
