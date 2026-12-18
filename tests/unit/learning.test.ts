import { describe, expect, it } from 'vitest'
import { learnFromHistory, suggestFromHistory } from '@/lib/learning'
import { transaction } from '../helpers/transactions'

describe('learnFromHistory', () => {
  it('remembers the most recent category you picked by hand for each merchant', () => {
    const learned = learnFromHistory([
      transaction({ description: 'BLUE BOTTLE #1', categoryId: 1, manual: true, date: '2026-01-01' }),
      transaction({ description: 'BLUE BOTTLE #2', categoryId: 2, manual: true, date: '2026-03-01' }),
      transaction({ description: 'BLUE BOTTLE #3', categoryId: 3, manual: true, date: '2026-02-01' }),
    ])
    expect(learned.manual.get('blue bottle')).toBe('2')
  })

  it('remembers Transfer and Income choices too, but not rows left uncategorized', () => {
    const learned = learnFromHistory([
      transaction({ description: 'VENMO', kind: 'transfer', manual: true }),
      transaction({ description: 'SIDE GIG LLC', kind: 'income', direction: 'credit', manual: true }),
      transaction({ description: 'MYSTERY SHOP', categoryId: null, manual: true }),
    ])
    expect(Object.fromEntries(learned.manual)).toEqual({ venmo: 'kind:transfer', 'side gig': 'kind:income' })
  })

  it('counts the most common spending category per merchant, however it was set', () => {
    const learned = learnFromHistory([
      transaction({ description: 'SAFEWAY 1', categoryId: 5 }),
      transaction({ description: 'SAFEWAY 2', categoryId: 6 }),
      transaction({ description: 'SAFEWAY 3', categoryId: 6 }),
      transaction({ description: 'SAFEWAY 4', kind: 'transfer', categoryId: 7 }),
    ])
    expect(learned.common.get('safeway')).toBe(6)
    expect(learned.manual.size).toBe(0)
  })

  it('maps a bank label to the category you last moved rows with that label into', () => {
    const learned = learnFromHistory([
      transaction({ description: 'A', bankCategory: 'Food & Drink', categoryId: 1, manual: true, date: '2026-01-01' }),
      transaction({ description: 'B', bankCategory: ' food & drink ', categoryId: 2, manual: true, date: '2026-02-01' }),
      // Not chosen by hand, so it says nothing about how you see this label.
      transaction({ description: 'C', bankCategory: 'Food & Drink', categoryId: 3, manual: false, date: '2026-03-01' }),
    ])
    expect(Object.fromEntries(learned.bankLabels)).toEqual({ 'food & drink': '2' })
  })
})

describe('suggestFromHistory', () => {
  const learned = learnFromHistory([
    transaction({ description: 'BLUE BOTTLE', categoryId: 1, manual: true }),
    transaction({ description: 'SAFEWAY', categoryId: 2 }),
    transaction({ description: 'X', bankCategory: 'Groceries', categoryId: 3, manual: true }),
  ])

  it('prefers your own past choice for the merchant', () => {
    expect(suggestFromHistory({ description: 'BLUE BOTTLE #9', kind: 'expense', category: 'Groceries' }, learned)).toEqual({ choice: '1', source: 'manual' })
  })

  it('then the category you mapped the bank label to', () => {
    expect(suggestFromHistory({ description: 'SAFEWAY #3', kind: 'expense', category: 'groceries' }, learned)).toEqual({ choice: '3', source: 'bank' })
  })

  it('then, if the bank gave no category, the merchant\'s most common category', () => {
    expect(suggestFromHistory({ description: 'SAFEWAY #3', kind: 'expense', category: '' }, learned)).toEqual({ choice: '2', source: 'history' })
  })

  it('keeps the import\'s own result otherwise', () => {
    expect(suggestFromHistory({ description: 'SAFEWAY #3', kind: 'expense', category: 'Shopping' }, learned)).toBeNull()
    expect(suggestFromHistory({ description: 'NEW PLACE', kind: 'expense', category: '' }, learned)).toBeNull()
    expect(suggestFromHistory({ description: '#123', kind: 'expense', category: '' }, learned)).toBeNull()
  })

  it('does not apply spending history to transfers and income', () => {
    expect(suggestFromHistory({ description: 'SAFEWAY', kind: 'transfer', category: 'Groceries' }, learned)).toBeNull()
  })
})
