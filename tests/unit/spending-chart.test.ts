import { describe, expect, it } from 'vitest'
import { MAX_YEARS, UNCATEGORIZED_KEY, buildGrids, compareFor, comparedMonth, dailyFor, rankCategories, runningTotal, seriesFor, shownYears, toDateChange, fastestGrowing, yearChange, yearlyGrowth } from '@/lib/spending-chart'

const rows = [
  { date: '2025-01-10', categoryId: 1, value: 100 },
  { date: '2025-06-02', categoryId: 2, value: 40 },
  { date: '2025-12-20', categoryId: 1, value: 60 },
  { date: '2026-01-05', categoryId: 1, value: 120 },
  { date: '2026-01-20', categoryId: null, value: 15 },
  { date: '2026-02-11', categoryId: 2, value: 300 },
  { date: '2026-03-01', categoryId: 2, value: -50 },
]

describe('spending chart', () => {
  const grids = buildGrids(rows)
  const years = [2025, 2026]

  it('adds up per year when zoomed out and per month when zoomed in', () => {
    expect(seriesFor(grids.total, 'years', 2026, years)).toEqual([200, 385])
    expect(seriesFor(grids.total, 'months', 2026, years).slice(0, 4)).toEqual([135, 300, -50, 0])
    expect(seriesFor(grids.byCategory.get(UNCATEGORIZED_KEY)!, 'months', 2026, years)[0]).toBe(15)
  })

  it('compares with the year before, the month before, or the same month last year', () => {
    expect(compareFor(grids.total, 'months', 2026, years, 'none')).toBeNull()
    expect(compareFor(grids.total, 'years', 2026, years, 'previous')).toEqual([0, 200])
    expect(compareFor(grids.total, 'months', 2026, years, 'lastYear')!.slice(0, 2)).toEqual([100, 0])
    // January's previous period is December of the year before.
    expect(compareFor(grids.total, 'months', 2026, years, 'previous')!.slice(0, 3)).toEqual([60, 135, 300])
  })

  it('compares a year in progress with the same months of the year before', () => {
    // Jan–Mar 2026 (385) against Jan–Mar 2025 (100).
    expect(yearChange(grids.total, 2026, 2)).toBeCloseTo(285)
    expect(yearChange(grids.total, 2025, 11)).toBeNull()
  })

  it('ranks categories by their total on screen', () => {
    expect(rankCategories(grids, 'months', 2026, years).map(item => item.id)).toEqual([2, 1, UNCATEGORIZED_KEY])
    expect(rankCategories(grids, 'months', 2025, years).map(item => item.id)).toEqual([1, 2])
    expect(rankCategories(grids, 'years', 2026, years)).toEqual([{ id: 2, total: 290 }, { id: 1, total: 280 }, { id: UNCATEGORIZED_KEY, total: 15 }])
  })

  it('shows at most the latest years', () => {
    const many = Array.from({ length: 14 }, (_, index) => 2010 + index)
    expect(shownYears(many)).toHaveLength(MAX_YEARS)
    expect(shownYears(many).at(-1)).toBe(2023)
  })
})

describe('a month by day', () => {
  const rows = [
    { date: '2026-02-01', categoryId: 1, value: 10 },
    { date: '2026-02-03', categoryId: 1, value: 5 },
    { date: '2026-02-03', categoryId: 2, value: 7 },
    { date: '2026-01-02', categoryId: 1, value: 4 },
    { date: '2026-01-20', categoryId: 1, value: 40 },
  ]
  it('adds up each day, overall or for one category', () => {
    expect(dailyFor(rows, 2026, 1)).toHaveLength(28)
    expect(dailyFor(rows, 2026, 1).slice(0, 3)).toEqual([10, 0, 12])
    expect(dailyFor(rows, 2026, 1, 1).slice(0, 3)).toEqual([10, 0, 5])
    expect(runningTotal([10, 0, 5])).toEqual([10, 10, 15])
  })
  it('compares with the month before or the same month last year', () => {
    expect(comparedMonth(2026, 0, 'previous')).toEqual({ year: 2025, month: 11 })
    expect(comparedMonth(2026, 5, 'previous')).toEqual({ year: 2026, month: 4 })
    expect(comparedMonth(2026, 5, 'lastYear')).toEqual({ year: 2025, month: 5 })
  })
  it('compares a month in progress over the same days', () => {
    const feb = dailyFor(rows, 2026, 1, 1)
    const jan = dailyFor(rows, 2026, 0, 1)
    // Feb 1–3 (15) against Jan 1–3 (4), not against all of January (44).
    expect(toDateChange(feb, jan, 3)).toBeCloseTo(275)
    expect(toDateChange(feb, jan, 28)).toBeCloseTo(-65.9, 1)
    expect(toDateChange(feb, new Array(31).fill(0), 3)).toBeNull()
  })
})

describe('fastest-growing category', () => {
  const row = (date: string, categoryId: number | null, value: number) => ({ date, categoryId, value })
  const monthly = (year: number, months: number[], categoryId: number, value: number) =>
    months.map(month => row(`${year}-${String(month + 1).padStart(2, '0')}-15`, categoryId, value))
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]

  it('compares each year with the one before over the months both have, compounded', () => {
    // Data starts in July 2024 and ends in March 2026.
    const rows = [
      ...monthly(2024, [6, 7, 8, 9, 10, 11], 1, 100),
      ...monthly(2025, all, 1, 150),
      ...monthly(2026, [0, 1, 2], 1, 75),
    ]
    const grids = buildGrids(rows)
    const result = yearlyGrowth(grids.byCategory.get(1)!, grids.total)!
    // Jul–Dec: 100 → 150 (×1.5); Jan–Mar: 150 → 75 (×0.5). Compounded: √0.75 − 1.
    expect(result.growth).toBeCloseTo((Math.sqrt(0.75) - 1) * 100)
    expect(result).toMatchObject({ from: 2024, to: 2026 })
  })

  it('needs two years', () => {
    const grids = buildGrids(monthly(2026, all, 1, 100))
    expect(yearlyGrowth(grids.byCategory.get(1)!, grids.total)).toBeNull()
    expect(fastestGrowing(grids)).toBeNull()
  })

  it('picks the category growing fastest, leaving out small ones and ones that shrank', () => {
    const rows = [
      ...monthly(2025, all, 1, 1000), ...monthly(2026, all, 1, 1100), // +10%
      ...monthly(2025, all, 2, 200), ...monthly(2026, all, 2, 300), // +50%
      ...monthly(2025, all, 3, 1), ...monthly(2026, all, 3, 10), // +900%, but tiny
      ...monthly(2025, all, 4, 500), ...monthly(2026, all, 4, 100), // shrank
    ]
    expect(fastestGrowing(buildGrids(rows))).toMatchObject({ id: 2, from: 2025, to: 2026 })
    expect(fastestGrowing(buildGrids(rows))!.growth).toBeCloseTo(50)
    const shrinking = [...monthly(2025, all, 1, 200), ...monthly(2026, all, 1, 100)]
    expect(fastestGrowing(buildGrids(shrinking))).toBeNull()
  })
})
