import { reimbursedPart } from './categorize'
import { merchantKey } from './similar'
import type { AccountData, CategoryData, TransactionData } from './wallet-data'

// Does each credit card pay for itself? Worked out from what's already imported, over the card's
// latest 12 months:
//
// - Fees: what the card charged you. Anything the bank marked as a fee (annual fee, late fee,
//   interest) that you left in your fees category or uncategorized, plus a purchase you filed under
//   fees that reads like the card's own fee ("annual", "membership", "renewal", "subscription").
//   A fee you moved into another category (e.g. award-flight taxes into Flights) is that
//   category's spending, not the card's cost. So is a subscription you file under fees, like
//   Amazon Prime: it isn't the card's fee. A yearly fee counts once even if last year's renewal
//   posted a few days later in the year and also falls inside the 12 months.
// - Credits: money back on the card that you filed in your fees category (statement credits,
//   cash back). That's how you already say "this pays for the card" when you import. Credits you
//   filed in their own category (a dining credit under Dining) lower that category instead and
//   aren't counted here; they're listed so you can see them.
// - A fee and a credit for the same amount within 60 days cancel out (a late fee that was
//   refunded, a balance moved between buckets) and show as reversed.
// - Benefits you add: one optional yearly amount for what never shows on a statement (points,
//   lounge access, insurance). It changes only this result, never your spending.

/** A category whose name says it holds fees ("Fees", "Bank fees", "Card fee"). */
export const isFeesCategory = (name: string) => /\bfees?\b/i.test(name)

/** A purchase filed under fees that is the card's own charge rather than another subscription. */
const CARD_CHARGE = /\b(annual|membership|renewal|subscriptio\w*)\b/i

/** A credit the card gave you (e.g. "AMEX RESY CREDIT", "$120 Disney Streaming Credit"), as opposed to a store refund or a bank transfer ("RENT ACH CREDIT"). */
const CARD_CREDIT = /\bcredit\b/i
const NOT_CARD_CREDIT = /\b(ach|transfer|payment|deposit)\b/i

const REVERSAL_DAYS = 60

export type CardLine = { id: number; date: string; description: string; amount: number }

export type CardValue = {
  accountId: number
  /** The window, YYYY-MM-DD, inclusive: the 12 months up to the card's latest transaction. */
  from: string
  to: string
  /** Months of history inside the window (12 unless the card is newer than that). */
  months: number
  fees: CardLine[]
  credits: CardLine[]
  /** Fees and the credits that cancelled them out, not counted. */
  reversed: CardLine[]
  /** Card credits you filed in their own categories, not counted (they lower those categories). */
  otherCredits: Array<CardLine & { categoryId: number | null }>
  feeTotal: number
  creditTotal: number
  /** Your yearly estimate of benefits that never appear on a statement. */
  benefits: number
  /** Fees less credits less benefits: positive is what the card costs you, negative is how far ahead you are. */
  net: number
}

const cents = (value: number) => Math.round(value * 100)
const round = (value: number) => cents(value) / 100
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/** The day a year before `day`, plus one: 2026-10-26 → 2025-10-27. */
function yearBefore(day: string) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCFullYear(date.getUTCFullYear() - 1)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** Calendar months from one day to another, both counted (Aug 31 to Oct 20 is 3), at most 12. */
function monthsBetween(from: string, to: string) {
  const [fy, fm] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  return Math.max(1, Math.min(12, (ty - fy) * 12 + (tm - fm) + 1))
}

const line = (t: TransactionData, amount = t.amount): CardLine => ({ id: t.id, date: t.date, description: t.description, amount: round(amount) })

/** One card's fees, credits and result over its latest 12 months, or null if it has no transactions. */
export function cardValue(accountId: number, transactions: TransactionData[], categories: CategoryData[], benefits = 0): CardValue | null {
  const own = transactions.filter(t => t.accountId === accountId)
  if (!own.length) return null
  const to = own.reduce((max, t) => (t.date > max ? t.date : max), '')
  const first = own.reduce((min, t) => (t.date < min ? t.date : min), to)
  const from = yearBefore(to)
  const inWindow = own.filter(t => t.date >= from && t.date <= to)
  const feesCategories = new Set(categories.filter(category => isFeesCategory(category.name)).map(category => category.id))
  const inFees = (t: TransactionData) => t.categoryId !== null && feesCategories.has(t.categoryId)

  const feeRows: TransactionData[] = []
  const creditRows: TransactionData[] = []
  const otherCredits: CardValue['otherCredits'] = []
  // Subscriptions you file under fees (not the card's charge): their refunds aren't the card's credits either.
  const notCardMerchants = new Set<string>()
  for (const t of inWindow) {
    if (t.direction === 'debit' && (t.kind === 'fee' || t.kind === 'expense')) {
      const cardCharge = t.kind === 'fee' ? t.categoryId === null || inFees(t) : inFees(t) && CARD_CHARGE.test(t.description)
      if (cardCharge) feeRows.push(t)
      else if (inFees(t)) notCardMerchants.add(merchantKey(t.description))
    }
  }
  // A yearly fee can post a few days earlier than last year's and land twice in 12 months: keep the latest.
  const latestYearly = new Map<string, TransactionData>()
  for (const t of feeRows) {
    if (!CARD_CHARGE.test(t.description)) continue
    const key = merchantKey(t.description)
    const kept = latestYearly.get(key)
    if (!kept || t.date > kept.date) latestYearly.set(key, t)
  }
  const yearlyKept = new Set([...latestYearly.values()])
  const counted = feeRows.filter(t => !CARD_CHARGE.test(t.description) || yearlyKept.has(t))
  for (const t of inWindow) {
    if (t.direction !== 'credit' || t.kind !== 'refund') continue
    if (inFees(t) && !notCardMerchants.has(merchantKey(t.description))) creditRows.push(t)
    else if (!inFees(t) && CARD_CREDIT.test(t.description) && !NOT_CARD_CREDIT.test(t.description)) otherCredits.push({ ...line(t), categoryId: t.categoryId })
  }

  // A fee and a credit of the same amount close together cancel out.
  const reversed: CardLine[] = []
  const unmatchedCredits = [...creditRows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
  const fees: CardLine[] = []
  for (const fee of counted.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const charged = fee.amount - reimbursedPart(fee)
    const match = unmatchedCredits.findIndex(credit => cents(credit.amount) === cents(charged) && Math.abs(dayNumber(credit.date) - dayNumber(fee.date)) <= REVERSAL_DAYS)
    if (match >= 0) {
      reversed.push(line(fee, charged), line(unmatchedCredits[match]))
      unmatchedCredits.splice(match, 1)
    } else if (charged > 0) {
      fees.push(line(fee, charged))
    }
  }
  const credits = unmatchedCredits.map(t => line(t))

  const feeTotal = round(fees.reduce((sum, item) => sum + item.amount, 0))
  const creditTotal = round(credits.reduce((sum, item) => sum + item.amount, 0))
  const estimate = Number.isFinite(benefits) && benefits > 0 ? round(benefits) : 0
  return {
    accountId,
    from,
    to,
    months: monthsBetween(first > from ? first : from, to),
    fees,
    credits,
    reversed,
    otherCredits,
    feeTotal,
    creditTotal,
    benefits: estimate,
    net: round(feeTotal - creditTotal - estimate),
  }
}

/** The result for every open credit card with transactions: the most expensive first, cards with nothing found last. */
export function cardValues(accounts: AccountData[], transactions: TransactionData[], categories: CategoryData[], benefits: Record<number, number> = {}): CardValue[] {
  return accounts
    .filter(account => account.accountType === 'credit-card' && !account.closed)
    .map(account => cardValue(account.id, transactions, categories, benefits[account.id] ?? 0))
    .filter((value): value is CardValue => value !== null)
    .sort((a, b) => Number(isEmpty(a)) - Number(isEmpty(b)) || b.net - a.net)
}

const isEmpty = (value: CardValue) => !value.feeTotal && !value.creditTotal && !value.benefits

export type CardVerdict = { tone: 'cost' | 'ahead' | 'even' | 'none'; label: string }

/** The one-line result: "Net cost $120 a year", "Ahead by $300", "Breaks even" or "No fees or credits found". */
export function cardVerdict(value: Pick<CardValue, 'net' | 'feeTotal' | 'creditTotal' | 'benefits' | 'months'>, format: (amount: number) => string): CardVerdict {
  if (!value.feeTotal && !value.creditTotal && !value.benefits) return { tone: 'none', label: 'No fees or credits found' }
  const period = value.months >= 12 ? ' a year' : ` in ${value.months} month${value.months === 1 ? '' : 's'}`
  if (value.net >= 1) return { tone: 'cost', label: `Net cost ${format(value.net)}${period}` }
  if (value.net <= -1) return { tone: 'ahead', label: `Ahead by ${format(-value.net)}${period}` }
  return { tone: 'even', label: 'Breaks even' }
}
