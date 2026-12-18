import { sql } from 'drizzle-orm'
import type { Database } from '.'

// Payload kept a history row (in _<collection>_v tables) for every save, and two of those
// columns can't be emptied: deleting the row they point at fails with NOT NULL constraint failed.
// Until those tables are dropped, delete the history that points at a row before the row itself.

type Tx = Pick<Database, 'run' | 'get'>

async function hasTable(tx: Tx, name: string) {
  return Boolean(await tx.get(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${name}`))
}

/** Before deleting a saved upload: the history of statements that used it. */
export async function forgetMediaHistory(tx: Tx, mediaId: number) {
  if (await hasTable(tx, '_statements_v')) await tx.run(sql`DELETE FROM _statements_v WHERE version_file_id = ${mediaId}`)
}

/** Before deleting a holding: the history of its yearly values. */
export async function forgetHoldingHistory(tx: Tx, holdingId: number) {
  if (await hasTable(tx, '_holding_balances_v')) await tx.run(sql`DELETE FROM _holding_balances_v WHERE version_holding_id = ${holdingId}`)
}
