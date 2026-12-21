// Merchant summaries for the Overview: totals, visits and average bill per merchant, what moved a
// category, and price changes on charges that repeat at one amount. Pure functions; the
// dashboard passes in how to name, key and value each transaction.

export type MerchantRow = { date: string; categoryId: number | null }

export type MerchantFns<T> = {
  /** The merchant a transaction belongs to; '' for none. */
  keyOf: (t: T) => string
  /** A readable name for that merchant. */
  nameOf: (t: T) => string
  /** What the transaction adds to spending: purchases positive, refunds negative. */
  valueOf: (t: T) => number
}

export type MerchantSummary = {
  key: string
  label: string
  /** Purchases (positive amounts) in the current rows. */
  visits: number
  /** What was spent in the current rows, after refunds. */
  total: number
  /** What was spent in the rows it's compared with. */
  prior: number
  /** The category most of its current purchases are in (null: uncategorized). */
  categoryId: number | null
}

/** One summary per merchant seen in either list, in no particular order. */
export function summarizeMerchants<T extends MerchantRow>(current: T[], prior: T[], fns: MerchantFns<T>): MerchantSummary[] {
  const map = new Map<string, MerchantSummary & { categories: Map<number | null, number> }>()
  const entry = (t: T) => {
    const key = fns.keyOf(t)
    let found = map.get(key)
    if (!found) {
      found = { key, label: fns.nameOf(t), visits: 0, total: 0, prior: 0, categoryId: t.categoryId, categories: new Map() }
      map.set(key, found)
    }
    return found
  }
  for (const t of current) {
    if (!fns.keyOf(t)) continue
    const value = fns.valueOf(t)
    const found = entry(t)
    found.total += value
    if (value > 0) {
      found.visits += 1
      found.categories.set(t.categoryId, (found.categories.get(t.categoryId) ?? 0) + 1)
    }
  }
  for (const t of prior) {
    if (!fns.keyOf(t)) continue
    entry(t).prior += fns.valueOf(t)
  }
  return [...map.values()].map(({ categories, ...summary }) => {
    let best = summary.categoryId
    let most = 0
    for (const [id, count] of categories) if (count > most) { best = id; most = count }
    return { ...summary, categoryId: best }
  })
}

/** Largest spend first; merchants with nothing spent are left out. */
export const bySpend = <R extends MerchantSummary>(rows: R[]) => rows.filter(row => row.total > 0.005).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))

/** Largest change (up or down) first; merchants that moved by less than 1 are left out. */
export const byChange = <R extends MerchantSummary>(rows: R[]) =>
  rows.filter(row => Math.abs(row.total - row.prior) >= 1).sort((a, b) => Math.abs(b.total - b.prior) - Math.abs(a.total - a.prior) || a.label.localeCompare(b.label))

/** The merchant that moved one category's spending the most, between two sets of transactions. */
export function topDriver<T extends MerchantRow>(current: T[], prior: T[], categoryId: number | null, fns: MerchantFns<T>) {
  const inCategory = (t: T) => t.categoryId === categoryId
  return byChange(summarizeMerchants(current.filter(inCategory), prior.filter(inCategory), fns))[0] ?? null
}

export type PriceChange = { date: string; from: number; to: number }

/**
 * Price changes on a charge that repeats at one amount, like a subscription or a fixed bill:
 * every point where the amount changed and the next charge confirmed the new one. Merchants
 * whose amounts vary (groceries, restaurants) have none. Amounts in currency units, oldest first.
 */
export function priceChanges(charges: { date: string; amount: number }[]): PriceChange[] {
  const sorted = [...charges].sort((a, b) => a.date.localeCompare(b.date))
  const cents = sorted.map(charge => Math.round(charge.amount * 100))
  if (cents.length < 3) return []
  // Most charges repeat the one before: it's a fixed price.
  let repeats = 0
  for (let i = 1; i < cents.length; i++) if (cents[i] === cents[i - 1]) repeats++
  if (repeats < (cents.length - 1) * 0.6) return []
  const changes: PriceChange[] = []
  let price = cents[0]
  for (let i = 1; i < cents.length - 1; i++) {
    if (cents[i] !== price && cents[i + 1] === cents[i]) {
      changes.push({ date: sorted[i].date, from: price / 100, to: cents[i] / 100 })
      price = cents[i]
    }
  }
  return changes
}

/** Average bill and visits per calendar year, for years with purchases. */
export function billsByYear(charges: { date: string; amount: number }[]) {
  const years = new Map<number, { total: number; visits: number }>()
  for (const charge of charges) {
    if (charge.amount <= 0) continue
    const year = Number(charge.date.slice(0, 4))
    const entry = years.get(year) ?? { total: 0, visits: 0 }
    entry.total += charge.amount
    entry.visits += 1
    years.set(year, entry)
  }
  return [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, entry]) => ({ year, visits: entry.visits, average: entry.total / entry.visits }))
}
