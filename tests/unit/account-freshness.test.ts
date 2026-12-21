import { describe, expect, it } from 'vitest'
import { accountFreshness, isOwnActivity, type FreshnessAccount, type FreshnessTransaction } from '@/lib/account-freshness'

const account = (id: number, extra: Partial<FreshnessAccount> = {}): FreshnessAccount => ({
  id, accountType: 'credit-card', closed: false, statementThrough: '', noActivityThrough: '', keepOpenUntil: '', ...extra,
})
const tx = (accountId: number, date: string, extra: Partial<FreshnessTransaction> = {}): FreshnessTransaction => ({
  accountId, date, kind: 'expense', direction: 'debit', amount: 10, description: 'SHOP', ...extra,
})

describe('accountFreshness', () => {
  it('flags an account more than 45 days behind your most up-to-date account', () => {
    const { reference, byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2026-11-05' }), account(3, { statementThrough: '2026-09-30' })],
      [tx(1, '2026-12-10'), tx(2, '2026-11-01'), tx(3, '2026-09-20')],
    )
    expect(reference).toBe('2026-12-15')
    expect(byAccount.get(1)).toMatchObject({ behind: false, daysBehind: 0 })
    // Statements close on different days, so 40 days apart is fine.
    expect(byAccount.get(2)).toMatchObject({ behind: false, daysBehind: 40 })
    expect(byAccount.get(3)).toMatchObject({ behind: true, daysBehind: 76, coveredThrough: '2026-09-30' })
  })

  it('counts a statement with no transactions, and "No new activity", as covered', () => {
    const { byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2026-12-01' }), account(3, { statementThrough: '2026-06-30', noActivityThrough: '2026-12-15' })],
      [tx(1, '2026-12-10'), tx(2, '2026-03-01'), tx(3, '2026-06-01')],
    )
    expect(byAccount.get(2)!.behind).toBe(false)
    expect(byAccount.get(3)).toMatchObject({ behind: false, coveredThrough: '2026-12-15' })
  })

  it('ignores closed accounts, both as the reference and for flags', () => {
    const { reference, byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-09-30' }), account(2, { closed: true, statementThrough: '2027-01-31' }), account(3, { closed: true, statementThrough: '2025-01-31' })],
      [],
    )
    expect(reference).toBe('2026-09-30')
    expect(byAccount.get(3)!.behind).toBe(false)
  })

  it('suggests closing an up-to-date account with no purchases for a year, and says what it still costs', () => {
    const accounts = [account(1, { statementThrough: '2026-12-15' }), account(2, { noActivityThrough: '2026-12-15' })]
    const transactions = [
      tx(1, '2026-12-10'),
      tx(2, '2025-01-10'),
      tx(2, '2026-01-20'),
      tx(2, '2026-03-01', { kind: 'fee', amount: 95, description: 'ANNUAL FEE' }),
      tx(2, '2026-03-20', { kind: 'transfer', direction: 'credit', amount: 95, description: 'PAYMENT THANK YOU' }),
    ]
    expect(accountFreshness(accounts, transactions).byAccount.get(2)).toMatchObject({ unused: false, lastActivity: '2026-01-20' })
    const later = [...transactions.slice(0, 2), ...transactions.slice(3)]
    expect(accountFreshness(accounts, later).byAccount.get(2)).toMatchObject({ unused: true, lastActivity: '2025-01-10', feesLastYear: 95 })
    // "Keep" holds the question back.
    accounts[1].keepOpenUntil = '2027-12-15'
    expect(accountFreshness(accounts, later).byAccount.get(2)!.unused).toBe(false)
  })

  it("doesn't call an account unused while it's behind, or before it has a year of history", () => {
    const { byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2025-06-30' }), account(3, { statementThrough: '2026-12-15' })],
      [tx(1, '2026-12-10'), tx(2, '2024-01-10'), tx(3, '2026-03-01', { kind: 'fee' })],
    )
    expect(byAccount.get(2)).toMatchObject({ behind: true, unused: false })
    expect(byAccount.get(3)!.unused).toBe(false)
  })
})

describe('isOwnActivity', () => {
  it('leaves out interest, fees, and card payments', () => {
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'income', description: 'INTEREST PAYMENT' }), 'savings')).toBe(false)
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'fee' }), 'checking')).toBe(false)
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'transfer' }), 'credit-card')).toBe(false)
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'transfer' }), 'savings')).toBe(true)
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'income', description: 'PAYROLL' }), 'checking')).toBe(true)
    expect(isOwnActivity(tx(1, '2026-01-01', { kind: 'refund' }), 'credit-card')).toBe(true)
  })
})
