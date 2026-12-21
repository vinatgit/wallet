import { describe, expect, it } from 'vitest'
import { billsByYear, byChange, bySpend, priceChanges, summarizeMerchants, topDriver, type MerchantFns } from '@/lib/merchants'

type Row = { date: string; name: string; value: number; categoryId: number | null }
const fns: MerchantFns<Row> = { keyOf: r => r.name.toLowerCase(), nameOf: r => r.name, valueOf: r => r.value }
const row = (date: string, name: string, value: number, categoryId: number | null = 1): Row => ({ date, name, value, categoryId })

describe('summarizeMerchants', () => {
  it('adds up spend and visits, takes refunds off, and compares with the earlier rows', () => {
    const current = [row('2026-01-02', 'Costco', 100), row('2026-02-02', 'Costco', 120), row('2026-02-03', 'Costco', -20), row('2026-03-01', 'Netflix', 18)]
    const prior = [row('2025-01-02', 'Costco', 90), row('2025-04-01', 'Chipotle', 30)]
    const rows = summarizeMerchants(current, prior, fns)
    expect(rows.find(r => r.key === 'costco')).toMatchObject({ label: 'Costco', visits: 2, total: 200, prior: 90 })
    // A merchant only seen before still shows, to explain a drop.
    expect(rows.find(r => r.key === 'chipotle')).toMatchObject({ visits: 0, total: 0, prior: 30 })
  })

  it('gives each merchant the category most of its purchases are in', () => {
    const rows = summarizeMerchants([row('2026-01-01', 'Costco', 50, 1), row('2026-01-08', 'Costco', 40, 2), row('2026-01-15', 'Costco', 60, 2)], [], fns)
    expect(rows[0].categoryId).toBe(2)
  })

  it('skips rows with no merchant', () => {
    expect(summarizeMerchants([row('2026-01-01', '', 10)], [], fns)).toEqual([])
  })
})

describe('sorting', () => {
  const rows = summarizeMerchants(
    [row('2026-01-01', 'A', 100), row('2026-01-01', 'B', 300), row('2026-01-01', 'C', 50.4)],
    [row('2025-01-01', 'A', 400), row('2025-01-01', 'B', 290), row('2025-01-01', 'C', 50)],
    fns,
  )
  it('by spend: largest first', () => expect(bySpend(rows).map(r => r.label)).toEqual(['B', 'A', 'C']))
  it('by change: largest move either way first, tiny moves left out', () => expect(byChange(rows).map(r => r.label)).toEqual(['A', 'B']))
})

describe('topDriver', () => {
  it('finds the merchant that moved one category most', () => {
    const current = [row('2026-01-01', 'DoorDash', 900, 2), row('2026-01-01', 'Chipotle', 100, 2), row('2026-01-01', 'Costco', 2000, 1)]
    const prior = [row('2025-01-01', 'Chipotle', 300, 2), row('2025-01-01', 'Costco', 100, 1)]
    expect(topDriver(current, prior, 2, fns)).toMatchObject({ label: 'DoorDash', total: 900, prior: 0 })
  })
})

describe('priceChanges', () => {
  const monthly = (prices: number[]) => prices.map((amount, i) => ({ date: `2025-${String(i + 1).padStart(2, '0')}-09`, amount }))

  it('finds each confirmed price change on a fixed charge', () => {
    expect(priceChanges(monthly([15.49, 15.49, 15.49, 17.99, 17.99, 17.99, 24.99, 24.99]))).toEqual([
      { date: '2025-04-09', from: 15.49, to: 17.99 },
      { date: '2025-07-09', from: 17.99, to: 24.99 },
    ])
  })

  it('ignores a one-off amount and an unconfirmed last charge', () => {
    expect(priceChanges(monthly([10, 10, 12.5, 10, 10, 10, 11]))).toEqual([])
  })

  it('finds none for amounts that vary, like groceries', () => {
    expect(priceChanges(monthly([84.12, 101.5, 77.3, 96.4, 88.8]))).toEqual([])
  })

  it('needs at least three charges', () => {
    expect(priceChanges(monthly([10, 12]))).toEqual([])
  })
})

describe('billsByYear', () => {
  it('averages purchases per year and ignores refunds', () => {
    expect(billsByYear([
      { date: '2025-01-01', amount: 80 }, { date: '2025-06-01', amount: 100 }, { date: '2025-06-02', amount: -30 }, { date: '2026-01-01', amount: 120 },
    ])).toEqual([{ year: 2025, visits: 2, average: 90 }, { year: 2026, visits: 1, average: 120 }])
  })
})
