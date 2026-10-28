import type { Payload } from 'payload'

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
  /** Edited after import (e.g. you changed its category), so it reflects your own choice. */
  manual: boolean
  /** The category label from the bank's export, as imported ('' if none). */
  bankCategory: string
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
}

/** A relationship field holds either an id or the populated document. */
export function relationId(value: unknown): Id | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value
  if (typeof value === 'string') return Number(value)
  if (typeof value === 'object' && 'id' in value) return Number((value as { id: unknown }).id)
  return null
}

/** The import never re-saves a row, so a later update means it was edited (e.g. recategorized). */
export const isManual = (doc: { createdAt: string; updatedAt: string }) => Date.parse(doc.updatedAt) - Date.parse(doc.createdAt) > 5000

const day = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '')

export async function loadWalletData(payload: Payload): Promise<WalletData> {
  const all = { depth: 0, pagination: false, overrideAccess: true } as const

  const [accounts, categories, transactions, statements, holdings, holdingBalances, taxReturns] = await Promise.all([
    payload.find({ collection: 'financial-accounts', sort: 'nickname', ...all }),
    payload.find({ collection: 'expense-categories', sort: 'name', ...all }),
    payload.find({ collection: 'transactions', sort: '-date', ...all }),
    payload.find({ collection: 'statements', sort: '-createdAt', limit: 50, depth: 0, overrideAccess: true }),
    payload.find({ collection: 'holdings', sort: 'name', ...all }),
    payload.find({ collection: 'holding-balances', sort: 'year', ...all }),
    payload.find({ collection: 'tax-returns', sort: '-year', ...all }),
  ])

  const countByAccount = new Map<Id, number>()
  const transactionData: TransactionData[] = transactions.docs.map(doc => {
    const accountId = relationId(doc.account)
    if (accountId !== null) countByAccount.set(accountId, (countByAccount.get(accountId) ?? 0) + 1)
    return {
      id: doc.id,
      date: day(doc.date),
      description: doc.description,
      merchant: doc.merchant ?? '',
      amount: doc.amount,
      direction: doc.direction,
      kind: doc.kind,
      categoryId: relationId(doc.category),
      accountId,
      statementId: relationId(doc.statement),
      notes: doc.notes ?? '',
      manual: isManual(doc),
      bankCategory: doc.bankCategory ?? '',
    }
  })

  return {
    accounts: accounts.docs.map(doc => ({
      id: doc.id,
      nickname: doc.nickname,
      institution: doc.institution,
      accountType: doc.accountType,
      lastFour: doc.lastFour ?? '',
      transactionCount: countByAccount.get(doc.id) ?? 0,
      closed: doc.active === false,
    })),
    categories: categories.docs.map(doc => ({ id: doc.id, name: doc.name, color: doc.color })),
    transactions: transactionData,
    statements: statements.docs.map(doc => ({
      id: doc.id,
      displayName: doc.displayName,
      accountId: relationId(doc.account),
      periodStart: day(doc.periodStart),
      periodEnd: day(doc.periodEnd),
      status: doc.status,
      importedCount: doc.importedCount ?? 0,
      skippedCount: doc.skippedCount ?? 0,
      createdAt: doc.createdAt,
    })),
    holdings: holdings.docs.map(doc => ({
      id: doc.id,
      name: doc.name,
      side: doc.side,
      holdingType: doc.holdingType,
      institution: doc.institution ?? '',
      accountId: relationId(doc.account),
      closed: Boolean(doc.closed),
      balances: holdingBalances.docs
        .filter(balance => relationId(balance.holding) === doc.id)
        .map(balance => ({ year: balance.year, value: balance.value, asOf: day(balance.asOf) })),
    })),
    taxReturns: taxReturns.docs.map(doc => ({
      id: doc.id,
      year: doc.year,
      wages: doc.wages ?? 0,
      interestIncome: doc.interestIncome ?? 0,
      capitalGains: doc.capitalGains ?? 0,
      taxPaid: doc.taxPaid ?? 0,
      otherIncome: (doc.otherIncome ?? []).map(item => ({ label: item.label, amount: item.amount })),
      notes: doc.notes ?? '',
    })),
  }
}
