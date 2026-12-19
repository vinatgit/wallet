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

/**
 * A category's average growth per year: each year against the one before over the months both
 * have data for (going by `coverage`, usually all spending), compounded so that the steps
 * multiply out to the overall change. Null with fewer than two years to compare.
 */
export function yearlyGrowth(grid: MonthGrid, coverage: MonthGrid) {
  const years = [...grid.keys()].sort((a, b) => a - b)
  let product = 1
  let steps = 0
  let from: number | null = null
  let to: number | null = null
  for (const year of years) {
    if (!coverage.has(year - 1)) continue
    const covered = monthsOf(coverage, year)
    const coveredBefore = monthsOf(coverage, year - 1)
    const months = covered.map((value, month) => (value !== 0 && coveredBefore[month] !== 0 ? month : -1)).filter(month => month >= 0)
    if (!months.length) continue
    const now = sum(months.map(month => monthsOf(grid, year)[month]))
    const before = sum(months.map(month => monthsOf(grid, year - 1)[month]))
    if (before <= 0 || now < 0) continue
    product *= now / before
    steps += 1
    from ??= year - 1
    to = year
  }
  if (!steps || from === null || to === null) return null
  return { growth: (Math.pow(product, 1 / steps) - 1) * 100, from, to }
}

/**
 * The category growing fastest per year, among those with at least `minShare` of all spending.
 * Null when no category has two years to compare or none grew.
 */
export function fastestGrowing(grids: SpendingGrids, minShare = 0.02) {
  const total = sum([...grids.total.values()].map(sum))
  if (total <= 0) return null
  let best: { id: number; growth: number; from: number; to: number } | null = null
  for (const [id, grid] of grids.byCategory) {
    if (sum([...grid.values()].map(sum)) < total * minShare) continue
    const result = yearlyGrowth(grid, grids.total)
    if (result && result.growth > 0 && (!best || result.growth > best.growth)) best = { id, ...result }
  }
  return best
}

/** Categories with spending in what's on screen, biggest total first. */
export function rankCategories(grids: SpendingGrids, zoom: ChartZoom, year: number, years: number[]) {
  return [...grids.byCategory.entries()]
    .map(([id, grid]) => ({ id, total: sum(seriesFor(grid, zoom, year, years)) }))
    .filter(item => item.total > 0)
    .sort((a, b) => b.total - a.total)
}

export const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

/** One value per day of a month, overall or for one category (null: all categories). */
export function dailyFor(rows: ChartRow[], year: number, month: number, categoryKey: number | null = null) {
  const days = new Array<number>(daysIn(year, month)).fill(0)
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`
  for (const row of rows) {
    if (!row.date.startsWith(prefix)) continue
    if (categoryKey !== null && (row.categoryId ?? UNCATEGORIZED_KEY) !== categoryKey) continue
    days[Number(row.date.slice(8, 10)) - 1] += row.value
  }
  return days
}

/** Spending to date: each day's value plus everything before it. */
export function runningTotal(values: number[]) {
  let total = 0
  return values.map(value => (total += value))
}

/** The month a month is compared with: the one before it, or the same month a year earlier. */
export function comparedMonth(year: number, month: number, compare: Exclude<ChartCompare, 'none'>) {
  if (compare === 'lastYear') return { year: year - 1, month }
  return month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 }
}

/**
 * Spending to date in one month against another, over the same days: a month still in progress
 * (up to `lastDay`, 1-based) is compared with the same stretch of the other month.
 */
export function toDateChange(current: number[], before: number[], lastDay: number) {
  const now = sum(current.slice(0, lastDay))
  const then = sum(before.slice(0, lastDay))
  if (then < 1) return null
  const change = ((now - then) / then) * 100
  return Math.abs(change) > 1000 ? null : change
}
