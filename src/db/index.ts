import { createClient } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import * as schema from './schema'

export * from './schema'

export type Database = LibSQLDatabase<typeof schema>

// One connection per database file, kept across Next.js hot reloads.
const cache = globalThis as unknown as { walletDatabases?: Map<string, Database> }

/** The app's SQLite database (DATABASE_URI, or ./data/wallet.db). */
export function getDb(): Database {
  const url = process.env.DATABASE_URI || 'file:./data/wallet.db'
  cache.walletDatabases ??= new Map()
  let db = cache.walletDatabases.get(url)
  if (!db) {
    const client = createClient({ url })
    // Wait briefly instead of failing if another connection is writing at the same moment.
    void client.execute('PRAGMA busy_timeout = 5000')
    db = drizzle(client, { schema })
    cache.walletDatabases.set(url, db)
  }
  return db
}
