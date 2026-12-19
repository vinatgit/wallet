/**
 * Numbers behind the Overview's "Spending over time" chart: totals per year or per month,
 * overall and per category, plus the series each one is compared with.
 */

export type ChartZoom = 'years' | 'months'
export type ChartCompare = 'none' | 'previous' | 'lastYear'
/** One amount to count: already filtered, and already the value the Overview adds up. */
export type ChartRow = { date: string; categoryId: number | null; value: number }

/** Category key for rows without a category. */
export const UNCATEGORIZED_KEY = -1
/** How many years the zoomed-out chart shows, newest last. */
export const MAX_YEARS = 10

const emptyMonths = () => new Array<number>(12).fill(0)
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

/** Monthly amounts by year, for one set of rows. */
export type MonthGrid = Map<number, number[]>

export type SpendingGrids = { total: MonthGrid; byCategory: Map<number, MonthGrid> }

export function buildGrids(rows: ChartRow[]): SpendingGrids {
  const total: MonthGrid = new Map()
  const byCategory = new Map<number, MonthGrid>()
  const add = (grid: MonthGrid, year: number, month: number, value: number) => {
    const months = grid.get(year) ?? emptyMonths()
    months[month] += value
    grid.set(year, months)
  }
  for (const row of rows) {
    const year = Number(row.date.slice(0, 4))
    const month = Number(row.date.slice(5, 7)) - 1
    const key = row.categoryId ?? UNCATEGORIZED_KEY
    add(total, year, month, row.value)
    const grid = byCategory.get(key) ?? new Map<number, number[]>()
    add(grid, year, month, row.value)
    byCategory.set(key, grid)
  }
  return { total, byCategory }
}

const monthsOf = (grid: MonthGrid, year: number) => grid.get(year) ?? emptyMonths()

/** The years the zoomed-out chart shows: the latest MAX_YEARS with data. */
export function shownYears(years: number[]) {
  return years.slice(-MAX_YEARS)
}

/** One value per bar: per year when zoomed out, or per month of `year`. */
export function seriesFor(grid: MonthGrid, zoom: ChartZoom, year: number, years: number[]) {
  return zoom === 'years' ? years.map(y => sum(monthsOf(grid, y))) : [...monthsOf(grid, year)]
}

/**
 * What each bar is compared with, or null for none. Zoomed out, both choices mean the year
 * before. Zoomed in, "previous" is the month before (December of last year for January) and
 * "lastYear" is the same month a year earlier.
 */
export function compareFor(grid: MonthGrid, zoom: ChartZoom, year: number, years: number[], compare: ChartCompare) {
  if (compare === 'none') return null
  if (zoom === 'years') return years.map(y => sum(monthsOf(grid, y - 1)))
  const lastYear = monthsOf(grid, year - 1)
  if (compare === 'lastYear') return [...lastYear]
  const current = monthsOf(grid, year)
  return [lastYear[11], ...current.slice(0, 11)]
}

/**
 * A year against the one before, over the same months: a year still in progress (up to
 * `lastMonth`) is compared with the same stretch of the year before. Null when there's nothing
 * to compare with.
 */
export function yearChange(grid: MonthGrid, year: number, lastMonth: number) {
  const now = sum(monthsOf(grid, year).slice(0, lastMonth + 1))
  if (!grid.has(year - 1)) return null
  const before = sum(monthsOf(grid, year - 1).slice(0, lastMonth + 1))
  if (before < 1) return null
  const change = ((now - before) / before) * 100
  return Math.abs(change) > 1000 ? null : change
}

/** Categories with spending in what's on screen, biggest total first. */
export function rankCategories(grids: SpendingGrids, zoom: ChartZoom, year: number, years: number[]) {
  return [...grids.byCategory.entries()]
    .map(([id, grid]) => ({ id, total: sum(seriesFor(grid, zoom, year, years)) }))
    .filter(item => item.total > 0)
    .sort((a, b) => b.total - a.total)
}

/**
 * One month against the month before it ("previous", December of last year for January) or the
 * same month a year earlier ("lastYear"). Null when there's nothing to compare with.
 */
export function monthChange(grid: MonthGrid, year: number, month: number, compare: Exclude<ChartCompare, 'none'>) {
  const now = monthsOf(grid, year)[month]
  const [baseYear, baseMonth] = compare === 'lastYear' ? [year - 1, month] : month === 0 ? [year - 1, 11] : [year, month - 1]
  if (!grid.has(baseYear)) return null
  const before = monthsOf(grid, baseYear)[baseMonth]
  if (before < 1) return null
  const change = ((now - before) / before) * 100
  return Math.abs(change) > 1000 ? null : change
}
