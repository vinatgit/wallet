// Which accounts are out of date, and which look unused.
//
// "Behind" is measured against today, each account on its own: one whose data stops well before
// today needs its statement imported (or has had no new activity, which you can say with one tap).
// Importing one account therefore never changes whether another is flagged.

/** An account is behind when its data ends more than this many days before today. */
export const BEHIND_DAYS = 45
/** An account looks unused after this many days without a purchase or payment of your own. */
export const UNUSED_DAYS = 365

export type FreshnessAccount = {
  id: number
  accountType: string
  closed: boolean
  /** YYYY-MM-DD: the end of the latest imported statement ('' if none). */
  statementThrough: string
  /** YYYY-MM-DD: you said there was no new activity up to this day ('' if never). */
  noActivityThrough: string
  /** YYYY-MM-DD: how far a bank sync has brought it up to date. */
  syncedThrough?: string
}

export type FreshnessTransaction = {
  accountId: number | null
  /** YYYY-MM-DD */
  date: string
  kind: string
  direction: 'debit' | 'credit'
  amount: number
  description: string
}

export type AccountFreshness = {
  /** YYYY-MM-DD: the last day this account's data covers ('' if it has none). */
  coveredThrough: string
  /** Whole days its data ends before today. */
  daysBehind: number
  behind: boolean
  /** YYYY-MM-DD: the latest purchase or payment of your own ('' if none). */
  lastActivity: string
  /** Its data covers a year or more with nothing of your own in it. Only a label: it never lists the account by itself. */
  unused: boolean
  /** Fees charged in the year before today (so an unused card that still costs money says so). */
  feesLastYear: number
}

export type FreshnessReport = {
  /** YYYY-MM-DD: the day the accounts were measured against. */
  today: string
  byAccount: Map<number, AccountFreshness>
}

const DAY = 24 * 60 * 60 * 1000
const time = (day: string) => Date.parse(`${day}T00:00:00Z`)
const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY)
const later = (a: string, b: string) => (b > a ? b : a)

/** Today's date on this computer, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Adds whole days to a YYYY-MM-DD date. */
export const addDays = (day: string, days: number) => new Date(time(day) + days * DAY).toISOString().slice(0, 10)

/**
 * Something you did with the account, rather than something the bank did to it. Interest and fees
 * don't count. On a card, only purchases and refunds count: paying the card (a transfer in) doesn't
 * mean you still use it, since an annual fee alone needs paying.
 */
export function isOwnActivity(t: FreshnessTransaction, accountType: string): boolean {
  if (t.kind === 'fee') return false
  if (t.kind === 'income' && /\binterest\b|\bint(\.|\s+)?(paid|earned|pymt|payment|credit)\b|\bdividend\b/i.test(t.description)) return false
  if (accountType === 'credit-card') return t.kind === 'expense' || t.kind === 'refund'
  return true
}

export function accountFreshness(accounts: FreshnessAccount[], transactions: FreshnessTransaction[], today = localToday()): FreshnessReport {
  const types = new Map(accounts.map(account => [account.id, account.accountType]))
  const lastTransaction = new Map<number, string>()
  const firstTransaction = new Map<number, string>()
  const lastActivity = new Map<number, string>()
  for (const t of transactions) {
    if (t.accountId === null || !types.has(t.accountId)) continue
    lastTransaction.set(t.accountId, later(lastTransaction.get(t.accountId) ?? '', t.date))
    const first = firstTransaction.get(t.accountId)
    if (!first || t.date < first) firstTransaction.set(t.accountId, t.date)
    if (isOwnActivity(t, types.get(t.accountId)!)) lastActivity.set(t.accountId, later(lastActivity.get(t.accountId) ?? '', t.date))
  }

  const covered = new Map(accounts.map(account => [
    account.id,
    [account.statementThrough, account.noActivityThrough, account.syncedThrough ?? '', lastTransaction.get(account.id) ?? ''].reduce(later, ''),
  ]))

  const yearStart = addDays(today, -UNUSED_DAYS)
  const fees = new Map<number, number>()
  for (const t of transactions) {
    if (t.accountId === null || t.kind !== 'fee' || t.date <= yearStart || t.date > today) continue
    fees.set(t.accountId, (fees.get(t.accountId) ?? 0) + (t.direction === 'debit' ? t.amount : -t.amount))
  }

  const byAccount = new Map<number, AccountFreshness>()
  for (const account of accounts) {
    const coveredThrough = covered.get(account.id)!
    const activity = lastActivity.get(account.id) ?? ''
    const daysBehind = coveredThrough ? Math.max(0, daysBetween(coveredThrough, today)) : 0
    const behind = !account.closed && daysBehind > BEHIND_DAYS
    // Measured up to where its data ends (days you haven't imported aren't quiet days), and only
    // for accounts with at least a year of history (a new account isn't "unused").
    const firstSeen = firstTransaction.get(account.id) ?? ''
    const oldEnough = Boolean(firstSeen && daysBetween(firstSeen, coveredThrough) >= UNUSED_DAYS)
    const quiet = !activity || daysBetween(activity, coveredThrough) >= UNUSED_DAYS
    const unused = !account.closed && oldEnough && quiet
    byAccount.set(account.id, { coveredThrough, daysBehind, behind, lastActivity: activity, unused, feesLastYear: Math.max(0, Math.round((fees.get(account.id) ?? 0) * 100) / 100) })
  }
  return { today, byAccount }
}
