import { describe, expect, it } from 'vitest'
import { pairDuplicates } from '@/lib/duplicates'

const row = (date: string, description: string, amount: number, direction: 'debit' | 'credit' = 'debit') => ({ dates: [date], description, amount, direction })

describe('pairDuplicates', () => {
  it('matches the same amount within two days, however it is worded', () => {
    const have = [row('2026-12-28', 'WHOLEFDS MKT 10245', 64.18)]
    expect(pairDuplicates([row('2026-12-30', 'Whole Foods Market', 64.18)], have)).toEqual(new Map([[0, { index: 0, sure: false }]]))
    expect(pairDuplicates([row('2026-12-31', 'Whole Foods Market', 64.18)], have).size).toBe(0)
    expect(pairDuplicates([row('2026-12-28', 'Whole Foods Market', 64.19)], have).size).toBe(0)
    expect(pairDuplicates([row('2026-12-28', 'Whole Foods Market', 64.18, 'credit')], have).size).toBe(0)
  })

  it('is sure only for the same merchant on the same day, and never for payment apps', () => {
    expect(pairDuplicates([row('2026-12-28', 'CORNER SHOP', 5)], [row('2026-12-28', 'Corner Shop', 5)]).get(0)?.sure).toBe(true)
    expect(pairDuplicates([row('2026-12-29', 'CORNER SHOP', 5)], [row('2026-12-28', 'Corner Shop', 5)]).get(0)?.sure).toBe(false)
    expect(pairDuplicates([row('2026-12-28', 'VENMO PAYMENT', 5)], [row('2026-12-28', 'VENMO PAYMENT', 5)]).get(0)?.sure).toBe(false)
  })

  it('pairs each transaction once, so a second identical coffee is new', () => {
    const coffee = row('2026-12-28', 'Coffee Bar', 4)
    expect([...pairDuplicates([coffee, coffee], [coffee]).keys()]).toEqual([0])
  })

  it('prefers the same merchant, then the closest day', () => {
    const matches = pairDuplicates([row('2026-12-28', 'Bistro', 20)], [row('2026-12-28', 'Cinema', 20), row('2026-12-27', 'Bistro', 20)])
    expect(matches.get(0)?.index).toBe(1)
  })
})
