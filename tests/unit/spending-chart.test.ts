import { describe, expect, it } from 'vitest'
import { MAX_YEARS, UNCATEGORIZED_KEY, buildGrids, compareFor, monthChange, rankCategories, seriesFor, shownYears, yearChange } from '@/lib/spending-chart'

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

describe('monthChange', () => {
  const grids = buildGrids([
    { date: '2025-01-10', categoryId: 1, value: 100 },
    { date: '2025-12-10', categoryId: 1, value: 50 },
    { date: '2026-01-10', categoryId: 1, value: 150 },
    { date: '2026-02-10', categoryId: 1, value: 75 },
  ])
  it('compares a month with the month before, across a new year', () => {
    expect(monthChange(grids.total, 2026, 1, 'previous')).toBeCloseTo(-50)
    expect(monthChange(grids.total, 2026, 0, 'previous')).toBeCloseTo(200)
  })
  it('compares a month with the same month last year', () => {
    expect(monthChange(grids.total, 2026, 0, 'lastYear')).toBeCloseTo(50)
    // Nothing in February 2025.
    expect(monthChange(grids.total, 2026, 1, 'lastYear')).toBeNull()
  })
})
