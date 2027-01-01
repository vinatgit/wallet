import { canReimburse, reimbursedPart } from './categorize'
import type { TransactionData } from './wallet-data'

// Move/split charge: a purchase or fee can count in other months than the one it was paid in,
// all of it in one month (rent paid on Dec 30 for January) or a share in each of several
// (a yearly insurance bill). The transaction itself keeps its date and amount; only spending
// totals and charts use the shares. Each share counts on the 1st of its month.

/** What counts in one month (YYYY-MM). A charge's shares add up to its full amount. */
export type MonthShare = { month: string; amount: number }

export const MAX_SHARES = 60

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const cents = (amount: number) => Math.round(amount * 100)
const isMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)

/** The month `count` months after `month` (before it, when negative). */
export function addMonths(month: string, count: number) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** Divides an amount over shares in proportion to `weights`, to the cent; leftover cents go to the first ones. */
function allocate(amount: number, weights: number[]) {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const parts = weights.map(weight => Math.floor((cents(amount) * weight) / total))
  let left = cents(amount) - parts.reduce((sum, part) => sum + part, 0)
  for (let i = 0; left > 0; i = (i + 1) % parts.length, left--) parts[i] += 1
  return parts.map(part => part / 100)
}

/** The same amount in each of `count` months from `start`. */
export function splitEvenly(amount: number, start: string, count: number): MonthShare[] {
  return allocate(amount, new Array<number>(count).fill(1)).map((share, index) => ({ month: addMonths(start, index), amount: share }))
}

/** The same split for a different amount, when a charge's amount is corrected. */
export function resizeShares(shares: MonthShare[], amount: number): MonthShare[] {
  if (!shares.length) return []
  const parts = allocate(amount, shares.map(share => cents(share.amount)))
  return shares.map((share, index) => ({ month: share.month, amount: parts[index] })).filter(share => share.amount > 0)
}

/** What's wrong with these shares of a charge, or '' if they can be saved. */
export function sharesProblem(amount: number, shares: MonthShare[]): string {
  if (!shares.length || shares.some(share => !isMonth(share.month))) return 'Choose a month.'
  if (shares.length > MAX_SHARES) return `A charge can be split over ${MAX_SHARES} months at most.`
  if (new Set(shares.map(share => share.month)).size < shares.length) return 'Each month can be used only once.'
  if (shares.some(share => !Number.isFinite(share.amount) || cents(share.amount) <= 0)) return 'Enter an amount above zero for each month.'
  if (shares.reduce((sum, share) => sum + cents(share.amount), 0) !== cents(amount)) return 'The amounts must add up to the charge.'
  return ''
}

/** Reads the saved shares; anything unreadable means the charge counts when it was paid. */
export function parseShares(saved: string | null): MonthShare[] {
  if (!saved) return []
  try {
    const shares: unknown = JSON.parse(saved)
    if (!Array.isArray(shares) || !shares.every(share => share && isMonth(share.month) && typeof share.amount === 'number')) return []
    return shares.map(share => ({ month: share.month, amount: share.amount }))
  } catch {
    return []
  }
}

type Countable = Pick<TransactionData, 'date' | 'kind' | 'direction' | 'amount' | 'reimbursed'> & { countedIn?: MonthShare[] }

/** A charge's shares; none when it counts when it was paid. Like a reimbursement, only money you spent can be moved or split. */
export const sharesOf = (t: Countable): MonthShare[] => (canReimburse(t) ? t.countedIn ?? [] : [])

/** One month's share of a charge, as a row of its own; `original` is the charge. */
export type ShareRow<T> = T & { original?: T }

/**
 * The rows that spending adds up: a moved or split charge is replaced by its shares, and
 * everything else is as it is. A reimbursement is divided over the shares. Shares for months
 * after `throughMonth` are left out until those months arrive.
 */
export function countedRows<T extends Countable>(rows: T[], throughMonth = '9999-12'): ShareRow<T>[] {
  return rows.flatMap((t): ShareRow<T>[] => {
    const shares = sharesOf(t)
    if (!shares.length) return [t]
    const paidBack = allocate(reimbursedPart(t), shares.map(share => cents(share.amount)))
    return shares
      .map((share, index) => ({ ...t, date: `${share.month}-01`, amount: share.amount, reimbursed: paidBack[index], countedIn: [], original: t }))
      .filter(row => row.date.slice(0, 7) <= throughMonth)
  })
}

/** The tag on a moved or split charge: "Moved to Jan 2027", "Split Jan–Dec". Years show unless they're all the year it was paid. */
export function splitLabel(shares: MonthShare[], paid: string) {
  const months = shares.map(share => share.month).sort()
  const first = months[0]
  const last = months[months.length - 1]
  const sameYear = months.every(month => month.slice(0, 4) === paid.slice(0, 4))
  const name = (month: string, year: boolean) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}${year ? ` ${month.slice(0, 4)}` : ''}`
  if (months.length === 1) return `Moved to ${name(first, !sameYear)}`
  if (addMonths(first, months.length - 1) === last) return `Split ${name(first, first.slice(0, 4) !== last.slice(0, 4))}–${name(last, !sameYear)}`
  return months.length <= 3 ? `Split ${months.map(month => name(month, !sameYear)).join(', ')}` : `Split over ${months.length} months`
}
