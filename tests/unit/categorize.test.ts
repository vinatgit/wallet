import { describe, expect, it } from 'vitest'
import { applyChoice, choiceOf, isSpendingKind, isValidChoice, NON_SPENDING_CATEGORIES } from '@/lib/categorize'

describe('isSpendingKind', () => {
  it('counts expenses, fees and refunds as spending, not transfers or income', () => {
    expect(['expense', 'fee', 'refund', 'transfer', 'income'].map(kind => isSpendingKind(kind as never))).toEqual([true, true, true, false, false])
  })
})

describe('choiceOf', () => {
  it('shows transfers and income as their built-in categories, whatever category id they kept', () => {
    expect(choiceOf({ kind: 'transfer', categoryId: 7 })).toBe('kind:transfer')
    expect(choiceOf({ kind: 'income', categoryId: null })).toBe('kind:income')
  })

  it('shows spending as its category id, or "" when uncategorized', () => {
    expect(choiceOf({ kind: 'expense', categoryId: 7 })).toBe('7')
    expect(choiceOf({ kind: 'refund', categoryId: null })).toBe('')
  })

  it('round-trips with the non-spending category values', () => {
    for (const category of NON_SPENDING_CATEGORIES) expect(choiceOf({ kind: category.kind, categoryId: null })).toBe(category.value)
  })
})

describe('applyChoice', () => {
  it('turns any row into a transfer or income without a category', () => {
    expect(applyChoice({ kind: 'expense', direction: 'debit' }, 'kind:transfer')).toEqual({ kind: 'transfer', categoryId: null })
    expect(applyChoice({ kind: 'refund', direction: 'credit' }, 'kind:income')).toEqual({ kind: 'income', categoryId: null })
  })

  it('keeps a spending row\'s kind when it moves to another category', () => {
    expect(applyChoice({ kind: 'fee', direction: 'debit' }, '3')).toEqual({ kind: 'fee', categoryId: 3 })
    expect(applyChoice({ kind: 'refund', direction: 'credit' }, '')).toEqual({ kind: 'refund', categoryId: null })
  })

  it('makes a former transfer or income spending: money out a purchase, money in a credit', () => {
    expect(applyChoice({ kind: 'transfer', direction: 'debit' }, '4')).toEqual({ kind: 'expense', categoryId: 4 })
    expect(applyChoice({ kind: 'income', direction: 'credit' }, '4')).toEqual({ kind: 'refund', categoryId: 4 })
    expect(applyChoice({ kind: 'transfer', direction: 'credit' }, '')).toEqual({ kind: 'refund', categoryId: null })
  })
})

describe('isValidChoice', () => {
  it('accepts category ids, uncategorized and the built-in categories only', () => {
    expect(['', 'kind:transfer', 'kind:income', '12'].every(isValidChoice)).toBe(true)
    expect(['kind:expense', '-1', '1.5', 'abc', ' 1'].some(isValidChoice)).toBe(false)
  })
})
