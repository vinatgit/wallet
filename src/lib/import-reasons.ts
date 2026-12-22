import type { ParsedTransaction, SkippedRow } from './statement-import'
import { merchantKey } from './similar'

// Why a row in a statement isn't imported, in words that don't assume you know the file. You
// import many rows at once, so the preview has to say what's wrong with a row, not just drop it.

export type NotImported = {
  /** For the summary: "2 declined, 1 pending". */
  group: string
  reason: string
  /** What it means, or what you can do about it. */
  detail: string
}

/** Explains a row the import skips by itself. */
export function explainSkipped({ reason }: Pick<SkippedRow, 'reason'>): NotImported {
  const [first] = reason.split(',')
  if (reason.endsWith('never charged')) return { group: first.toLowerCase(), reason: first, detail: 'The bank says this charge didn’t go through, so no money moved.' }
  if (first === 'Pending') return { group: 'pending', reason: 'Pending', detail: 'It isn’t final yet. It will be in a later statement once it posts.' }
  if (first === 'Balance line') return { group: 'balance line', reason: 'Balance line', detail: 'This is a balance, not a transaction.' }
  if (reason === 'Zero amount') return { group: 'zero amount', reason, detail: 'No money moved.' }
  return { group: 'unreadable', reason: 'Couldn’t be read', detail: `${reason}. If this is a real transaction, check this line in the file.` }
}

/** "2 declined, 1 pending", most common first. */
export function countGroups(groups: string[]) {
  const counts = new Map<string, number>()
  for (const group of groups) counts.set(group, (counts.get(group) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([group, count]) => `${count} ${group}`).join(', ')
}

export type StatusEvidence = { type: 'opposite' | 'repeat'; date: string } | null

const DAY = 86_400_000
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY

/**
 * What the rest of the file says about a row whose status Wallet doesn't know, to help you decide:
 * the same amount going back the other way within 60 days, or the same charge again within a week
 * with an ordinary status. The nearest one, or null.
 */
export function statusEvidence(row: ParsedTransaction, rows: ParsedTransaction[]): StatusEvidence {
  const merchant = merchantKey(row.description)
  const related = rows
    .filter(other => other !== row && Math.round(other.amount * 100) === Math.round(row.amount * 100) && merchantKey(other.description) === merchant)
    .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))
  const opposite = related.find(other => other.direction !== row.direction && daysApart(other.date, row.date) <= 60)
  if (opposite) return { type: 'opposite', date: opposite.date }
  const repeat = related.find(other => other.direction === row.direction && !other.unknownStatus && daysApart(other.date, row.date) <= 7)
  return repeat ? { type: 'repeat', date: repeat.date } : null
}
