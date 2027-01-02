import { getDb } from '@/db'
import { currentAccount } from './session'

// What every server action starts with.

/** Checks the session. Reads and writes then go straight to the database. */
export async function signedIn() {
  const account = await currentAccount()
  if (!account) throw new Error('Your session has expired. Reload the page to sign in again.')
  return { db: getDb(), userName: account.name, account }
}

/** Turns anything thrown into an error the dashboard shows. */
export async function run<T extends { ok: boolean }>(action: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await action()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' }
  }
}
