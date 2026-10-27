import { choiceOf, isSpendingKind } from './categorize'
import { merchantKey } from './similar'
import type { TransactionData } from './wallet-data'

type HistoryRow = Pick<TransactionData, 'description' | 'merchant' | 'kind' | 'categoryId' | 'date' | 'manual' | 'bankCategory'>

export type LearnedChoices = {
  /** Merchant → the most recent category (or Transfer / Income) you chose by hand. */
  manual: Map<string, string>
  /** Merchant → the spending category used most often for it, however it was set. */
  common: Map<string, number>
  /** Bank category label → the category you most recently moved rows with that label into. */
  bankLabels: Map<string, string>
}

const bankLabelKey = (label: string) => label.trim().toLowerCase()

/** Builds per-merchant category memory from existing transactions. */
export function learnFromHistory(rows: HistoryRow[]): LearnedChoices {
  const manual = new Map<string, { choice: string; date: string }>()
  const counts = new Map<string, Map<number, number>>()
  const bankLabels = new Map<string, { choice: string; date: string }>()
  for (const t of rows) {
    // Bank label → your category, learned from rows you categorized by hand.
    if (t.manual && t.bankCategory && isSpendingKind(t.kind) && t.categoryId !== null) {
      const labelKey = bankLabelKey(t.bankCategory)
      const previous = bankLabels.get(labelKey)
      if (!previous || t.date >= previous.date) bankLabels.set(labelKey, { choice: String(t.categoryId), date: t.date })
    }
    const key = merchantKey(t.merchant || t.description)
    if (!key) continue
    // Only learn real choices: an uncategorized row may simply have lost a deleted category.
    const choice = choiceOf(t)
    if (t.manual && choice !== '') {
      const previous = manual.get(key)
      if (!previous || t.date >= previous.date) manual.set(key, { choice, date: t.date })
    }
    if (isSpendingKind(t.kind) && t.categoryId !== null) {
      const perCategory = counts.get(key) ?? new Map<number, number>()
      perCategory.set(t.categoryId, (perCategory.get(t.categoryId) ?? 0) + 1)
      counts.set(key, perCategory)
    }
  }
  const common = new Map<string, number>()
  for (const [key, perCategory] of counts) {
    let best: [number, number] | null = null
    for (const entry of perCategory) if (!best || entry[1] > best[1]) best = entry
    if (best) common.set(key, best[0])
  }
  return {
    manual: new Map([...manual].map(([key, value]) => [key, value.choice])),
    common,
    bankLabels: new Map([...bankLabels].map(([key, value]) => [key, value.choice])),
  }
}

export type LearnedSuggestion = { choice: string; source: 'manual' | 'bank' | 'history' }

/**
 * What a newly imported row should be categorized as, based on history, in order:
 * 1. your own past choice for this merchant;
 * 2. the category you've mapped this bank label to (by recategorizing rows that had it);
 * 3. if the bank gave no category, the merchant's most common category.
 * Returns null to keep the import's own result (a same-named category, or Uncategorized).
 */
export function suggestFromHistory(row: { description: string; kind: TransactionData['kind']; category: string }, learned: LearnedChoices): LearnedSuggestion | null {
  const key = merchantKey(row.description)
  const manualChoice = key ? learned.manual.get(key) : undefined
  if (manualChoice !== undefined) return { choice: manualChoice, source: 'manual' }
  if (row.category && isSpendingKind(row.kind)) {
    const mapped = learned.bankLabels.get(bankLabelKey(row.category))
    if (mapped !== undefined) return { choice: mapped, source: 'bank' }
  }
  if (!key) return null
  if (!row.category && isSpendingKind(row.kind)) {
    const common = learned.common.get(key)
    if (common !== undefined) return { choice: String(common), source: 'history' }
  }
  return null
}
