import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Payload } from 'payload'

/** The parts of Payload's SQLite adapter these tests use (payload.db is typed as the generic adapter). */
export type SqliteDatabase = {
  drizzle: unknown
  schema: unknown
  migrate: (args: { migrations: unknown[] }) => Promise<void>
  execute: (args: { drizzle: unknown; raw: string }) => Promise<{ rows: Array<Record<string, unknown>> }>
  requireDrizzleKit: () => { pushSchema: (schema: unknown, drizzle: unknown) => Promise<{ statementsToExecute: string[] }> }
}

export const sqlite = (payload: Payload) => payload.db as unknown as SqliteDatabase

/** SQL statements Drizzle would run to make the database match the collections in payload.config.ts. */
export async function schemaChangesNeeded(payload: Payload): Promise<string[]> {
  const db = sqlite(payload)
  const { statementsToExecute } = await db.requireDrizzleKit().pushSchema(db.schema, db.drizzle)
  return statementsToExecute
}

export type TestPayload = { payload: Payload; dir: string; databaseFile: string; close: () => Promise<void> }

/**
 * Starts Payload with the app's real config on a new, empty SQLite database in a temporary folder,
 * so tests never touch your own data. With `migrate` (the default) the database is built by the
 * app's migrations, exactly as on a first launch; without it, the database is left empty.
 *
 * Call it once per test file: Payload keeps one instance per process, and Vitest runs each test
 * file in its own process.
 */
export async function startPayload({ migrate = true } = {}): Promise<TestPayload> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-test-'))
  const databaseFile = path.join(dir, 'wallet.db')
  process.env.DATABASE_URI = `file:${databaseFile}`
  process.env.PAYLOAD_SECRET = 'test-secret-not-for-real-use'
  process.env.WALLET_UPLOADS_DIR = path.join(dir, 'uploads')
  // Build the schema only from migrations; never let Payload push its own idea of the schema.
  process.env.PAYLOAD_MIGRATING = 'true'

  const [{ getPayload }, { default: config }, { migrations }] = await Promise.all([
    import('payload'),
    import('@payload-config'),
    import('@/migrations'),
  ])
  const payload = await getPayload({ config })
  if (migrate) await sqlite(payload).migrate({ migrations })
  return {
    payload,
    dir,
    databaseFile,
    close: async () => {
      await payload.destroy()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

/** Table names in the SQLite database, sorted. */
export async function tableNames(payload: Payload): Promise<string[]> {
  const db = sqlite(payload)
  const result = await db.execute({
    drizzle: db.drizzle,
    raw: "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY name",
  })
  return result.rows.map(row => String(row.name))
}
