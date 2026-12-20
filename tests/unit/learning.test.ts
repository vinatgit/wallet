import { describe, expect, it } from 'vitest'
import { DEFAULT_PLATFORM_LIMIT, defaultPlatformLimit, learnFromHistory, resolveImportRow } from '@/lib/learning'
import type { TransactionData } from '@/lib/wallet-data'
import { transaction } from '../helpers/transactions'

/** A row whose category you chose yourself. */
const chosen = (description: string, categoryId: number | null, overrides: Partial<TransactionData> = {}) =>
  transaction({ description, categoryId, manual: true, ...overrides })

/** `count` rows like `chosen`, with different amounts so no amount rule forms. */
const several = (count: number, description: string, categoryId: number) =>
  Array.from({ length: count }, (_, index) => chosen(description, categoryId, { amount: 10 + index }))

const categoryIds = new Map([['groceries', 1], ['dining', 2], ['membership', 3], ['utilities', 4], ['household', 5]])
const options = { categoryIds, platformLimit: DEFAULT_PLATFORM_LIMIT }
const VENMO = 'VENMO            PAYMENT    1047200257360   WEB ID: 3264681992'

const row = (description: string, amount = 20, overrides: Partial<{ direction: 'debit' | 'credit'; kind: TransactionData['kind']; category: string }> = {}) =>
  ({ description, amount, direction: 'debit' as const, kind: 'expense' as const, category: '', ...overrides })

describe('learnFromHistory', () => {
  it('learns only from rows whose category you chose yourself', () => {
    const rules = learnFromHistory([
      chosen('SAFEWAY 1', 1),
      // Filled in by an import: says nothing about what you think.
      ...Array.from({ length: 5 }, () => transaction({ description: 'SAFEWAY', categoryId: 2 })),
      // Chosen, then left uncategorized.
      chosen('MYSTERY SHOP', null),
    ])
    expect(Object.fromEntries(rules.merchants)).toEqual({ safeway: { choice: '1', agree: 1, total: 1 } })
  })

  it('fills in the most common choice for a merchant when at least three in four agree', () => {
    const rules = learnFromHistory([...several(3, 'SAFEWAY', 1), chosen('SAFEWAY', 2, { amount: 99 }), ...several(3, 'CORNER SHOP', 1), ...several(2, 'CORNER SHOP', 2)])
    expect(rules.merchants.get('safeway')).toEqual({ choice: '1', agree: 3, total: 4 })
    expect(rules.merchants.get('corner shop')).toEqual({ choice: null, agree: 3, total: 5 })
  })

  it('remembers Transfer and Income choices too', () => {
    const rules = learnFromHistory([
      transaction({ description: 'BROKERAGE MOVE', kind: 'transfer', manual: true }),
      transaction({ description: 'SIDE GIG LLC', kind: 'income', direction: 'credit', manual: true }),
    ])
    expect(rules.merchants.get('brokerage move')?.choice).toBe('kind:transfer')
    expect(rules.merchants.get('side gig')?.choice).toBe('kind:income')
  })

  it('gives an amount you categorized twice its own rule, apart from the rest of the merchant', () => {
    const rules = learnFromHistory([
      ...Array.from({ length: 10 }, () => chosen('COSTCO WHSE #1', 3, { amount: 79.99 })),
      ...several(6, 'COSTCO WHSE #2', 1),
      // Seen once: not a rule of its own yet.
      chosen('COSTCO WHSE #3', 1, { amount: 250 }),
    ])
    expect(rules.amounts.get('costco whse|debit|7999')).toEqual({ choice: '3', agree: 10, total: 10 })
    expect(rules.amounts.has('costco whse|debit|25000')).toBe(false)
    // Without the $79.99 rows, Costco is plainly Groceries.
    expect(rules.merchants.get('costco whse')).toEqual({ choice: '1', agree: 7, total: 7 })
  })

  it('keeps an amount with mixed choices in the merchant\'s general count', () => {
    const rules = learnFromHistory([chosen('SAFEWAY', 1, { amount: 50 }), chosen('SAFEWAY', 2, { amount: 50 })])
    expect(rules.amounts.get('safeway|debit|5000')?.choice).toBeNull()
    expect(rules.merchants.get('safeway')).toEqual({ choice: null, agree: 1, total: 2 })
  })

  it('never gives a payment app a general rule', () => {
    const rules = learnFromHistory([chosen(VENMO, 4, { amount: 72 }), chosen(VENMO, 4, { amount: 72 }), chosen(VENMO, 2, { amount: 31 }), chosen('ZELLE PAYMENT TO SAM', 2), chosen('Cash App*Lunch', 2)])
    expect([...rules.merchants.keys()]).toEqual([])
    expect([...rules.amounts.keys()]).toEqual(['venmo|debit|7200'])
  })

  it('maps a bank label to the category you move its rows into, once you have done so twice', () => {
    const rules = learnFromHistory([
      chosen('A', 2, { bankCategory: 'Food & Drink' }),
      chosen('B', 2, { bankCategory: ' food & drink ' }),
      transaction({ description: 'C', bankCategory: 'Food & Drink', categoryId: 1 }),
      chosen('D', 5, { bankCategory: 'Shopping' }),
    ])
    expect(Object.fromEntries(rules.bankLabels)).toEqual({ 'food & drink': { choice: '2', agree: 2, total: 2 } })
  })
})

describe('defaultPlatformLimit', () => {
  it('is about $100 in your home currency, rounded to a power of ten', () => {
    expect(['USD', 'EUR', 'INR', 'JPY', 'KRW', 'HKD', 'XYZ'].map(defaultPlatformLimit)).toEqual([100, 100, 10_000, 10_000, 100_000, 1000, 100])
  })
})

describe('resolveImportRow', () => {
  const rules = learnFromHistory([
    ...several(3, 'SAFEWAY', 1),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    ...several(4, 'COSTCO WHSE', 1),
    chosen('CORNER SHOP', 1),
    chosen('CORNER SHOP', 2),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 2, { amount: 14 }),
    chosen(VENMO, 1, { amount: 200 }),
    chosen(VENMO, 2, { amount: 200 }),
    chosen(VENMO, 4, { amount: 300 }),
    chosen(VENMO, 4, { amount: 300 }),
    chosen('X', 5, { bankCategory: 'Shopping' }),
    chosen('Y', 5, { bankCategory: 'Shopping' }),
    chosen('OLD PLACE', 77),
  ])
  const resolve = (...args: Parameters<typeof row>) => resolveImportRow(row(...args), rules, options)

  it('uses your usual category for a merchant', () => {
    expect(resolve('SAFEWAY #3')).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
  })

  it('prefers the rule for the exact amount', () => {
    expect(resolve('COSTCO WHSE #9', 79.99)).toEqual({ kind: 'expense', categoryId: 3, source: 'amount' })
    expect(resolve('COSTCO WHSE #9', 84.99)).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    // Money coming back is not the same charge.
    expect(resolve('COSTCO WHSE #9', 79.99, { direction: 'credit', kind: 'refund' })).toEqual({ kind: 'refund', categoryId: 1, source: 'merchant' })
  })

  it('leaves a merchant uncategorized when your choices for it are mixed, whatever the bank says', () => {
    expect(resolve('CORNER SHOP', 20, { category: 'Groceries' })).toEqual({ kind: 'expense', categoryId: null, source: 'mixed' })
  })

  it('categorizes a payment-app row only by an amount you have categorized twice', () => {
    expect(resolve(VENMO, 72)).toEqual({ kind: 'expense', categoryId: 4, source: 'amount' })
    // Chosen once, never chosen, and (with a higher limit) chosen two different ways.
    expect(resolve(VENMO, 14)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolve(VENMO, 60)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolveImportRow(row(VENMO, 200), rules, { categoryIds, platformLimit: 500 })).toEqual({ kind: 'expense', categoryId: null, source: 'mixed' })
  })

  it('leaves payment-app rows above your limit alone, even with a rule for the amount', () => {
    expect(resolve(VENMO, 300)).toEqual({ kind: 'expense', categoryId: null, source: 'large' })
    expect(resolveImportRow(row(VENMO, 300), rules, { categoryIds, platformLimit: 300 })).toEqual({ kind: 'expense', categoryId: 4, source: 'amount' })
    // The limit is for payment apps only.
    expect(resolve('SAFEWAY', 900)).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    // A transfer the statement itself recognized stays one, with no note.
    expect(resolve('ZELLE PAYMENT TO JANE TESTER', 900, { kind: 'transfer' })).toEqual({ kind: 'transfer', categoryId: null, source: null })
  })

  it('then uses the bank\'s category when you have one of the same name', () => {
    expect(resolve('NEW PLACE', 20, { category: 'Merchandise & Supplies-Groceries' })).toEqual({ kind: 'expense', categoryId: 1, source: null })
  })

  it('then the category you keep moving that bank label into', () => {
    expect(resolve('NEW PLACE', 20, { category: 'shopping' })).toEqual({ kind: 'expense', categoryId: 5, source: 'bank', bankLabel: 'shopping' })
  })

  it('otherwise leaves the row uncategorized, showing the bank\'s label', () => {
    expect(resolve('NEW PLACE', 20, { category: 'Travel' })).toEqual({ kind: 'expense', categoryId: null, source: null, bankLabel: 'Travel' })
    expect(resolve('NEW PLACE')).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolve('#123')).toEqual({ kind: 'expense', categoryId: null, source: null })
  })

  it('ignores a rule for a category you have deleted', () => {
    expect(resolve('OLD PLACE')).toEqual({ kind: 'expense', categoryId: null, source: null })
  })

  it('does not apply bank categories to transfers and income', () => {
    expect(resolve('NEW PLACE', 20, { kind: 'transfer', category: 'Groceries' })).toEqual({ kind: 'transfer', categoryId: null, source: null })
  })
})
