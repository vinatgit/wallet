'use server'

import { backUpDatabase } from '@/db'
import { run, signedIn } from '@/lib/action-helpers'
import { checkSignIn, disconnectBank, removeKeys, resolveHeld, saveKeys, saveMatches, startSignIn, type AccountMatches, type SignInState } from '@/lib/bank-sync'
import type { ActionResult } from './actions'

// Bank sync through Plaid (src/lib/bank-sync.ts). Syncing itself is a route (api/bank-sync), so a
// slow bank doesn't hold up everything else you do meanwhile.

/** Plaid covers US banks here, so bank sync is only offered when your home currency is US dollars. */
async function signedInForBanks() {
  const session = await signedIn()
  if (session.account.currency !== 'USD') throw new Error('Bank sync is only available for US dollar Wallets.')
  return session
}

export async function savePlaidKeys(input: { clientId: string; secret: string }): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedInForBanks()
    const keys = { clientId: input.clientId.trim(), secret: input.secret.trim() }
    if (!keys.clientId || !keys.secret) throw new Error('Enter both the client ID and the secret.')
    await saveKeys(db, keys)
    return { ok: true, message: 'Saved your Plaid keys.' }
  })
}

export async function removePlaidKeys(): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedInForBanks()
    await removeKeys(db)
    return { ok: true, message: 'Removed your Plaid keys.' }
  })
}

/** Returns Plaid's page to open in your browser: for a new bank, or to sign in to a connected one again. */
export async function startBankSignIn(bankId: number | null): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  return run(async () => {
    const { db } = await signedInForBanks()
    return { ok: true as const, url: await startSignIn(db, bankId) }
  })
}

export async function checkBankSignIn(): Promise<{ ok: true; result: SignInState } | { ok: false; error: string }> {
  return run(async () => {
    const { db } = await signedInForBanks()
    return { ok: true as const, result: await checkSignIn(db) }
  })
}

/** Saves which Wallet account each of a bank's accounts syncs into. */
export async function matchBankAccounts(bankId: number, matches: AccountMatches): Promise<ActionResult> {
  return run(async () => {
    const { db, account } = await signedInForBanks()
    for (const target of Object.values(matches)) if (target !== null && target !== 'new' && !Number.isInteger(target)) throw new Error('Choose an account.')
    await saveMatches(db, bankId, matches, account.currency)
    return { ok: true }
  })
}

export async function disconnectPlaidBank(bankId: number, deleteTransactions: boolean): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedInForBanks()
    if (deleteTransactions) await backUpDatabase('before-disconnect')
    const { name, ended } = await disconnectBank(db, bankId, deleteTransactions)
    return { ok: true, message: ended ? `Disconnected ${name}.` : `Removed ${name} from Wallet. Plaid couldn’t be told, so also remove it at my.plaid.com.` }
  })
}

/** Your answers about possible duplicates: which to import anyway, and which to skip. */
export async function resolveDuplicates(answers: { add: string[]; skip: string[] }): Promise<ActionResult> {
  return run(async () => {
    const { db } = await signedInForBanks()
    const added = await resolveHeld(db, answers)
    return { ok: true, message: added ? `Imported ${added} transaction${added === 1 ? '' : 's'}.` : 'Skipped the duplicates.' }
  })
}
