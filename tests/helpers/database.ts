import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export type TestDatabase = { dir: string; databaseFile: string; close: () => Promise<void> }

/**
 * Points the app at a new SQLite database in a temporary folder, so tests never touch your own
 * data, and (with `migrate`, the default) creates its tables exactly as a first launch does.
 * `sql` first loads a database made some other way, such as a Payload-era one.
 *
 * Call it once per test file: the app keeps one connection per database, and Vitest runs each
 * test file in its own process.
 */
export async function startDatabase({ migrate = true, sql }: { migrate?: boolean; sql?: string } = {}): Promise<TestDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-test-'))
  const databaseFile = path.join(dir, 'wallet.db')
  process.env.DATABASE_URI = pathToFileURL(databaseFile).href
  process.env.WALLET_SECRET = 'test-secret-not-for-real-use'
  process.env.WALLET_UPLOADS_DIR = path.join(dir, 'uploads')
  const { getDb, migrateDatabase } = await import('@/db')
  if (sql) await getDb().$client.executeMultiple(sql)
  if (migrate) await migrateDatabase(() => {})
  return {
    dir,
    databaseFile,
    close: async () => {
      getDb().$client.close()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}
