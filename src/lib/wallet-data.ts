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

export type LiabilityData = {
  id: Id
  nickname: string
  lender: string
  liabilityType: 'mortgage' | 'auto-loan' | 'student-loan' | 'personal-loan' | 'other'
  interestRate: number | null
  monthlyPayment: number | null
  status: 'active' | 'paid-off' | 'closed'
  /** All balance snapshots, oldest first. */
  snapshots: Array<{ date: string; balance: number }>
}

export type AssetSnapshotData = {
  id: Id
  name: string
  assetType: 'cash' | 'property' | 'retirement' | 'investment' | 'vehicle' | 'other'
  date: string
  value: number
}

export type IncomeTaxData = {
  id: Id
  description: string
  date: string
  recordType: 'employment-income' | 'interest' | 'dividend' | 'tax-withholding' | 'estimated-tax-payment' | 'other-income'
  amount: number
  taxWithheld: number
}

export type CapitalGainData = {
  id: Id
  assetName: string
  saleDate: string
  proceeds: number
  costBasis: number
  gainType: 'short-term' | 'long-term'
  taxPaid: number
}

export type WalletData = {
  accounts: AccountData[]
  categories: CategoryData[]
  transactions: TransactionData[]
  statements: StatementData[]
  liabilities: LiabilityData[]
  assetSnapshots: AssetSnapshotData[]
  incomeTax: IncomeTaxData[]
  capitalGains: CapitalGainData[]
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

  const [accounts, categories, transactions, statements, liabilities, liabilitySnapshots, assets, incomeTax, gains] = await Promise.all([
    payload.find({ collection: 'financial-accounts', sort: 'nickname', ...all }),
    payload.find({ collection: 'expense-categories', sort: 'name', ...all }),
    payload.find({ collection: 'transactions', sort: '-date', ...all }),
    payload.find({ collection: 'statements', sort: '-createdAt', limit: 50, depth: 0, overrideAccess: true }),
    payload.find({ collection: 'liability-accounts', sort: 'nickname', ...all }),
    payload.find({ collection: 'liability-snapshots', sort: 'snapshotDate', ...all }),
    payload.find({ collection: 'asset-snapshots', sort: 'snapshotDate', ...all }),
    payload.find({ collection: 'income-tax-records', sort: '-date', ...all }),
    payload.find({ collection: 'capital-gain-records', sort: '-saleDate', ...all }),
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
    liabilities: liabilities.docs.map(doc => ({
      id: doc.id,
      nickname: doc.nickname,
      lender: doc.lender,
      liabilityType: doc.liabilityType,
      interestRate: doc.interestRate ?? null,
      monthlyPayment: doc.monthlyPayment ?? null,
      status: doc.status,
      snapshots: liabilitySnapshots.docs
        .filter(snapshot => relationId(snapshot.liability) === doc.id)
        .map(snapshot => ({ date: day(snapshot.snapshotDate), balance: snapshot.remainingPrincipal })),
    })),
    assetSnapshots: assets.docs.map(doc => ({
      id: doc.id,
      name: doc.name,
      assetType: doc.assetType,
      date: day(doc.snapshotDate),
      value: doc.value,
    })),
    incomeTax: incomeTax.docs.map(doc => ({
      id: doc.id,
      description: doc.description,
      date: day(doc.date),
      recordType: doc.recordType,
      amount: doc.amount,
      taxWithheld: doc.taxWithheld ?? 0,
    })),
    capitalGains: gains.docs.map(doc => ({
      id: doc.id,
      assetName: doc.assetName,
      saleDate: day(doc.saleDate),
      proceeds: doc.proceeds,
      costBasis: doc.costBasis,
      gainType: doc.gainType,
      taxPaid: doc.taxPaid ?? 0,
    })),
  }
}
