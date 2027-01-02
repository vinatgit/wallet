import { describe, expect, it } from 'vitest'
import { accountTypeOf, categoryLabel, toPlaidRow } from '@/lib/plaid-rows'

const t = (more: object) => ({ transaction_id: 't', account_id: 'a', amount: 10, date: '2026-12-30', name: 'Shop', pending: false, ...more })
const nobody = () => false

describe('Plaid transactions as rows', () => {
  it('uses the bank\'s own wording, and the purchase day for cards only', () => {
    const shop = t({ original_description: 'SHOP #12 SEATTLE', authorized_date: '2026-12-28' })
    expect(toPlaidRow(shop, 'credit-card', nobody)).toMatchObject({ description: 'SHOP #12 SEATTLE', date: '2026-12-28', posted: '2026-12-30', direction: 'debit', amount: 10 })
    expect(toPlaidRow(shop, 'checking', nobody)).toMatchObject({ date: '2026-12-30' })
  })

  it('tells spending, refunds, fees and your own money apart', () => {
    const kind = (more: object, type: 'credit-card' | 'checking' = 'credit-card') => toPlaidRow(t(more), type, nobody)?.kind
    expect(kind({})).toBe('expense')
    expect(kind({ amount: -10 })).toBe('refund')
    expect(kind({ name: 'Annual', personal_finance_category: { primary: 'BANK_FEES', detailed: 'BANK_FEES_OTHER_BANK_FEES' } })).toBe('fee')
    expect(kind({ name: 'CARD 4821', personal_finance_category: { primary: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' } }, 'checking')).toBe('transfer')
    expect(toPlaidRow(t({ amount: 0 }), 'checking', nobody)).toBeNull()
  })

  it('names Plaid\'s categories like a bank label, and drops its guesses', () => {
    expect(categoryLabel({ primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES', confidence_level: 'HIGH' })).toBe('Food and drink-Groceries')
    expect(categoryLabel({ primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_GROCERIES', confidence_level: 'LOW' })).toBe('')
  })

  it('leaves out accounts without everyday transactions', () => {
    expect(accountTypeOf({ type: 'credit', subtype: 'credit card' })).toBe('credit-card')
    expect(accountTypeOf({ type: 'depository', subtype: 'savings' })).toBe('savings')
    expect(accountTypeOf({ type: 'investment', subtype: '401k' })).toBeNull()
  })
})
