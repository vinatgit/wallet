import { describe, expect, it } from 'vitest'
import { findSimilar, merchantKey, merchantLabel } from '@/lib/similar'
import { transaction } from '../helpers/transactions'

describe('merchantKey', () => {
  it('gives the same key to one merchant\'s different store numbers and towns', () => {
    expect(merchantKey("TRADER JOE'S #552 SEATTLE WA")).toBe('trader joe')
    expect(merchantKey('TRADER JOES #118')).toBe('trader joe')
  })

  it('drops payment processor prefixes and Apple Pay markers', () => {
    expect(merchantKey('SQ *BLUE BOTTLE COFFEE')).toBe('blue bottle')
    expect(merchantKey('TST* CORNER BAKERY 0042')).toBe('corner bakery')
    expect(merchantKey('AplPay UBER EATS')).toBe('uber eat')
  })

  it('drops words about the payment rather than the merchant', () => {
    expect(merchantKey('POS DEBIT PURCHASE SHELL OIL 123')).toBe('shell oil')
  })

  it('puts every Amazon variant under one key', () => {
    for (const description of ['AMZN Mktp US*AB12', 'Amazon.com*XY34', 'AMAZON MKTPL*CD56', 'AplPay AMZN DIGITAL', 'AMZ*Prime', 'www.amazon.com purchase']) {
      expect(merchantKey(description)).toBe('amazon')
    }
  })

  it('returns "" when nothing meaningful is left', () => {
    expect(merchantKey('POS 1234 #5678')).toBe('')
  })
})

describe('merchantLabel', () => {
  it('gives a readable name for display', () => {
    expect(merchantLabel('COSTCO WHSE #0001 SEATTLE WA')).toBe('Costco Whse')
    expect(merchantLabel('AMZN Mktp US*AB12')).toBe('Amazon')
  })

  it('falls back to the description itself', () => {
    expect(merchantLabel('  1234  ')).toBe('1234')
  })
})

describe('findSimilar', () => {
  // The rows here are uncategorized, so most tests apply some category, 99, to them.
  const source = transaction({ id: 1, description: 'SQ *BLUE BOTTLE COFFEE 01', amount: 5.75, date: '2026-03-01' })

  it('finds rows from the same merchant and rows with the same amount and direction, best matches first', () => {
    const sameBoth = transaction({ id: 2, description: 'BLUE BOTTLE COFFEE #22', amount: 5.75, date: '2026-01-01' })
    const sameMerchantNewer = transaction({ id: 3, description: 'Blue Bottle Coffee', amount: 9, date: '2026-02-10' })
    const sameMerchantOlder = transaction({ id: 4, description: 'BLUE BOTTLE', amount: 4, date: '2026-01-05' })
    const sameAmount = transaction({ id: 5, description: 'GROCERY', amount: 5.75, date: '2026-02-01' })
    const sameAmountOtherWay = transaction({ id: 6, description: 'GROCERY REFUND', amount: 5.75, direction: 'credit', kind: 'refund' })
    const unrelated = transaction({ id: 7, description: 'GAS STATION', amount: 40 })
    const matches = findSimilar(source, [source, unrelated, sameAmount, sameMerchantOlder, sameAmountOtherWay, sameMerchantNewer, sameBoth], '99')
    expect(matches.map(m => [m.transaction.id, m.sameMerchant, m.sameAmount])).toEqual([
      [2, true, true],
      [3, true, false],
      [4, true, false],
      [5, false, true],
    ])
  })

  it('leaves out rows already set to the chosen category', () => {
    const done = transaction({ id: 8, description: 'BLUE BOTTLE', categoryId: 9 })
    const transferred = transaction({ id: 9, description: 'BLUE BOTTLE', kind: 'transfer' })
    expect(findSimilar(source, [done, transferred], '9').map(m => m.transaction.id)).toEqual([9])
    expect(findSimilar(source, [done, transferred], 'kind:transfer').map(m => m.transaction.id)).toEqual([8])
  })

  it('matches on the cleaned-up merchant name when there is one', () => {
    const named = transaction({ id: 10, description: 'XYZ 0001', merchant: 'Blue Bottle Coffee', amount: 1 })
    expect(findSimilar(source, [named], '99').map(m => m.transaction.id)).toEqual([10])
  })

  it('does not match everything when the source has no merchant key', () => {
    const blank = transaction({ id: 11, description: '#1234', amount: 1 })
    const other = transaction({ id: 12, description: '#5678', amount: 2 })
    expect(findSimilar(blank, [blank, other], '99')).toEqual([])
  })
})
