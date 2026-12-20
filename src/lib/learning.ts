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
// When nothing is known about a merchant, the account is a last resort: if nearly all your
// choices for spending on one card agree (at least 90% of 5 or more), that category is used.
//
// Rules you set yourself in Category rules (a pinned category, or a rule turned off) come before
// all of this, and nothing learned ever changes them. They can be for every account or just one,
// and a rule for a whole account ("anything else on the Amex Gold") comes after merchant rules.

/** A choice needs at least this share of your choices to be filled in. */
export const MAJORITY = 0.75
/** An amount becomes its own rule once you've categorized it this many times. */
export const AMOUNT_RULE_MINIMUM = 2
/** An account's usual category needs this share of your choices on it… */
export const ACCOUNT_MAJORITY = 0.9
/** …out of at least this many. */
export const ACCOUNT_RULE_MINIMUM = 5
/** Only your most recent choices count, so a rule follows when your habits change: this many per merchant (and per merchant + amount, or bank label)… */
export const RECENT_CHOICES = 20
/** …and this many per account. */
export const RECENT_ACCOUNT_CHOICES = 50
/** Payment-app rows above this amount (in US dollars) are left for you, unless you change it. */
export const DEFAULT_PLATFORM_LIMIT = 100

/** The starting limit in your home currency: $100, or ₹10,000 for Indian rupees. */
const PLATFORM_LIMITS: Record<string, number> = { USD: 100, INR: 10_000 }

export const defaultPlatformLimit = (currency: string) => PLATFORM_LIMITS[currency] ?? DEFAULT_PLATFORM_LIMIT

type HistoryRow = Pick<TransactionData, 'description' | 'merchant' | 'kind' | 'categoryId' | 'amount' | 'direction' | 'manual' | 'bankCategory'> & { accountId?: number | null; date?: string }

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
  /** Account id → the spending category nearly all your choices on it agree on. */
  accounts: Map<number, Rule>
}

const bankLabelKey = (label: string) => label.trim().toLowerCase()
/** The key of a merchant + direction + exact amount rule. A merchant rule's key is the merchant key itself. */
export const amountKey = (merchant: string, row: { amount: number; direction: 'debit' | 'credit' }) => `${merchant}|${row.direction}|${Math.round(row.amount * 100)}`

/** The most common of some choices, as a rule: mixed unless it has a clear majority. */
function ruleFrom(choices: string[], majority = MAJORITY): Rule {
  const counts = new Map<string, number>()
  for (const choice of choices) counts.set(choice, (counts.get(choice) ?? 0) + 1)
  let best: [string, number] = ['', 0]
  for (const entry of counts) if (entry[1] > best[1]) best = entry
  return { choice: best[1] / choices.length >= majority ? best[0] : null, agree: best[1], total: choices.length }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const recent = <T>(choices: T[], count = RECENT_CHOICES) => choices.slice(0, count)

/** Works out the rules your own choices add up to, from your most recent choices. */
export function learnFromHistory(history: HistoryRow[]): LearnedRules {
  // Newest first, so each rule can keep just your latest choices. Rows without a date count as oldest.
  const rows = [...history].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  const byMerchant = new Map<string, Array<{ choice: string; row: HistoryRow }>>()
  const byLabel = new Map<string, string[]>()
  const byAccount = new Map<number, string[]>()
  for (const row of rows) {
    // An uncategorized row teaches nothing: it may simply have lost a deleted category.
    const choice = choiceOf(row)
    if (!row.manual || choice === '') continue
    if (row.bankCategory && isSpendingKind(row.kind)) push(byLabel, bankLabelKey(row.bankCategory), choice)
    if (row.accountId != null && isSpendingKind(row.kind)) push(byAccount, row.accountId, choice)
    const key = merchantKey(row.merchant || row.description)
    if (key) push(byMerchant, key, { choice, row })
  }

  const amounts = new Map<string, Rule>()
  const merchants = new Map<string, Rule>()
  for (const [key, choices] of byMerchant) {
    const byAmount = new Map<string, string[]>()
    for (const { choice, row } of choices) push(byAmount, amountKey(key, row), choice)
    for (const [amount, amountChoices] of byAmount) byAmount.set(amount, recent(amountChoices))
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
    const rest = recent(choices.filter(({ row }) => !settled.has(amountKey(key, row))).map(({ choice }) => choice))
    if (rest.length) merchants.set(key, ruleFrom(rest))
  }

  const bankLabels = new Map<string, Rule>()
  for (const [label, choices] of byLabel) if (choices.length >= AMOUNT_RULE_MINIMUM) bankLabels.set(label, ruleFrom(recent(choices)))
  const accounts = new Map<number, Rule>()
  for (const [accountId, choices] of byAccount) if (choices.length >= ACCOUNT_RULE_MINIMUM) accounts.set(accountId, ruleFrom(recent(choices, RECENT_ACCOUNT_CHOICES), ACCOUNT_MAJORITY))
  return { amounts, merchants, bankLabels, accounts }
}

/**
 * Where an imported row's category came from:
 * - amount, merchant, bank, account: one of your rules (see above; "bank" is a bank label you keep
 *   moving, "account" the usual category for the account);
 * - mixed: your past choices for it disagree, so it is left uncategorized;
 * - large: a payment-app row above your limit, left for you to categorize;
 * - pinned / off: a rule you set yourself (see RuleEdit).
 */
export type LearnedSource = 'pinned' | 'amount' | 'merchant' | 'bank' | 'account' | 'mixed' | 'large' | 'off'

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
  /** The merchant key, or '' for every merchant on an account (needs accountId). */
  merchant: string
  /** Only for transactions in this account, or null for every account. */
  accountId: number | null
  /** With an amount: money out or in. */
  direction: 'debit' | 'credit' | null
  /** The exact amount in cents, or null for the merchant in general. */
  amountCents: number | null
  choice: string | null
}

/** '*' stands for every merchant, for a rule that covers a whole account. */
const ANY_MERCHANT = '*'

const scoped = (accountId: number | null | undefined, key: string) => (accountId == null ? key : `@${accountId}|${key}`)

export const editKey = (edit: Pick<RuleEdit, 'merchant' | 'direction' | 'amountCents' | 'accountId'>) =>
  scoped(edit.accountId, edit.merchant === '' ? ANY_MERCHANT : edit.amountCents === null ? edit.merchant : `${edit.merchant}|${edit.direction ?? 'debit'}|${edit.amountCents}`)

export const editsByKey = (edits: RuleEdit[]) => new Map(edits.map(edit => [editKey(edit), edit.choice]))

type ImportRow = { description: string; amount: number; direction: 'debit' | 'credit'; kind: TransactionData['kind']; category: string; accountId?: number | null }

/** The type and category a newly imported row gets. The import preview and the import itself both use this. */
export function resolveImportRow(row: ImportRow, rules: LearnedRules, { categoryIds, platformLimit, edits = new Map() }: ResolveOptions): ResolvedRow {
  const known = new Set(categoryIds.values())
  // A rule that points at a category you have since deleted no longer applies.
  const exists = (choice: string) => !/^\d+$/.test(choice) || known.has(Number(choice))
  const usable = (rule: Rule | undefined): rule is Rule => rule !== undefined && (rule.choice === null || exists(rule.choice))
  const filled = (choice: string, source: LearnedSource): ResolvedRow => ({ ...applyChoice(row, choice), source })
  const untouched = (source: LearnedSource | null): ResolvedRow => ({ kind: row.kind, categoryId: null, source })

  const key = merchantKey(row.description)
  // Your rule for this account wins over the same rule for every account, and a rule for the
  // merchant's full key over one for its first word ("costco" also covers "costco gas").
  const keys = key ? [...new Set([key, key.split(' ')[0]])] : []
  const editFor = (keyOf: (merchant: string) => string) => {
    for (const merchant of keys) {
      const own = row.accountId == null ? undefined : edits.get(scoped(row.accountId, keyOf(merchant)))
      if (own !== undefined) return own
      const any = edits.get(keyOf(merchant))
      if (any !== undefined) return any
    }
    return undefined
  }
  const merchantEdit = key ? editFor(merchant => merchant) : undefined
  if (key) {
    // Your own rules first: the exact amount, then the merchant as a whole when you turned it off.
    const amountEdit = editFor(merchant => amountKey(merchant, row))
    if (amountEdit === null) return untouched('off')
    if (amountEdit !== undefined && exists(amountEdit)) return filled(amountEdit, 'pinned')
    if (merchantEdit === null) return untouched('off')
  }
  const amountRule = key ? rules.amounts.get(amountKey(key, row)) : undefined
  if (key && platformOf(row.description)) {
    if (row.amount > platformLimit) return untouched(isSpendingKind(row.kind) ? 'large' : null)
    if (usable(amountRule)) return amountRule.choice === null ? untouched('mixed') : filled(amountRule.choice, 'amount')
  } else if (key) {
    if (usable(amountRule) && amountRule.choice !== null) return filled(amountRule.choice, 'amount')
    if (merchantEdit && exists(merchantEdit)) return filled(merchantEdit, 'pinned')
    const merchantRule = rules.merchants.get(key)
    if (usable(merchantRule)) return merchantRule.choice === null ? untouched('mixed') : filled(merchantRule.choice, 'merchant')
  }

  if (!isSpendingKind(row.kind)) return untouched(null)
  // Payment apps never get a category from anything but their own rules.
  const byAccount = row.accountId != null && !(key && platformOf(row.description))
  // A category you set for everything else on this account…
  const accountEdit = byAccount ? edits.get(scoped(row.accountId, ANY_MERCHANT)) : undefined
  if (accountEdit && exists(accountEdit)) return filled(accountEdit, 'pinned')
  // …then the bank's own category, when you have a category of the same name…
  const bank = bankCategoryNames(row.category)
  const bankLabel = bank.label || undefined
  for (const name of bank.candidates) {
    const categoryId = categoryIds.get(name.toLowerCase())
    if (categoryId !== undefined) return { kind: row.kind, categoryId, source: null }
  }
  // …or the category you keep moving rows with that label into…
  const labelRule = row.category ? rules.bankLabels.get(bankLabelKey(row.category)) : undefined
  if (usable(labelRule) && labelRule.choice !== null) return { ...filled(labelRule.choice, 'bank'), bankLabel }
  // …and last, what nearly all your choices on this account agree on.
  const accountRule = byAccount && accountEdit !== null ? rules.accounts.get(row.accountId!) : undefined
  if (usable(accountRule) && accountRule.choice !== null) return { ...filled(accountRule.choice, 'account'), bankLabel }
  return { ...untouched(null), bankLabel }
}

// ---------- The list in Category rules ----------

export type RuleStatus = 'pinned' | 'learned' | 'mixed' | 'off'

export type ListedRule = {
  key: string
  /** The merchant key, or '' for a rule that covers everything else on an account. */
  merchant: string
  /** Only for this account, or null for every account. */
  accountId: number | null
  /** A readable merchant name (from your transactions where possible), or the account's name. */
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
 * `transactions` gives each merchant a readable name; `accountNames` names the accounts.
 */
export function listRules(rules: LearnedRules, edits: RuleEdit[], transactions: Array<Pick<TransactionData, 'description' | 'merchant'>>, accountNames: Map<number, string> = new Map()): ListedRule[] {
  const labels = new Map<string, string>()
  for (const t of transactions) {
    const key = merchantKey(t.merchant || t.description)
    if (key && !labels.has(key)) labels.set(key, merchantLabel(t.merchant || t.description))
  }
  const labelOf = (merchant: string, accountId: number | null) =>
    merchant === '' ? accountNames.get(accountId ?? -1) ?? 'An account' : labels.get(merchant) ?? merchantLabel(merchant)

  const listed = new Map<string, ListedRule>()
  const add = (key: string, merchant: string, accountId: number | null, direction: ListedRule['direction'], amountCents: number | null, learned: Rule | null) => {
    listed.set(key, {
      key, merchant, accountId, label: labelOf(merchant, accountId), direction, amountCents, platform: merchant !== '' && platformOf(merchant) !== null,
      status: learned?.choice ? 'learned' : 'mixed', choice: learned?.choice ?? null, learned, differs: false,
    })
  }
  for (const [key, rule] of rules.amounts) {
    const [merchant, direction, cents] = key.split('|')
    add(key, merchant, null, direction as 'debit' | 'credit', Number(cents), rule)
  }
  for (const [merchant, rule] of rules.merchants) add(merchant, merchant, null, null, null, rule)
  for (const [accountId, rule] of rules.accounts) add(editKey({ merchant: '', accountId, direction: null, amountCents: null }), '', accountId, null, null, rule)
  for (const edit of edits) {
    const key = editKey(edit)
    if (!listed.has(key)) add(key, edit.merchant, edit.accountId, edit.amountCents === null ? null : edit.direction ?? 'debit', edit.amountCents, null)
    const rule = listed.get(key)!
    rule.status = edit.choice === null ? 'off' : 'pinned'
    rule.choice = edit.choice
    rule.differs = edit.choice !== null && rule.learned !== null && rule.learned.choice !== edit.choice
  }
  // Within a status: merchant rules before whole-account ones, which only apply when nothing else does.
  return [...listed.values()].sort((a, b) =>
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || Number(a.merchant === '') - Number(b.merchant === '')
    || (b.learned?.total ?? 0) - (a.learned?.total ?? 0)
    || a.label.localeCompare(b.label)
    || (a.amountCents ?? -1) - (b.amountCents ?? -1))
}

/**
 * Transactions a rule covers: the same merchant (and the same amount and direction for an amount
 * rule), in the rule's account if it has one. A rule for everything else on an account covers the
 * uncategorized spending there, since it only ever fills in what nothing else does.
 */
export function matchesRule(
  rule: Pick<RuleEdit, 'merchant' | 'direction' | 'amountCents' | 'accountId'>,
  t: Pick<TransactionData, 'description' | 'merchant' | 'amount' | 'direction' | 'accountId' | 'kind' | 'categoryId'>,
) {
  if (rule.accountId !== null && t.accountId !== rule.accountId) return false
  if (rule.merchant === '') return isSpendingKind(t.kind) && t.categoryId === null
  const key = merchantKey(t.merchant || t.description)
  if (key !== rule.merchant && key.split(' ')[0] !== rule.merchant) return false
  return rule.amountCents === null || (Math.round(t.amount * 100) === rule.amountCents && t.direction === (rule.direction ?? 'debit'))
}
