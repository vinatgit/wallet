import { merchantKey } from './similar'
import type { ParsedTransaction } from './statement-import'

// A charge the bank marks "Reversed" was undone. Some statements also list the refund, and then
// both rows are imported and add up to nothing; dropping only the charge would leave the refund
// counted on its own. Without that other row, the reversed one isn't imported.

export const isReversedStatus = (status: string) => /^reversed$/i.test(status.trim())

const WINDOW_DAYS = 60
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
/** "REVERSAL: BOOK FAIR" and "BOOK FAIR" are the same merchant. */
const merchantOf = (description: string) => merchantKey(description.replace(/\b(reversal|reversed|refund|return|credit)\b( (of|for|from)\b)?:?/gi, ' ').trim() || description)

/**
 * For each reversed row, the date of the row that cancels it out (same merchant and amount, the
 * other way, within 60 days), or null when there's none. A row cancels out only one other.
 */
export function pairReversed(rows: ParsedTransaction[]): Map<ParsedTransaction, string | null> {
  const pairs = new Map<ParsedTransaction, string | null>()
  const used = new Set<ParsedTransaction>()
  for (const row of rows) {
    if (!row.reversed || used.has(row)) continue
    const merchant = merchantOf(row.description)
    const [match] = rows
      .filter(other => other.direction !== row.direction && !used.has(other) && Math.round(other.amount * 100) === Math.round(row.amount * 100)
        && daysApart(other.date, row.date) <= WINDOW_DAYS && merchantOf(other.description) === merchant)
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))
    pairs.set(row, match?.date ?? null)
    if (!match) continue
    used.add(row).add(match)
    if (match.reversed) pairs.set(match, row.date)
  }
  return pairs
}

/** Reversed, with nothing to cancel it out, so it isn't imported unless you say so. */
export const isLoneReversal = (row: ParsedTransaction) => row.reversed !== undefined && row.reversed.cancelledOn === null
export const REVERSED_REASON = 'Reversed, the money came back'
