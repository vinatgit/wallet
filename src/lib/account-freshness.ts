// Which accounts are behind the others, and which look unused.
//
// You import statements every few months, so "behind" is measured against your most up-to-date
// account, not against today: right after an import, an account whose data stops well before the
// others probably needs its statement imported (or has had no new activity, which you can say with
// one tap). Between imports nothing is flagged, because every account is equally old.

/** An account is behind when its data ends more than this many days before your most up-to-date account's. */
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
  /** YYYY-MM-DD: don't suggest closing before this day ('' if never asked). */
  keepOpenUntil: string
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
  /** Whole days its data ends before your most up-to-date account's. */
  daysBehind: number
  behind: boolean
  /** YYYY-MM-DD: the latest purchase or payment of your own ('' if none). */
  lastActivity: string
  /** Up to date, but nothing of your own for a year: worth asking whether to close it. */
  unused: boolean
  /** Fees charged in the year before `reference` (so an unused card that still costs money says so). */
  feesLastYear: number
}

export type FreshnessReport = {
  /** YYYY-MM-DD: how far your most up-to-date open account goes ('' if none have data). */
  reference: string
  byAccount: Map<number, AccountFreshness>
}

const DAY = 24 * 60 * 60 * 1000
const time = (day: string) => Date.parse(`${day}T00:00:00Z`)
const daysBetween = (from: string, to: string) => Math.round((time(to) - time(from)) / DAY)
const later = (a: string, b: string) => (b > a ? b : a)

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

export function accountFreshness(accounts: FreshnessAccount[], transactions: FreshnessTransaction[]): FreshnessReport {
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
    [account.statementThrough, account.noActivityThrough, lastTransaction.get(account.id) ?? ''].reduce(later, ''),
  ]))
  const reference = accounts.filter(account => !account.closed).reduce((max, account) => later(max, covered.get(account.id)!), '')

  const yearStart = reference ? addDays(reference, -UNUSED_DAYS) : ''
  const fees = new Map<number, number>()
  if (reference) {
    for (const t of transactions) {
      if (t.accountId === null || t.kind !== 'fee' || t.date <= yearStart || t.date > reference) continue
      fees.set(t.accountId, (fees.get(t.accountId) ?? 0) + (t.direction === 'debit' ? t.amount : -t.amount))
    }
  }

  const byAccount = new Map<number, AccountFreshness>()
  for (const account of accounts) {
    const coveredThrough = covered.get(account.id)!
    const activity = lastActivity.get(account.id) ?? ''
    const daysBehind = reference && coveredThrough ? Math.max(0, daysBetween(coveredThrough, reference)) : 0
    const behind = !account.closed && daysBehind > BEHIND_DAYS
    // Only once its data is current (so it isn't just missing statements), and only for accounts
    // with at least a year of history (a new account isn't "unused").
    const firstSeen = firstTransaction.get(account.id) ?? ''
    const oldEnough = Boolean(reference && firstSeen && daysBetween(firstSeen, reference) >= UNUSED_DAYS)
    const quiet = !activity || daysBetween(activity, reference) >= UNUSED_DAYS
    const unused = !account.closed && !behind && oldEnough && quiet && !(account.keepOpenUntil && account.keepOpenUntil > reference)
    byAccount.set(account.id, { coveredThrough, daysBehind, behind, lastActivity: activity, unused, feesLastYear: Math.max(0, Math.round((fees.get(account.id) ?? 0) * 100) / 100) })
  }
  return { reference, byAccount }
}
