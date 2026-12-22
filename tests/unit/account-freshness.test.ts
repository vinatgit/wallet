import { describe, expect, it } from 'vitest'
import { accountFreshness, addDays, isOwnActivity, localToday, type FreshnessAccount, type FreshnessTransaction } from '@/lib/account-freshness'

const account = (id: number, extra: Partial<FreshnessAccount> = {}): FreshnessAccount => ({
  id, accountType: 'credit-card', closed: false, statementThrough: '', noActivityThrough: '', ...extra,
})
const tx = (accountId: number, date: string, extra: Partial<FreshnessTransaction> = {}): FreshnessTransaction => ({
  accountId, date, kind: 'expense', direction: 'debit', amount: 10, description: 'SHOP', ...extra,
})

const today = '2026-12-15'

describe('accountFreshness', () => {
  it('flags an account whose data ends more than 45 days before today', () => {
    const { byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2026-11-05' }), account(3, { statementThrough: '2026-09-30' })],
      [tx(1, '2026-12-10'), tx(2, '2026-11-01'), tx(3, '2026-09-20')],
      today,
    )
    expect(byAccount.get(1)).toMatchObject({ behind: false, daysBehind: 0 })
    // Statements close on different days, so 40 days apart is fine.
    expect(byAccount.get(2)).toMatchObject({ behind: false, daysBehind: 40 })
    expect(byAccount.get(3)).toMatchObject({ behind: true, daysBehind: 76, coveredThrough: '2026-09-30' })
  })

  it('counts a statement with no transactions, and "No new activity", as covered', () => {
    const { byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2026-12-01' }), account(3, { statementThrough: '2026-06-30', noActivityThrough: '2026-12-15' })],
      [tx(1, '2026-12-10'), tx(2, '2026-03-01'), tx(3, '2026-06-01')],
      today,
    )
    expect(byAccount.get(2)!.behind).toBe(false)
    expect(byAccount.get(3)).toMatchObject({ behind: false, coveredThrough: '2026-12-15' })
  })

  it('flags every old account at once, and importing one changes nothing for the others', () => {
    const accounts = [account(1, { statementThrough: '2026-09-30' }), account(2, { statementThrough: '2026-09-10' })]
    const before = accountFreshness(accounts, [], today).byAccount
    expect([before.get(1)!.behind, before.get(2)!.behind]).toEqual([true, true])
    accounts[0].statementThrough = '2026-12-14'
    const after = accountFreshness(accounts, [], today).byAccount
    expect(after.get(1)!.behind).toBe(false)
    expect(after.get(2)).toEqual(before.get(2))
  })

  it('keeps an account marked "No new activity" quiet for 45 days, whatever else you import', () => {
    const accounts = [account(1, { statementThrough: '2026-07-15', noActivityThrough: today }), account(2, { statementThrough: '2027-01-29' })]
    expect(accountFreshness(accounts, [], addDays(today, 45)).byAccount.get(1)!.behind).toBe(false)
    expect(accountFreshness(accounts, [], addDays(today, 46)).byAccount.get(1)!.behind).toBe(true)
  })

  it('never flags closed accounts or ones with no data', () => {
    const { byAccount } = accountFreshness([account(1, { closed: true, statementThrough: '2025-01-31' }), account(2)], [], today)
    expect(byAccount.get(1)!.behind).toBe(false)
    expect(byAccount.get(2)!.behind).toBe(false)
  })

  it('labels an account with no purchases for a year as unused, with what it still costs', () => {
    const accounts = [account(1, { statementThrough: '2026-12-15' }), account(2, { noActivityThrough: '2026-12-15' })]
    const transactions = [
      tx(1, '2026-12-10'),
      tx(2, '2025-01-10'),
      tx(2, '2026-01-20'),
      tx(2, '2026-03-01', { kind: 'fee', amount: 95, description: 'ANNUAL FEE' }),
      tx(2, '2026-03-20', { kind: 'transfer', direction: 'credit', amount: 95, description: 'PAYMENT THANK YOU' }),
    ]
    expect(accountFreshness(accounts, transactions, today).byAccount.get(2)).toMatchObject({ unused: false, lastActivity: '2026-01-20' })
    const later = [...transactions.slice(0, 2), ...transactions.slice(3)]
    expect(accountFreshness(accounts, later, today).byAccount.get(2)).toMatchObject({ unused: true, lastActivity: '2025-01-10', feesLastYear: 95 })
    // Unused is a label, not a reason to list it: the account isn't behind until its data is old.
    expect(accountFreshness(accounts, later, today).byAccount.get(2)!.behind).toBe(false)
    expect(accountFreshness(accounts, later, addDays(today, 46)).byAccount.get(2)).toMatchObject({ behind: true, unused: true })
  })

  it("doesn't count days with no data as unused, or an account before it has a year of history", () => {
    const { byAccount } = accountFreshness(
      [account(1, { statementThrough: '2026-12-15' }), account(2, { statementThrough: '2024-06-30' }), account(3, { statementThrough: '2026-12-15' })],
      [tx(1, '2026-12-10'), tx(2, '2024-01-10'), tx(3, '2026-03-01', { kind: 'fee' })],
      today,
    )
    expect(byAccount.get(2)).toMatchObject({ behind: true, unused: false })
    expect(byAccount.get(3)!.unused).toBe(false)
  })
})

describe('localToday', () => {
  it('is the date on this computer', () => {
    expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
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
