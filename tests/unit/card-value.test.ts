import { describe, expect, it } from 'vitest'
import { cardValue, cardValues, cardVerdict, isFeesCategory } from '@/lib/card-value'
import type { AccountData, CategoryData, TransactionData } from '@/lib/wallet-data'

const FEES = 7
const DINING = 2
const FLIGHTS = 40
const GROCERIES = 3
const categories: CategoryData[] = [
  { id: FEES, name: 'Fees', color: '#000' },
  { id: DINING, name: 'Dining', color: '#000' },
  { id: FLIGHTS, name: 'Travel - flights', color: '#000' },
  { id: GROCERIES, name: 'Groceries', color: '#000' },
]
const CARD = 4

let nextId = 1
function t(date: string, description: string, amount: number, direction: 'debit' | 'credit', kind: TransactionData['kind'], categoryId: number | null, extra: Partial<TransactionData> = {}): TransactionData {
  return { id: nextId++, date, description, merchant: '', amount, direction, kind, categoryId, accountId: CARD, statementId: null, notes: '', manual: false, bankCategory: '', reimbursed: 0, ...extra }
}

const whole = (amount: number) => `$${Math.round(amount)}`

describe('isFeesCategory', () => {
  it('finds a fees category by its name', () => {
    expect(['Fees', 'Bank fees', 'Card fee', 'Coffee', 'Feeds'].map(isFeesCategory)).toEqual([true, true, true, false, false])
  })
})

describe('cardValue', () => {
  it('counts the annual fee and the credits filed under fees over the card’s latest 12 months', () => {
    const rows = [
      t('2025-04-18', 'RENEWAL MEMBERSHIP FEE', 325, 'debit', 'fee', FEES), // older than 12 months
      t('2026-01-07', 'AMEX Dining Credit', 10, 'credit', 'refund', FEES),
      t('2026-02-13', 'AMEX Dining Credit', 10, 'credit', 'refund', FEES),
      t('2026-03-01', 'Groceries', 80, 'debit', 'expense', GROCERIES),
      t('2026-04-17', 'RENEWAL MEMBERSHIP FEE', 325, 'debit', 'fee', FEES),
      t('2026-05-11', 'Interest Charge on Purchases', 9.94, 'debit', 'fee', null),
      t('2026-10-26', 'Groceries', 40, 'debit', 'expense', GROCERIES),
    ]
    const value = cardValue(CARD, rows, categories)!
    expect([value.from, value.to, value.months]).toEqual(['2025-10-27', '2026-10-26', 12])
    expect(value.fees.map(line => [line.description, line.amount])).toEqual([['RENEWAL MEMBERSHIP FEE', 325], ['Interest Charge on Purchases', 9.94]])
    expect([value.feeTotal, value.creditTotal, value.net]).toEqual([334.94, 20, 314.94])
    expect(cardVerdict(value, whole)).toEqual({ tone: 'cost', label: 'Net cost $315 a year' })
  })

  it('leaves out fees you filed in another category and subscriptions under fees, and their refunds', () => {
    const rows = [
      t('2026-02-25', 'MEM RWDS AIRLINE TAX OFFSET FEE', 7.2, 'debit', 'fee', FLIGHTS),
      t('2026-03-16', 'Amazon Prime        Amazon.com          WA', 14.99, 'debit', 'expense', FEES),
      t('2026-03-16', 'Amazon Prime        Amazon.com          WA', 7.5, 'credit', 'refund', FEES),
      t('2026-10-26', 'Gold Annual Subscription', 50, 'debit', 'expense', FEES),
      t('2026-10-28', 'LYFT   *CANCEL FEE', 7, 'debit', 'fee', null, { accountId: 99 }),
    ]
    const value = cardValue(CARD, rows, categories)!
    expect(value.fees.map(line => line.description)).toEqual(['Gold Annual Subscription'])
    expect(value.credits).toEqual([])
  })

  it('counts a yearly fee once when last year’s renewal posted a few days later and also falls inside the window', () => {
    const rows = [t('2025-10-28', 'GOLD ANNUAL SUBSCRIPTIO', 50, 'debit', 'fee', FEES), t('2026-10-26', 'Gold Annual Subscription', 50, 'debit', 'fee', FEES)]
    const value = cardValue(CARD, rows, categories)!
    expect(value.fees.map(line => line.date)).toEqual(['2026-10-26'])
  })

  it('cancels a fee and a credit of the same amount within 60 days', () => {
    const rows = [
      t('2026-05-05', 'LATE FEE', 29, 'debit', 'fee', FEES),
      t('2026-05-05', 'CR ADJ FOR LATE FEE', 29, 'credit', 'refund', FEES),
      t('2026-05-19', 'DR ADJ REDIST PURCH PRIN', 156.82, 'debit', 'fee', FEES),
      t('2026-05-19', 'ADJ REDIST CASH ADV BAL', 156.82, 'credit', 'refund', FEES),
      t('2026-08-01', 'YOUR CASH REWARD/REFUND IS', 29, 'credit', 'refund', FEES), // same amount, but months later
    ]
    const value = cardValue(CARD, rows, categories)!
    expect(value.reversed.map(line => line.description)).toEqual(['LATE FEE', 'CR ADJ FOR LATE FEE', 'DR ADJ REDIST PURCH PRIN', 'ADJ REDIST CASH ADV BAL'])
    expect([value.feeTotal, value.creditTotal, value.net]).toEqual([0, 29, -29])
  })

  it('lists card credits filed in their own category without counting them', () => {
    const rows = [
      t('2026-03-20', 'AMEX RESY CREDIT', 50, 'credit', 'refund', DINING),
      t('2026-04-01', 'RETURN: SHOES', 60, 'credit', 'refund', GROCERIES),
      t('2026-04-05', 'BILTPROTECT RENT ACH CREDIT', 3000, 'credit', 'refund', GROCERIES),
      t('2026-04-17', 'Annual fee', 95, 'debit', 'fee', FEES),
    ]
    const value = cardValue(CARD, rows, categories)!
    expect(value.otherCredits.map(line => [line.description, line.categoryId])).toEqual([['AMEX RESY CREDIT', DINING]])
    expect(value.net).toBe(95)
  })

  it('takes your benefits estimate off the net cost only', () => {
    const rows = [t('2025-06-01', 'Groceries', 10, 'debit', 'expense', GROCERIES), t('2026-03-19', 'Annual fee', 495, 'debit', 'fee', FEES), t('2026-10-01', 'Groceries', 10, 'debit', 'expense', GROCERIES)]
    const value = cardValue(CARD, rows, categories, 800)!
    expect([value.feeTotal, value.benefits, value.net]).toEqual([495, 800, -305])
    expect(cardVerdict(value, whole)).toEqual({ tone: 'ahead', label: 'Ahead by $305 a year' })
  })

  it('counts only the part of a fee nobody paid you back', () => {
    const value = cardValue(CARD, [t('2026-03-19', 'Annual fee', 495, 'debit', 'fee', FEES, { reimbursed: 200 })], categories)!
    expect(value.feeTotal).toBe(295)
  })

  it('says how many months a newer card covers', () => {
    const rows = [t('2026-08-31', 'ANNUAL FEE', 95, 'debit', 'fee', FEES), t('2026-10-20', 'Groceries', 10, 'debit', 'expense', GROCERIES)]
    const value = cardValue(CARD, rows, categories)!
    expect(value.months).toBe(3)
    expect(cardVerdict(value, whole).label).toBe('Net cost $95 in 3 months')
  })

  it('returns null for a card with no transactions', () => {
    expect(cardValue(CARD, [], categories)).toBeNull()
  })
})

describe('cardVerdict', () => {
  it('says when there is nothing to judge, or it breaks even', () => {
    expect(cardVerdict({ net: 0, feeTotal: 0, creditTotal: 0, benefits: 0, months: 12 }, whole)).toEqual({ tone: 'none', label: 'No fees or credits found' })
    expect(cardVerdict({ net: 0.4, feeTotal: 95, creditTotal: 94.6, benefits: 0, months: 12 }, whole)).toEqual({ tone: 'even', label: 'Breaks even' })
  })
})

describe('cardValues', () => {
  it('covers open credit cards with transactions, most expensive first and cards with nothing found last', () => {
    const account = (id: number, accountType: AccountData['accountType'], closed = false): AccountData => ({ id, nickname: `A${id}`, institution: '', accountType, lastFour: '', transactionCount: 0, closed, statementThrough: '', noActivityThrough: '', keepOpenUntil: '' })
    const accounts = [account(1, 'credit-card'), account(2, 'credit-card'), account(3, 'checking'), account(4, 'credit-card', true), account(5, 'credit-card')]
    const rows = [
      t('2026-03-01', 'Annual fee', 95, 'debit', 'fee', FEES, { accountId: 1 }),
      t('2026-03-01', 'Annual fee', 495, 'debit', 'fee', FEES, { accountId: 2 }),
      t('2026-03-01', 'MONTHLY SERVICE FEE', 15, 'debit', 'fee', FEES, { accountId: 3 }),
      t('2026-03-01', 'Annual fee', 250, 'debit', 'fee', FEES, { accountId: 4 }),
      t('2026-03-01', 'Groceries', 20, 'debit', 'expense', GROCERIES, { accountId: 5 }), // nothing found: last
    ]
    expect(cardValues(accounts, rows, categories, { 2: 100 }).map(value => [value.accountId, value.net])).toEqual([[2, 395], [1, 95], [5, 0]])
  })
})
