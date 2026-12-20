import { applyChoice, choiceOf, isSpendingKind } from './categorize'
import { merchantKey, merchantLabel, platformOf } from './similar'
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
//
// Rules you set yourself in Category rules (a pinned category, or a rule turned off) come before
// all of this, and nothing learned ever changes them.

/** A choice needs at least this share of your choices to be filled in. */
export const MAJORITY = 0.75
/** An amount becomes its own rule once you've categorized it this many times. */
export const AMOUNT_RULE_MINIMUM = 2
/** Payment-app rows above this amount (in US dollars) are left for you, unless you change it. */
export const DEFAULT_PLATFORM_LIMIT = 100

/** The starting limit in your home currency: $100, or ₹10,000 for Indian rupees. */
const PLATFORM_LIMITS: Record<string, number> = { USD: 100, INR: 10_000 }

export const defaultPlatformLimit = (currency: string) => PLATFORM_LIMITS[currency] ?? DEFAULT_PLATFORM_LIMIT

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
/** The key of a merchant + direction + exact amount rule. A merchant rule's key is the merchant key itself. */
export const amountKey = (merchant: string, row: { amount: number; direction: 'debit' | 'credit' }) => `${merchant}|${row.direction}|${Math.round(row.amount * 100)}`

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
 * - large: a payment-app row above your limit, left for you to categorize;
 * - pinned / off: a rule you set yourself (see RuleEdit).
 */
export type LearnedSource = 'pinned' | 'amount' | 'merchant' | 'bank' | 'mixed' | 'large' | 'off'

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
  /** Rules you set yourself: rule key → choice, or null for a rule you turned off. */
  edits?: Map<string, string | null>
}

/** A rule you set yourself: always this category, or (choice null) never fill one in. */
export type RuleEdit = {
  merchant: string
  /** With an amount: money out or in. */
  direction: 'debit' | 'credit' | null
  /** The exact amount in cents, or null for the merchant in general. */
  amountCents: number | null
  choice: string | null
}

export const editKey = (edit: Pick<RuleEdit, 'merchant' | 'direction' | 'amountCents'>) =>
  edit.amountCents === null ? edit.merchant : `${edit.merchant}|${edit.direction ?? 'debit'}|${edit.amountCents}`

export const editsByKey = (edits: RuleEdit[]) => new Map(edits.map(edit => [editKey(edit), edit.choice]))

type ImportRow = { description: string; amount: number; direction: 'debit' | 'credit'; kind: TransactionData['kind']; category: string }

/** The type and category a newly imported row gets. The import preview and the import itself both use this. */
export function resolveImportRow(row: ImportRow, rules: LearnedRules, { categoryIds, platformLimit, edits = new Map() }: ResolveOptions): ResolvedRow {
  const known = new Set(categoryIds.values())
  // A rule that points at a category you have since deleted no longer applies.
  const exists = (choice: string) => !/^\d+$/.test(choice) || known.has(Number(choice))
  const usable = (rule: Rule | undefined): rule is Rule => rule !== undefined && (rule.choice === null || exists(rule.choice))
  const filled = (choice: string, source: LearnedSource): ResolvedRow => ({ ...applyChoice(row, choice), source })
  const untouched = (source: LearnedSource | null): ResolvedRow => ({ kind: row.kind, categoryId: null, source })

  const key = merchantKey(row.description)
  if (key) {
    // Your own rules first: the exact amount, then the merchant as a whole when you turned it off.
    const amountEdit = edits.get(amountKey(key, row))
    if (amountEdit === null) return untouched('off')
    if (amountEdit !== undefined && exists(amountEdit)) return filled(amountEdit, 'pinned')
    if (edits.get(key) === null) return untouched('off')
  }
  const amountRule = key ? rules.amounts.get(amountKey(key, row)) : undefined
  if (key && platformOf(row.description)) {
    if (row.amount > platformLimit) return untouched(isSpendingKind(row.kind) ? 'large' : null)
    if (usable(amountRule)) return amountRule.choice === null ? untouched('mixed') : filled(amountRule.choice, 'amount')
  } else if (key) {
    if (usable(amountRule) && amountRule.choice !== null) return filled(amountRule.choice, 'amount')
    const merchantEdit = edits.get(key)
    if (merchantEdit && exists(merchantEdit)) return filled(merchantEdit, 'pinned')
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

// ---------- The list in Category rules ----------

export type RuleStatus = 'pinned' | 'learned' | 'mixed' | 'off'

export type ListedRule = {
  key: string
  merchant: string
  /** A readable merchant name, from your transactions where possible. */
  label: string
  direction: 'debit' | 'credit' | null
  amountCents: number | null
  /** Venmo, Zelle and the like: only exact amounts apply. */
  platform: boolean
  status: RuleStatus
  /** The category this rule fills in (for a pin, yours); null when mixed or off. */
  choice: string | null
  /** What your choices add up to, when there are any. */
  learned: Rule | null
  /** A pin your more recent choices disagree with. */
  differs: boolean
}

const STATUS_ORDER: Record<RuleStatus, number> = { pinned: 0, learned: 1, mixed: 2, off: 3 }

/**
 * Every rule, highest priority first: the ones you set, then learned ones, then mixed and off.
 * `transactions` gives each merchant a readable name.
 */
export function listRules(rules: LearnedRules, edits: RuleEdit[], transactions: Array<Pick<TransactionData, 'description' | 'merchant'>>): ListedRule[] {
  const labels = new Map<string, string>()
  for (const t of transactions) {
    const key = merchantKey(t.merchant || t.description)
    if (key && !labels.has(key)) labels.set(key, merchantLabel(t.merchant || t.description))
  }
  const labelOf = (merchant: string) => labels.get(merchant) ?? merchantLabel(merchant)

  const listed = new Map<string, ListedRule>()
  const add = (key: string, merchant: string, direction: ListedRule['direction'], amountCents: number | null, learned: Rule | null) => {
    listed.set(key, {
      key, merchant, label: labelOf(merchant), direction, amountCents, platform: platformOf(merchant) !== null,
      status: learned?.choice ? 'learned' : 'mixed', choice: learned?.choice ?? null, learned, differs: false,
    })
  }
  for (const [key, rule] of rules.amounts) {
    const [merchant, direction, cents] = key.split('|')
    add(key, merchant, direction as 'debit' | 'credit', Number(cents), rule)
  }
  for (const [merchant, rule] of rules.merchants) add(merchant, merchant, null, null, rule)
  for (const edit of edits) {
    const key = editKey(edit)
    if (!listed.has(key)) add(key, edit.merchant, edit.amountCents === null ? null : edit.direction ?? 'debit', edit.amountCents, null)
    const rule = listed.get(key)!
    rule.status = edit.choice === null ? 'off' : 'pinned'
    rule.choice = edit.choice
    rule.differs = edit.choice !== null && rule.learned !== null && rule.learned.choice !== edit.choice
  }
  return [...listed.values()].sort((a, b) =>
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || (b.learned?.total ?? 0) - (a.learned?.total ?? 0)
    || a.label.localeCompare(b.label)
    || (a.amountCents ?? -1) - (b.amountCents ?? -1))
}

/** Transactions a rule covers: the same merchant, and the same amount and direction for an amount rule. */
export function matchesRule(rule: Pick<RuleEdit, 'merchant' | 'direction' | 'amountCents'>, t: Pick<TransactionData, 'description' | 'merchant' | 'amount' | 'direction'>) {
  if (merchantKey(t.merchant || t.description) !== rule.merchant) return false
  return rule.amountCents === null || (Math.round(t.amount * 100) === rule.amountCents && t.direction === (rule.direction ?? 'debit'))
}
