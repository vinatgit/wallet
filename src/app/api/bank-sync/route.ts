import { run, signedIn } from '@/lib/action-helpers'
import { checkSignIn, syncBanks, type SyncResult } from '@/lib/bank-sync'

// Brings in new transactions from your connected banks. The dashboard calls it when it opens,
// every few hours while it's open, and from Sync now ({"force": true}).
export const dynamic = 'force-dynamic'

export type BankSyncResponse = { ok: true; message: string; result: SyncResult } | { ok: false; error: string }

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** "Brought in 6 new transactions from American Express, 1 uncategorized.", or '' when nothing is new. */
function summarize({ added, uncategorized, held }: SyncResult) {
  const parts: string[] = []
  const total = added.reduce((sum, bank) => sum + bank.count, 0)
  if (total) parts.push(`Brought in ${plural(total, 'new transaction')} from ${added.map(bank => bank.bank).join(', ')}${uncategorized ? `, ${uncategorized} uncategorized` : ''}.`)
  if (held) parts.push(`${plural(held, 'possible duplicate')} to review under Accounts.`)
  return parts.join(' ')
}

export async function POST(request: Request) {
  // Other websites can't send JSON here without the browser asking first, which Wallet never allows.
  if (!request.headers.get('content-type')?.startsWith('application/json')) return Response.json({ ok: false, error: 'Expected JSON.' }, { status: 415 })
  const { force } = await request.json().catch(() => ({})) as { force?: boolean }
  const response = await run(async () => {
    const { db, userName, account } = await signedIn()
    // A bank sign-in you finished after closing the dialog. If it can't be checked now, the next sync will.
    const signIn = await checkSignIn(db).catch(() => null)
    const result = await syncBanks(db, { userName, currency: account.currency, force: force === true })
    if (signIn?.state === 'done') result.changed = true
    return { ok: true as const, message: summarize(result), result }
  })
  return Response.json(response satisfies BankSyncResponse)
}
