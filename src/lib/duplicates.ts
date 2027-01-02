import { merchantKey, platformOf } from './similar'

// Finding the same transaction twice when it came from two places, a statement and a bank sync.
// The two often word it differently ("WHOLEFDS MKT 10245", "Whole Foods Market") and date it a day
// or two apart, so they are matched on amount and date: same direction, same cents, at most
// MATCH_DAYS apart. Each transaction matches at most one other, the closest first.

export const MATCH_DAYS = 2

export type MatchableRow = { dates: string[]; description: string; amount: number; direction: 'debit' | 'credit' }
/** `sure` when the merchant and the day agree too; otherwise it's worth a look. */
export type Match = { index: number; sure: boolean }

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
const amountKey = (row: MatchableRow) => `${row.direction}|${Math.round(row.amount * 100)}`

/** For each incoming row that matches an existing one: the index of that one. `dates` can hold both the day it was made and the day it posted. */
export function pairDuplicates(incoming: MatchableRow[], existing: MatchableRow[]): Map<number, Match> {
  const byAmount = new Map<string, number[]>()
  existing.forEach((row, index) => {
    const key = amountKey(row)
    byAmount.set(key, [...(byAmount.get(key) ?? []), index])
  })
  const candidates: Array<{ from: number; to: number; gap: number; sameMerchant: boolean }> = []
  incoming.forEach((row, from) => {
    for (const to of byAmount.get(amountKey(row)) ?? []) {
      const other = existing[to]
      const gap = Math.min(...row.dates.flatMap(a => other.dates.map(b => daysApart(a, b))))
      if (gap > MATCH_DAYS) continue
      const merchant = merchantKey(row.description)
      candidates.push({ from, to, gap, sameMerchant: merchant !== '' && merchant === merchantKey(other.description) })
    }
  })
  candidates.sort((a, b) => Number(b.sameMerchant) - Number(a.sameMerchant) || a.gap - b.gap || a.from - b.from || a.to - b.to)
  const matches = new Map<number, Match>()
  const taken = new Set<number>()
  for (const { from, to, gap, sameMerchant } of candidates) {
    if (matches.has(from) || taken.has(to)) continue
    taken.add(to)
    // "Venmo" alone doesn't say who was paid, so those are always worth a look.
    matches.set(from, { index: to, sure: sameMerchant && gap === 0 && platformOf(incoming[from].description) === null })
  }
  return matches
}
