import { describe, expect, it, vi } from 'vitest'
import { isManual, loadWalletData, relationId } from '@/lib/wallet-data'

describe('relationId', () => {
  it('reads an id from a number, a string or a populated document', () => {
    expect(relationId(4)).toBe(4)
    expect(relationId('5')).toBe(5)
    expect(relationId({ id: 6, name: 'x' })).toBe(6)
    expect(relationId(null)).toBeNull()
    expect(relationId(undefined)).toBeNull()
    expect(relationId(true)).toBeNull()
  })
})

describe('isManual', () => {
  it('treats rows updated more than 5 seconds after they were created as edited by you', () => {
    expect(isManual({ createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:05Z' })).toBe(false)
    expect(isManual({ createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:06Z' })).toBe(true)
  })
})

describe('loadWalletData', () => {
  it('shapes Payload documents into the dashboard\'s plain data', async () => {
    const docs: Record<string, unknown[]> = {
      'financial-accounts': [
        { id: 1, nickname: 'Checking', institution: 'Bank', accountType: 'checking', lastFour: '1234', active: true },
        { id: 2, nickname: 'Old card', institution: 'Bank', accountType: 'credit-card', active: false },
      ],
      'expense-categories': [{ id: 3, name: 'Food', color: '#000' }],
      transactions: [
        {
          id: 10, date: '2026-01-02T12:00:00.000Z', description: 'CAFE', amount: 4, direction: 'debit', kind: 'expense',
          category: { id: 3 }, account: 1, statement: 20, createdAt: '2026-01-02T00:00:00Z', updatedAt: '2026-01-03T00:00:00Z', bankCategory: 'Dining',
        },
        { id: 11, date: '2026-01-03T12:00:00.000Z', description: 'PAY', amount: 9, direction: 'credit', kind: 'income', account: 1, createdAt: 'x', updatedAt: 'x' },
      ],
      statements: [{ id: 20, displayName: 'Jan', account: 1, periodStart: '2026-01-01T12:00:00Z', periodEnd: '2026-01-31T12:00:00Z', status: 'imported', importedCount: 2, createdAt: '2026-02-01' }],
      holdings: [{ id: 30, name: 'House', side: 'asset', holdingType: 'property', account: null, closed: null }],
      'holding-balances': [
        { holding: 30, year: 2025, value: 100, asOf: '2025-12-31T12:00:00Z' },
        { holding: { id: 99 }, year: 2025, value: 1, asOf: '2025-12-31' },
      ],
      'tax-returns': [{ id: 40, year: 2025, wages: 10, otherIncome: [{ label: 'Gift', amount: 5, id: 'a' }] }],
    }
    const payload = { find: vi.fn(async ({ collection }: { collection: string }) => ({ docs: docs[collection] })) }
    const data = await loadWalletData(payload as never)

    expect(data.accounts).toEqual([
      { id: 1, nickname: 'Checking', institution: 'Bank', accountType: 'checking', lastFour: '1234', transactionCount: 2, closed: false },
      { id: 2, nickname: 'Old card', institution: 'Bank', accountType: 'credit-card', lastFour: '', transactionCount: 0, closed: true },
    ])
    expect(data.categories).toEqual([{ id: 3, name: 'Food', color: '#000' }])
    expect(data.transactions[0]).toEqual({
      id: 10, date: '2026-01-02', description: 'CAFE', merchant: '', amount: 4, direction: 'debit', kind: 'expense',
      categoryId: 3, accountId: 1, statementId: 20, notes: '', manual: true, bankCategory: 'Dining',
    })
    expect(data.transactions[1]).toMatchObject({ categoryId: null, statementId: null, manual: false, bankCategory: '' })
    expect(data.statements).toEqual([
      { id: 20, displayName: 'Jan', accountId: 1, periodStart: '2026-01-01', periodEnd: '2026-01-31', status: 'imported', importedCount: 2, skippedCount: 0, createdAt: '2026-02-01' },
    ])
    expect(data.holdings).toEqual([
      { id: 30, name: 'House', side: 'asset', holdingType: 'property', institution: '', accountId: null, closed: false, balances: [{ year: 2025, value: 100, asOf: '2025-12-31' }] },
    ])
    expect(data.taxReturns).toEqual([
      { id: 40, year: 2025, wages: 10, interestIncome: 0, capitalGains: 0, taxPaid: 0, otherIncome: [{ label: 'Gift', amount: 5 }], notes: '' },
    ])
    // Everything is read in full, without access checks (the page has already checked the session).
    for (const [args] of payload.find.mock.calls) expect(args).toMatchObject({ depth: 0, overrideAccess: true })
  })
})
