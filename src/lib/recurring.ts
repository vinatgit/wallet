import { merchantKey, merchantLabel, platformOf } from './similar'
import type { Id, TransactionData } from './wallet-data'

// Charges that repeat, found in what's already imported, and the ones worth a look right after an
// import (shown as the import dialog's last step):
//
// - Recurring: charges from one merchant that come on a steady rhythm (weekly, monthly, quarterly
//   or yearly), about once per cycle. Groceries and takeout repeat too, but not on a schedule, so
//   they don't count. A fixed amount is a subscription; a steady rhythm with a changing amount is
//   a bill (phone, utilities, interest), which has to be monthly.
// - New: a merchant you hadn't paid on that rhythm before. A subscription counts once it has 2
//   charges one cycle apart (so a new monthly charge shows up the first time you import it, even
//   when you import every few months); a bill needs 3, since its amount says less. Yearly
//   charges can only be spotted at their second payment.
// - Price up: a subscription whose amount went up and stayed up for 2 charges.
// - Only what became clear in your latest 6 months of data is listed, so the first run doesn't
//   bring up years of old subscriptions, and "Got it" hides an item until its price goes up.
//
// Venmo, Zelle and other payment apps say nothing about who was paid, so a payment there only
// counts when the same amount repeats 3 times on a rhythm (rent by Zelle).

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly'

const CADENCES: Array<{ name: Cadence; min: number; max: number; perYear: number }> = [
  { name: 'weekly', min: 5, max: 9, perYear: 52 },
  { name: 'monthly', min: 25, max: 36, perYear: 12 },
  { name: 'quarterly', min: 80, max: 102, perYear: 4 },
  { name: 'yearly', min: 340, max: 390, perYear: 1 },
]

export const perYear = (cadence: Cadence) => CADENCES.find(item => item.name === cadence)!.perYear

/** How far back from your latest data a charge must have become recurring to be listed. */
export const REVIEW_WINDOW_DAYS = 180

/**
 * Charges a subscription needs before it counts. Monthly and yearly: 2. Weekly and quarterly
 * charges of the same amount happen by chance too often (a weekly coffee, a bar every few months).
 */
const MIN_CHARGES: Record<Cadence, number> = { weekly: 4, monthly: 2, quarterly: 3, yearly: 2 }

/** Share of the gaps between charges that must match the rhythm. */
const REGULAR_SHARE = 0.75

export type ReviewItem = {
  /** Identifies the charge for "Got it": the merchant, plus the amount for payment apps and for one of several charges at a merchant. */
  key: string
  type: 'new' | 'price-up'
  /** Merchant name for display ("Hulu"). */
  label: string
  cadence: Cadence
  /** True when the amount changes from charge to charge. */
  bill: boolean
  /** The latest amount (a subscription) or the average (a bill). */
  amount: number
  /** A bill's lowest and highest charge. */
  low: number
  high: number
  /** For a price increase, the amount before it. */
  previous: number | null
  /** The first charge, or the first charge at the new price. */
  since: string
  /** Charges so far (at the new price, for a price increase). */
  count: number
  /** The card or account of the latest charge. */
  accountId: Id | null
  /** What it costs a year, or for a price increase how much more a year. */
  yearly: number
  /** Every charge that makes up this item, oldest first. */
  charges: Array<{ id: Id; date: string; amount: number }>
}

export type RecurringReview = {
  items: ReviewItem[]
  /** The latest day in your data (YYYY-MM-DD), which the 6 months count back from. */
  through: string
  /** What the listed items add to a year of spending. */
  yearly: number
}

/** What you've already looked at: the amount you said "Got it" to, in cents (0 for a bill), by item key. */
export type ReviewedCharges = Record<string, number>

const cents = (value: number) => Math.round(value * 100)
const round = (value: number) => cents(value) / 100
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000
const sameAmount = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, Math.abs(b) * 0.01)

function addDays(day: string, days: number) {
  return new Date((dayNumber(day) + days) * 86_400_000).toISOString().slice(0, 10)
}

/** The rhythm the charges keep, if most gaps between them (and the latest one) fit it. */
function cadenceOf(charges: TransactionData[]): (typeof CADENCES)[number] | null {
  if (charges.length < 2) return null
  const gaps = charges.slice(1).map((t, index) => dayNumber(t.date) - dayNumber(charges[index].date))
  let best: { cadence: (typeof CADENCES)[number]; share: number } | null = null
  for (const cadence of CADENCES) {
    const fits = (gap: number) => gap >= cadence.min && gap <= cadence.max
    if (!fits(gaps[gaps.length - 1])) continue
    const share = gaps.filter(fits).length / gaps.length
    if (share >= REGULAR_SHARE && (!best || share > best.share)) best = { cadence, share }
  }
  return best?.cadence ?? null
}

/** How many charges at the end have the same amount as the last one. */
function trailingRun(charges: TransactionData[]) {
  if (!charges.length) return 0
  const last = charges[charges.length - 1].amount
  let run = 0
  for (let index = charges.length - 1; index >= 0 && sameAmount(charges[index].amount, last); index--) run += 1
  return run
}

type Series = { key: string; charges: TransactionData[]; cadence: (typeof CADENCES)[number]; bill: boolean }

/** The recurring series in one merchant's charges (oldest first). */
function seriesOf(key: string, charges: TransactionData[], platform: boolean): Series[] {
  if (!platform) {
    const cadence = cadenceOf(charges)
    if (cadence) {
      // A subscription: its latest amount repeats (or did, before a price change one charge ago).
      const fixed = trailingRun(charges) >= 2 || trailingRun(charges.slice(0, -1)) >= 2
      const enough = charges.length >= MIN_CHARGES[cadence.name]
      if (fixed && enough) return [{ key, charges, cadence, bill: false }]
      // A bill: monthly, with a changing amount. Weekly or quarterly ones with changing amounts are habits (groceries, a bar), not bills.
      if (!fixed && charges.length >= 3 && cadence.name === 'monthly') return [{ key, charges, cadence, bill: true }]
    }
  }
  // Several things at one merchant (two subscriptions at Apple, Prime among other Amazon orders):
  // look at each amount on its own, which needs one more charge to be sure.
  const byAmount = new Map<number, TransactionData[]>()
  for (const t of charges) byAmount.set(cents(t.amount), [...(byAmount.get(cents(t.amount)) ?? []), t])
  const found: Series[] = []
  for (const [amount, group] of byAmount) {
    if (group.length < 3 || (!platform && group.length === charges.length)) continue
    const cadence = cadenceOf(group)
    if (cadence && group.length >= Math.max(3, MIN_CHARGES[cadence.name])) found.push({ key: `${key}@${amount}`, charges: group, cadence, bill: false })
  }
  return found
}

/** Charges that count: money you paid out to a merchant, not transfers and not ones paid back in full. */
const isCharge = (t: TransactionData) => t.direction === 'debit' && (t.kind === 'expense' || t.kind === 'fee') && t.reimbursed < t.amount

/** Every recurring charge in your data that is still going, with its review item where one is due. */
export function recurringReview(transactions: TransactionData[], reviewed: ReviewedCharges = {}): RecurringReview {
  const through = transactions.reduce((max, t) => (t.date > max ? t.date : max), '')
  if (!through) return { items: [], through, yearly: 0 }
  const since = addDays(through, -REVIEW_WINDOW_DAYS)
  // Each account's latest day, so a card you haven't imported lately doesn't make its charges look stopped.
  const accountThrough = new Map<Id | null, string>()
  for (const t of transactions) if (t.date > (accountThrough.get(t.accountId) ?? '')) accountThrough.set(t.accountId, t.date)

  const groups = new Map<string, { platform: boolean; charges: TransactionData[] }>()
  for (const t of transactions) {
    if (!isCharge(t)) continue
    const platform = platformOf(t.description)
    const key = platform ?? merchantKey(t.description)
    if (!key) continue
    const group = groups.get(key) ?? { platform: platform !== null, charges: [] }
    group.charges.push(t)
    groups.set(key, group)
  }

  const items: ReviewItem[] = []
  for (const [key, group] of groups) {
    const charges = group.charges.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    for (const series of seriesOf(key, charges, group.platform)) {
      const list = series.charges
      const last = list[list.length - 1]
      // Stopped: no charge for well over a cycle before that account's latest data.
      if (dayNumber(last.date) < dayNumber(accountThrough.get(last.accountId) ?? through) - series.cadence.max - 15) continue
      const label = merchantLabel(last.description)
      const base = { key: series.key, label, cadence: series.cadence.name, bill: series.bill, accountId: last.accountId }
      const seen = reviewed[series.key]

      if (series.bill) {
        // A bill is clear at its third charge.
        if (seen !== undefined || list[2].date < since) continue
        const amounts = list.map(t => t.amount)
        const average = amounts.reduce((sum, value) => sum + value, 0) / amounts.length
        items.push({ ...base, type: 'new', amount: round(average), low: Math.min(...amounts), high: Math.max(...amounts), previous: null, since: list[0].date, count: list.length, yearly: round(average * series.cadence.perYear), charges: list.map(t => ({ id: t.id, date: t.date, amount: t.amount })) })
        continue
      }

      // A subscription's current price is its latest repeated amount (one odd last charge waits for a second).
      const current = trailingRun(list) >= 2 ? list : list.slice(0, -1)
      const run = trailingRun(current)
      const atPrice = current.slice(current.length - run)
      const amount = atPrice[atPrice.length - 1].amount
      const before = current.slice(0, current.length - run)
      const previousRun = trailingRun(before)
      const previous = previousRun >= 2 ? before[before.length - 1].amount : null
      // A subscription is clear once it has enough charges (one more for one amount among others at a merchant).
      const needed = series.key === key ? MIN_CHARGES[series.cadence.name] : Math.max(3, MIN_CHARGES[series.cadence.name])
      const established = list[needed - 1].date

      if (established >= since && seen === undefined) {
        items.push({ ...base, type: 'new', amount, low: amount, high: amount, previous: null, since: list[0].date, count: list.length, yearly: round(amount * series.cadence.perYear), charges: list.map(t => ({ id: t.id, date: t.date, amount: t.amount })) })
      } else if (previous !== null && amount > previous && !sameAmount(amount, previous) && atPrice[1].date >= since && (seen === undefined || seen < cents(amount))) {
        items.push({ ...base, type: 'price-up', amount, low: amount, high: amount, previous, since: atPrice[0].date, count: atPrice.length, yearly: round((amount - previous) * series.cadence.perYear), charges: list.map(t => ({ id: t.id, date: t.date, amount: t.amount })) })
      }
    }
  }

  // Newest first: what just started or just went up.
  items.sort((a, b) => b.since.localeCompare(a.since) || a.label.localeCompare(b.label))
  return { items, through, yearly: round(items.reduce((sum, item) => sum + item.yearly, 0)) }
}

/** What "Got it" remembers for an item: the amount you saw, so a later price increase comes back. */
export const reviewedValue = (item: Pick<ReviewItem, 'bill' | 'amount'>) => (item.bill ? 0 : cents(item.amount))
