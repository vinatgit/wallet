import { applyChoice, choiceOf, isSpendingKind } from './categorize'
import { merchantKey, platformOf } from './similar'
import { bankCategoryNames } from './statement-import'
import type { TransactionData } from './wallet-data'

// How imports get their categories from your own past choices.
//
// Only rows whose category you chose yourself count as evidence. Rows the app filled in never
// do, or one early choice would repeat itself on every import and then outvote you.
//
// Each merchant can have two kinds of rule, tried in this order:
//   1. merchant + exact amount ("Costco $79.99"), once you've made that choice at least twice;
//   2. the merchant in general ("Costco"), from the rest of your choices for it.
// A rule fills a category in only when one choice has a clear majority. Mixed choices mean the
// row is left uncategorized: no answer is better than a wrong one.
//
// Payment apps (Venmo, Zelle, …) only ever get the first kind, and only up to an amount you
// set: "Venmo" alone says nothing about what a payment was for.

/** A choice needs at least this share of your choices to be filled in. */
export const MAJORITY = 0.75
/** An amount becomes its own rule once you've categorized it this many times. */
export const AMOUNT_RULE_MINIMUM = 2
/** Payment-app rows above this amount (in US dollars) are left for you, unless you change it. */
export const DEFAULT_PLATFORM_LIMIT = 100

/**
 * The starting limit in other home currencies: about $100, rounded to the nearest power of ten
 * (₹10,000, ¥10,000, €100), so it reads as a round number. From approximate exchange rates;
 * it is only a starting point you can change.
 */
const PLATFORM_LIMIT_POWERS: Record<string, number> = {
  USD: 2, EUR: 2, GBP: 2, CAD: 2, AUD: 2, NZD: 2, SGD: 2, CHF: 2,
  HKD: 3, CNY: 3, SEK: 3, NOK: 3, DKK: 3, PLN: 3, AED: 3, SAR: 3, ZAR: 3, BRL: 3, MXN: 3, MYR: 3,
  INR: 4, JPY: 4, THB: 4, PHP: 4, PKR: 4, BDT: 4, LKR: 4, NPR: 4,
  KRW: 5,
  IDR: 6,
}

export const defaultPlatformLimit = (currency: string) => 10 ** (PLATFORM_LIMIT_POWERS[currency] ?? 2)

type HistoryRow = Pick<TransactionData, 'description' | 'merchant' | 'kind' | 'categoryId' | 'amount' | 'direction' | 'manual' | 'bankCategory'>

export type Rule = {
  /** The category (or Transfer / Income) to fill in, or null when your choices are too mixed. */
  choice: string | null
  /** How many of your choices agree with the most common one, out of how many. */
  agree: number
  total: number
}

export type LearnedRules = {
  /** Merchant + direction + exact amount → rule. */
  amounts: Map<string, Rule>
  /** Merchant → rule, from the choices no amount rule accounts for. Never holds a payment app. */
  merchants: Map<string, Rule>
  /** The bank's category label → the category you move rows with that label into. */
  bankLabels: Map<string, Rule>
}

const bankLabelKey = (label: string) => label.trim().toLowerCase()
const amountKey = (merchant: string, row: { amount: number; direction: 'debit' | 'credit' }) => `${merchant}|${row.direction}|${Math.round(row.amount * 100)}`

/** The most common of some choices, as a rule: mixed unless it has a clear majority. */
function ruleFrom(choices: string[]): Rule {
  const counts = new Map<string, number>()
  for (const choice of choices) counts.set(choice, (counts.get(choice) ?? 0) + 1)
  let best: [string, number] = ['', 0]
  for (const entry of counts) if (entry[1] > best[1]) best = entry
  return { choice: best[1] / choices.length >= MAJORITY ? best[0] : null, agree: best[1], total: choices.length }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/** Works out the rules your own choices add up to. */
export function learnFromHistory(rows: HistoryRow[]): LearnedRules {
  const byMerchant = new Map<string, Array<{ choice: string; row: HistoryRow }>>()
  const byLabel = new Map<string, string[]>()
  for (const row of rows) {
    // An uncategorized row teaches nothing: it may simply have lost a deleted category.
    const choice = choiceOf(row)
    if (!row.manual || choice === '') continue
    if (row.bankCategory && isSpendingKind(row.kind)) push(byLabel, bankLabelKey(row.bankCategory), choice)
    const key = merchantKey(row.merchant || row.description)
    if (key) push(byMerchant, key, { choice, row })
  }

  const amounts = new Map<string, Rule>()
  const merchants = new Map<string, Rule>()
  for (const [key, choices] of byMerchant) {
    const byAmount = new Map<string, string[]>()
    for (const { choice, row } of choices) push(byAmount, amountKey(key, row), choice)
    // Choices an amount rule accounts for are left out of the merchant's general rule, so a
    // regular $79.99 membership charge doesn't blur what the rest of Costco is.
    const settled = new Set<string>()
    for (const [amount, amountChoices] of byAmount) {
      if (amountChoices.length < AMOUNT_RULE_MINIMUM) continue
      const rule = ruleFrom(amountChoices)
      amounts.set(amount, rule)
      if (rule.choice !== null) settled.add(amount)
    }
    if (platformOf(key)) continue
    const rest = choices.filter(({ row }) => !settled.has(amountKey(key, row))).map(({ choice }) => choice)
    if (rest.length) merchants.set(key, ruleFrom(rest))
  }

  const bankLabels = new Map<string, Rule>()
  for (const [label, choices] of byLabel) if (choices.length >= AMOUNT_RULE_MINIMUM) bankLabels.set(label, ruleFrom(choices))
  return { amounts, merchants, bankLabels }
}

/**
 * Where an imported row's category came from:
 * - amount, merchant, bank: one of your rules (see above; "bank" is a bank label you keep moving);
 * - mixed: your past choices for it disagree, so it is left uncategorized;
 * - large: a payment-app row above your limit, left for you to categorize.
 */
export type LearnedSource = 'amount' | 'merchant' | 'bank' | 'mixed' | 'large'

export type ResolvedRow = {
  kind: TransactionData['kind']
  categoryId: number | null
  source: LearnedSource | null
  /** The bank's own label, when it matched none of your categories. */
  bankLabel?: string
}

export type ResolveOptions = {
  /** Your categories: lower-cased name → id. Imports never create categories. */
  categoryIds: Map<string, number>
  /** Payment-app rows above this are left uncategorized. */
  platformLimit: number
}

type ImportRow = { description: string; amount: number; direction: 'debit' | 'credit'; kind: TransactionData['kind']; category: string }

/** The type and category a newly imported row gets. The import preview and the import itself both use this. */
export function resolveImportRow(row: ImportRow, rules: LearnedRules, { categoryIds, platformLimit }: ResolveOptions): ResolvedRow {
  const known = new Set(categoryIds.values())
  // A rule that points at a category you have since deleted no longer applies.
  const usable = (rule: Rule | undefined): rule is Rule => rule !== undefined && (rule.choice === null || !/^\d+$/.test(rule.choice) || known.has(Number(rule.choice)))
  const filled = (choice: string, source: LearnedSource): ResolvedRow => ({ ...applyChoice(row, choice), source })
  const untouched = (source: LearnedSource | null): ResolvedRow => ({ kind: row.kind, categoryId: null, source })

  const key = merchantKey(row.description)
  const amountRule = key ? rules.amounts.get(amountKey(key, row)) : undefined
  if (key && platformOf(row.description)) {
    if (row.amount > platformLimit) return untouched(isSpendingKind(row.kind) ? 'large' : null)
    if (usable(amountRule)) return amountRule.choice === null ? untouched('mixed') : filled(amountRule.choice, 'amount')
  } else if (key) {
    if (usable(amountRule) && amountRule.choice !== null) return filled(amountRule.choice, 'amount')
    const merchantRule = rules.merchants.get(key)
    if (usable(merchantRule)) return merchantRule.choice === null ? untouched('mixed') : filled(merchantRule.choice, 'merchant')
  }

  if (!row.category || !isSpendingKind(row.kind)) return untouched(null)
  // The bank's own category, when you have a category of the same name…
  const bank = bankCategoryNames(row.category)
  for (const name of bank.candidates) {
    const categoryId = categoryIds.get(name.toLowerCase())
    if (categoryId !== undefined) return { kind: row.kind, categoryId, source: null }
  }
  // …or the category you keep moving rows with that label into.
  const labelRule = rules.bankLabels.get(bankLabelKey(row.category))
  if (usable(labelRule) && labelRule.choice !== null) return { ...filled(labelRule.choice, 'bank'), bankLabel: bank.label || undefined }
  return { ...untouched(null), bankLabel: bank.label || undefined }
}
