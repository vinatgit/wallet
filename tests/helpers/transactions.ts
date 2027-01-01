import type { TransactionData } from '@/lib/wallet-data'

let nextId = 1

/** A transaction with sensible defaults; override only what a test cares about. */
export function transaction(overrides: Partial<TransactionData> = {}): TransactionData {
  return {
    id: nextId++,
    date: '2026-01-01',
    description: 'COFFEE SHOP',
    merchant: '',
    amount: 5,
    direction: 'debit',
    kind: 'expense',
    categoryId: null,
    accountId: 1,
    statementId: null,
    notes: '',
    manual: false,
    bankCategory: '',
    reimbursed: 0,
    countedIn: [],
    ...overrides,
  }
}
