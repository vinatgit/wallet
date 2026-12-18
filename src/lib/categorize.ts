import type { TransactionData } from './wallet-data'

type Kind = TransactionData['kind']

/**
 * Built-in categories for money that isn't spending. They're backed by the transaction's
 * type (kind) rather than a row in expense-categories, so they always exist and are never
 * counted in spending totals.
 */
export const NON_SPENDING_CATEGORIES = [
  { value: 'kind:transfer', kind: 'transfer', name: 'Transfer', color: '#7c8a8f' },
  { value: 'kind:income', kind: 'income', name: 'Income', color: '#3f7a6c' },
] as const

export const isSpendingKind = (kind: Kind) => kind === 'expense' || kind === 'fee' || kind === 'refund'

/** Only money you spent (a purchase or a fee) can be paid back to you. */
export const canReimburse = (t: { kind: Kind; direction: 'debit' | 'credit' }) => t.direction === 'debit' && (t.kind === 'expense' || t.kind === 'fee')

/** The part of a transaction that was paid back to you: never more than its amount, and 0 where it can't apply. */
export const reimbursedPart = (t: Pick<TransactionData, 'kind' | 'direction' | 'amount' | 'reimbursed'>) =>
  canReimburse(t) ? Math.min(Math.max(t.reimbursed, 0), t.amount) : 0

/** Contribution to spending: purchases and fees count up (less any reimbursement), refunds count down, transfers and income are excluded. */
export function spendValue(t: Pick<TransactionData, 'kind' | 'direction' | 'amount' | 'reimbursed'>) {
  if (!isSpendingKind(t.kind)) return 0
  return t.direction === 'debit' ? t.amount - reimbursedPart(t) : -t.amount
}

/** The category dropdown value for a transaction: a category id, '' (uncategorized), or 'kind:transfer' / 'kind:income'. */
export function choiceOf(t: { kind: Kind; categoryId: number | null }) {
  if (t.kind === 'transfer' || t.kind === 'income') return `kind:${t.kind}`
  return t.categoryId === null ? '' : String(t.categoryId)
}

/** What a transaction's type and category become when the user picks `choice` for it. */
export function applyChoice(t: { kind: Kind; direction: 'debit' | 'credit' }, choice: string): { kind: Kind; categoryId: number | null } {
  if (choice === 'kind:transfer') return { kind: 'transfer', categoryId: null }
  if (choice === 'kind:income') return { kind: 'income', categoryId: null }
  const categoryId = choice ? Number(choice) : null
  // A former transfer or income given a spending category becomes spending: money out is a purchase, money in a credit.
  const kind: Kind = isSpendingKind(t.kind) ? t.kind : t.direction === 'debit' ? 'expense' : 'refund'
  return { kind, categoryId }
}

export const isValidChoice = (choice: string) => choice === '' || choice === 'kind:transfer' || choice === 'kind:income' || /^\d+$/.test(choice)
