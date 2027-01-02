import { asc, desc, eq, max } from 'drizzle-orm'
import { parseShares, type MonthShare } from './month-split'
import { admins, categoryRules, merchantGroups, expenseCategories, financialAccounts, holdingBalances, holdings, settings, statements, taxReturns, taxReturnsOtherIncome, transactions, type Database } from '@/db'
import { loadBanks, type BanksData } from './bank-sync'
import { defaultPlatformLimit, type RuleEdit } from './learning'
import { readStatusLabel, type StatusLabelData } from './status-labels'
import { KEPT_SEPARATE_PREFIX, type MerchantGroupEdit } from './merchant-groups'

// Plain, serializable shapes passed from the server page to the client dashboard.

export type Id = number

export type AccountData = {
  id: Id
  nickname: string
  institution: string
  accountType: 'checking' | 'savings' | 'credit-card' | 'cash' | 'brokerage'
  lastFour: string
  transactionCount: number
  /** Closed accounts are hidden from pickers and grouped separately; their history still counts. */
  closed: boolean
  /** YYYY-MM-DD: the end of the latest imported statement ('' if none). */
  statementThrough: string
  /** YYYY-MM-DD: you said there was no new activity up to this day ('' if never). */
  noActivityThrough: string
  /** Filled by a bank sync: 'on' while it works (statements can't be imported then), 'stopped' when its bank needs you. */
  sync?: 'on' | 'stopped'
  /** YYYY-MM-DD: how far the bank sync has brought it up to date. */
  syncedThrough?: string
}

export type CategoryData = { id: Id; name: string; color: string }

export type TransactionData = {
  id: Id
  /** YYYY-MM-DD */
  date: string
  description: string
  merchant: string
  amount: number
  direction: 'debit' | 'credit'
  kind: 'expense' | 'income' | 'transfer' | 'refund' | 'fee'
  categoryId: Id | null
  accountId: Id | null
  /** The statement import this row came from, if any. */
  statementId: Id | null
  notes: string
  /** You chose this row's category yourself, so imports can learn from it. */
  manual: boolean
  /** The category label from the bank's export, as imported ('' if none). */
  bankCategory: string
  /** How much of a purchase or fee was paid back to you (0 if none). */
  reimbursed: number
  /** The months a moved or split charge counts in (empty: the month it was paid). See src/lib/month-split.ts. */
  countedIn: MonthShare[]
  /** A bank sync brought it in, rather than a statement. */
  fromPlaid?: true
}

export type StatementData = {
  id: Id
  displayName: string
  accountId: Id | null
  periodStart: string
  periodEnd: string
  status: string
  importedCount: number
  skippedCount: number
  createdAt: string
}

export type HoldingSide = 'asset' | 'liability'
export type HoldingType =
  | 'checking' | 'savings' | 'cash' | 'brokerage' | 'retirement' | 'crypto' | 'property' | 'vehicle'
  | 'credit-card' | 'mortgage' | 'auto-loan' | 'student-loan' | 'personal-loan' | 'other'

/** Something you own or owe, with its value for each year. */
export type HoldingData = {
  id: Id
  name: string
  side: HoldingSide
  holdingType: HoldingType
  institution: string
  /** The imported bank or card account this tracks, if any. */
  accountId: Id | null
  closed: boolean
  /** One value per year, oldest first. */
  balances: Array<{ year: number; value: number; asOf: string }>
}

export type TaxReturnData = {
  id: Id
  year: number
  wages: number
  interestIncome: number
  /** Net gain, or a loss as a negative number. */
  capitalGains: number
  taxPaid: number
  otherIncome: Array<{ label: string; amount: number }>
  notes: string
}

export type WalletData = {
  accounts: AccountData[]
  categories: CategoryData[]
  transactions: TransactionData[]
  statements: StatementData[]
  holdings: HoldingData[]
  taxReturns: TaxReturnData[]
  settings: SettingsData
  /** The category rules you set yourself. */
  ruleEdits: RuleEdit[]
  /** Your yearly estimate of each card's benefits that never show on a statement, by account id (see src/lib/card-value.ts). */
  cardBenefits: Record<Id, number>
  /** Recurring charges you said "Got it" to, with the amount you saw in cents (see src/lib/recurring.ts). */
  reviewedCharges: Record<string, number>
  /** Your merchant groups, one row per bank name (see src/lib/merchant-groups.ts). */
  merchantGroups: MerchantGroupEdit[]
  /** Merchant group suggestions you chose to keep separate, by suggestionKey. */
  keptSeparate: string[]
  /** What you said banks' unfamiliar statuses mean (see src/lib/status-labels.ts). */
  statusLabels: StatusLabelData[]
  /** Rows you left out of an import, as "<account id>|<rowKey>", so they start left out next time too. */
  leftOutRows: string[]
  /** Banks connected through Plaid (see src/lib/bank-sync.ts). */
  banks: BanksData
}

export type SettingsData = {
  /** Venmo, Zelle and similar payments above this amount (in your home currency) are never categorized for you. */
  platformLimit: number
}

export const PLATFORM_LIMIT_KEY = 'platformLimit'

/** The settings key for a card's yearly benefits estimate. */
export const cardBenefitsKey = (accountId: Id) => `cardBenefits:${accountId}`

/** Your yearly benefits estimate for each card you gave one. */
export async function loadCardBenefits(db: Database): Promise<Record<Id, number>> {
  const benefits: Record<Id, number> = {}
  for (const row of await db.select().from(settings)) {
    const match = /^cardBenefits:(\d+)$/.exec(row.key)
    const value = Number(row.value)
    if (match && Number.isFinite(value) && value > 0) benefits[Number(match[1])] = value
  }
  return benefits
}

/** The recurring charges you said "Got it" to: item key → amount seen in cents (0 for a bill). */
export async function loadReviewedCharges(db: Database): Promise<Record<string, number>> {
  const reviewed: Record<string, number> = {}
  for (const row of await db.select().from(settings)) {
    if (!row.key.startsWith(REVIEWED_PREFIX)) continue
    const value = Number(row.value)
    if (Number.isInteger(value) && value >= 0) reviewed[row.key.slice(REVIEWED_PREFIX.length)] = value
  }
  return reviewed
}

/** The settings key prefix that remembers "Got it" on a recurring charge. */
export const REVIEWED_PREFIX = 'recurringReviewed:'

/** What you said banks' unfamiliar statuses mean. */
export async function loadStatusLabels(db: Database): Promise<StatusLabelData[]> {
  return (await db.select().from(settings)).map(readStatusLabel).filter(label => label !== null)
}

/** The settings key holding the rows (rowKey) you left out of an import. */
export const LEFT_OUT_PREFIX = 'importLeftOut:'
export const leftOutKey = (statementId: Id) => `${LEFT_OUT_PREFIX}${statementId}`

/** The settings key holding the reversed rows (rowKey) you imported anyway, so a re-check keeps them. */
export const KEPT_PREFIX = 'importKept:'
export const keptKey = (statementId: Id) => `${KEPT_PREFIX}${statementId}`

/** The rows you left out of each import (or, with KEPT_PREFIX, imported anyway), by statement id. */
export async function loadLeftOut(db: Database, prefix = LEFT_OUT_PREFIX): Promise<Map<Id, string[]>> {
  const leftOut = new Map<Id, string[]>()
  for (const row of await db.select().from(settings)) {
    if (row.key.startsWith(prefix)) leftOut.set(Number(row.key.slice(prefix.length)), JSON.parse(row.value) as string[])
  }
  return leftOut
}

/** The category rules you set yourself (pins and rules turned off). */
export async function loadRuleEdits(db: Database): Promise<RuleEdit[]> {
  return (await db.select().from(categoryRules)).map(row => ({ merchant: row.merchant, accountId: row.accountId, direction: row.direction, amountCents: row.amountCents, choice: row.choice }))
}

/** Your merchant groups, and the suggestions you chose to keep separate. */
export async function loadMerchantGroups(db: Database): Promise<{ merchantGroups: MerchantGroupEdit[]; keptSeparate: string[] }> {
  const [rows, settingRows] = await Promise.all([db.select().from(merchantGroups), db.select().from(settings)])
  return {
    merchantGroups: rows.map(row => ({ merchant: row.merchant, name: row.name })),
    keptSeparate: settingRows.filter(row => row.key.startsWith(KEPT_SEPARATE_PREFIX)).map(row => row.key.slice(KEPT_SEPARATE_PREFIX.length)),
  }
}

/** Your preferences, with defaults for anything you haven't set. */
export async function loadSettings(db: Database): Promise<SettingsData> {
  const saved = new Map((await db.select().from(settings)).map(row => [row.key, row.value]))
  const limit = Number(saved.get(PLATFORM_LIMIT_KEY) ?? NaN)
  if (Number.isFinite(limit) && limit >= 0) return { platformLimit: limit }
  // Not set yet: a round amount in your home currency.
  const [account] = await db.select({ currency: admins.currency }).from(admins).limit(1)
  return { platformLimit: defaultPlatformLimit(account?.currency ?? 'USD') }
}

const day = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '')

/** A transactions row in the shape the dashboard (and src/lib) work with. */
export function toTransactionData(row: typeof transactions.$inferSelect): TransactionData {
  return {
    id: row.id,
    date: day(row.date),
    description: row.description,
    merchant: row.merchant ?? '',
    amount: row.amount,
    direction: row.direction,
    kind: row.kind,
    categoryId: row.categoryId,
    accountId: row.accountId,
    statementId: row.statementId,
    notes: row.notes ?? '',
    manual: Boolean(row.handSet),
    bankCategory: row.bankCategory ?? '',
    reimbursed: row.reimbursed ?? 0,
    countedIn: parseShares(row.countedIn),
    ...(row.source === 'plaid' ? { fromPlaid: true as const } : {}),
  }
}

export async function loadWalletData(db: Database): Promise<WalletData> {
  const [accountRows, categoryRows, transactionRows, statementRows, holdingRows, balanceRows, taxReturnRows, otherIncomeRows, settingsData, ruleEdits, cardBenefits, reviewedCharges, groups, statusLabels, leftOut, { syncedThrough, ...banks }] = await Promise.all([
    db.select().from(financialAccounts).orderBy(asc(financialAccounts.nickname)),
    db.select().from(expenseCategories).orderBy(asc(expenseCategories.name)),
    db.select().from(transactions).orderBy(desc(transactions.date), desc(transactions.id)),
    db.select().from(statements).orderBy(desc(statements.createdAt)).limit(50),
    db.select().from(holdings).orderBy(asc(holdings.name)),
    db.select().from(holdingBalances).orderBy(asc(holdingBalances.year)),
    db.select().from(taxReturns).orderBy(desc(taxReturns.year)),
    db.select().from(taxReturnsOtherIncome).orderBy(asc(taxReturnsOtherIncome.order)),
    loadSettings(db),
    loadRuleEdits(db),
    loadCardBenefits(db),
    loadReviewedCharges(db),
    loadMerchantGroups(db),
    loadStatusLabels(db),
    loadLeftOut(db),
    loadBanks(db),
  ])
  const syncOf = new Map(banks.list.flatMap(bank => bank.accounts.map(account => [account.accountId, bank.status === 'active' ? 'on' as const : 'stopped' as const])))
  // Every imported statement counts here, not just the 50 latest listed above.
  const statementEnds = await db
    .select({ accountId: statements.accountId, periodEnd: max(statements.periodEnd) })
    .from(statements)
    .where(eq(statements.status, 'imported'))
    .groupBy(statements.accountId)
  const statementAccounts = await db.select({ id: statements.id, accountId: statements.accountId }).from(statements)
  const statementThrough = new Map(statementEnds.map(row => [row.accountId, day(row.periodEnd)]))

  const countByAccount = new Map<Id, number>()
  const transactionData: TransactionData[] = transactionRows.map(row => {
    countByAccount.set(row.accountId, (countByAccount.get(row.accountId) ?? 0) + 1)
    return toTransactionData(row)
  })

  return {
    accounts: accountRows.map(row => ({
      id: row.id,
      nickname: row.nickname,
      institution: row.institution,
      accountType: row.accountType,
      lastFour: row.lastFour ?? '',
      transactionCount: countByAccount.get(row.id) ?? 0,
      closed: row.active === false,
      statementThrough: statementThrough.get(row.id) ?? '',
      noActivityThrough: day(row.noActivityThrough),
      ...(syncOf.has(row.id) ? { sync: syncOf.get(row.id), syncedThrough: syncedThrough.get(row.id) ?? '' } : {}),
    })),
    categories: categoryRows.map(row => ({ id: row.id, name: row.name, color: row.color })),
    transactions: transactionData,
    statements: statementRows.map(row => ({
      id: row.id,
      displayName: row.displayName,
      accountId: row.accountId,
      periodStart: day(row.periodStart),
      periodEnd: day(row.periodEnd),
      status: row.status,
      importedCount: row.importedCount ?? 0,
      skippedCount: row.skippedCount ?? 0,
      createdAt: row.createdAt,
    })),
    holdings: holdingRows.map(row => ({
      id: row.id,
      name: row.name,
      side: row.side,
      holdingType: row.holdingType,
      institution: row.institution ?? '',
      accountId: row.accountId,
      closed: Boolean(row.closed),
      balances: balanceRows
        .filter(balance => balance.holdingId === row.id)
        .map(balance => ({ year: balance.year, value: balance.value, asOf: day(balance.asOf) })),
    })),
    taxReturns: taxReturnRows.map(row => ({
      id: row.id,
      year: row.year,
      wages: row.wages ?? 0,
      interestIncome: row.interestIncome ?? 0,
      capitalGains: row.capitalGains ?? 0,
      taxPaid: row.taxPaid ?? 0,
      otherIncome: otherIncomeRows.filter(item => item.parentId === row.id).map(item => ({ label: item.label, amount: item.amount })),
      notes: row.notes ?? '',
    })),
    settings: settingsData,
    ruleEdits,
    cardBenefits,
    reviewedCharges,
    ...groups,
    statusLabels,
    leftOutRows: statementAccounts.flatMap(row => (leftOut.get(row.id) ?? []).map(key => `${row.accountId}|${key}`)),
    banks,
  }
}
