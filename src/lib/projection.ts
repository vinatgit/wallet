// Savings rate and where your net worth is heading, worked out from what Wallet already holds:
// after-tax income from Tax returns, spending from your transactions, and net worth by year.
// Nothing is typed in. Each rate is your own history blended with a typical figure, and the
// typical figure fades as your history grows, so one unusual early year can't set the whole future.

import { countedRows, type MonthShare } from './month-split'
import { spendValue } from './categorize'
import type { TaxReturnData, TransactionData } from './wallet-data'

/** Typical yearly rates, used while your own history is short. */
export const TYPICAL_RETURN = 0.05
export const TYPICAL_GROWTH = 0.03
/** Your own rate gets a weight of years / (years + this): a third after one year, over 70% after five. */
export const BLEND_YEARS = 2
/** Years drawn on the chart. */
export const HORIZON = 10
/** How far ahead a milestone is looked for. */
const MILESTONE_HORIZON = 40

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export type Assumption = {
  /** The yearly rate the projection uses. */
  rate: number
  /** The rate your own history shows, or null with too little of it. */
  own: number | null
  /** How many year-to-year steps of your history it comes from. */
  years: number
  /** true when the blended rate was outside the range the projection allows, and was held at its edge. */
  capped: boolean
}

export type SavingsYear = {
  year: number
  /** Income after tax, from that year's tax return. */
  income: number
  spent: number
  saved: number
  /** saved / income, or null when income isn't positive. */
  rate: number | null
  /** How much net worth changed beyond what you saved (investment growth), where both year-ends are known. */
  growth: number | null
}

export type ProjectedYear = { year: number; low: number; mid: number; high: number; saved: number }

export type Milestone = { amount: number; from: number; to: number | null }

export type Projection = {
  /** Years with both a tax return and a full year of transactions, oldest first. */
  savings: SavingsYear[]
  income: Assumption
  spending: Assumption
  returns: Assumption
  /** The band is the return rate plus or minus this. */
  spread: number
  /** Net worth today, with the year it belongs to. */
  base: { year: number; net: number }
  /** Year-ends after the current year. */
  years: ProjectedYear[]
  milestones: Milestone[]
}

/** What is still needed before anything can be projected. */
export type ProjectionNeeds = { needs: string[] }

const afterTax = (r: TaxReturnData) => r.wages + r.interestIncome + r.capitalGains + r.otherIncome.reduce((total, item) => total + item.amount, 0) - r.taxPaid

const pad = (value: number) => String(value).padStart(2, '0')

type SpendingRow = Pick<TransactionData, 'date' | 'kind' | 'direction' | 'amount' | 'reimbursed'> & { countedIn?: MonthShare[] }

/**
 * Spending for each tax year your transactions cover from start to finish. `startMonth` is 0
 * for calendar years, 3 for India's April–March financial year (saved under the year it starts in).
 */
export function fullYearSpending(transactions: Array<SpendingRow>, startMonth = 0): Map<number, number> {
  const spent = new Map<number, number>()
  let first = ''
  let last = ''
  for (const t of transactions) {
    if (!t.date) continue
    if (!first || t.date < first) first = t.date
    if (t.date > last) last = t.date
  }
  // Which years are covered goes by when things were paid; the amounts by the months they count in.
  for (const t of countedRows(transactions)) {
    if (!t.date) continue
    const [year, month] = [Number(t.date.slice(0, 4)), Number(t.date.slice(5, 7)) - 1]
    const taxYear = month >= startMonth ? year : year - 1
    spent.set(taxYear, (spent.get(taxYear) ?? 0) + spendValue(t))
  }
  for (const year of [...spent.keys()]) {
    // Covered from start to finish: something in or before the first month, and in or after the last.
    const endYear = startMonth === 0 ? year : year + 1
    const endMonth = (startMonth + 11) % 12
    const complete = first <= `${year}-${pad(startMonth + 1)}-31` && last >= `${endYear}-${pad(endMonth + 1)}-01`
    if (!complete) spent.delete(year)
  }
  return spent
}

/** Your own rate blended with the typical one, by how much history there is. */
function blend(own: number | null, years: number, typical: number, low: number, high: number): Assumption {
  if (own === null || years <= 0) return { rate: typical, own: null, years: 0, capped: false }
  const weight = years / (years + BLEND_YEARS)
  const blended = weight * own + (1 - weight) * typical
  return { rate: clamp(blended, low, high), own, years, capped: blended < low || blended > high }
}

/** Compound yearly growth from the first to the last of a series of positive yearly amounts. */
function growthOf(series: Array<{ year: number; value: number }>): { own: number | null; years: number } {
  const usable = series.filter(item => item.value > 0).sort((a, b) => a.year - b.year)
  if (usable.length < 2) return { own: null, years: 0 }
  const [start, end] = [usable[0], usable[usable.length - 1]]
  const years = end.year - start.year
  return { own: (end.value / start.value) ** (1 / years) - 1, years }
}

/** The next round amounts above `net`: 1, 2.5 and 5 times a power of ten (which are also round in lakh and crore). */
export function nextMilestones(net: number, count = 3): number[] {
  if (net <= 0) return []
  const found: number[] = []
  for (let power = Math.floor(Math.log10(net)) - 1; found.length < count; power++) {
    for (const step of [1, 2.5, 5]) {
      const amount = step * 10 ** power
      if (amount > net * 1.02 && found.length < count) found.push(amount)
    }
  }
  return found
}

export function project(input: {
  /** Net worth at each year-end, and today's for the current year. Only years you have balances for. */
  netWorth: Array<{ year: number; net: number }>
  taxReturns: TaxReturnData[]
  transactions: Array<SpendingRow>
  /** 0 for calendar tax years, 3 for April–March. */
  startMonth?: number
  today?: Date
}): Projection | ProjectionNeeds {
  const today = input.today ?? new Date()
  const worth = [...input.netWorth].sort((a, b) => a.year - b.year)
  const incomes = input.taxReturns.map(r => ({ year: r.year, value: afterTax(r) })).filter(item => item.value > 0).sort((a, b) => a.year - b.year)
  const spending = [...fullYearSpending(input.transactions, input.startMonth ?? 0)].map(([year, value]) => ({ year, value })).filter(item => item.value > 0).sort((a, b) => a.year - b.year)

  const needs: string[] = []
  if (!worth.length) needs.push('a balance under Net worth')
  if (!incomes.length) needs.push('a tax return')
  if (!spending.length) needs.push('a full year of transactions')
  if (needs.length) return { needs }

  // ---- What happened: savings by year, and what your money earned beyond them ----
  const worthByYear = new Map(worth.map(item => [item.year, item.net]))
  const spentByYear = new Map(spending.map(item => [item.year, item.value]))
  const savings: SavingsYear[] = incomes.filter(item => spentByYear.has(item.year)).map(({ year, value: income }) => {
    const spent = spentByYear.get(year)!
    const saved = income - spent
    // A financial year is matched to the calendar year it starts in: close enough for a yearly rate.
    const [before, after] = [worthByYear.get(year - 1), worthByYear.get(year)]
    return { year, income, spent, saved, rate: saved / income, growth: before !== undefined && after !== undefined ? after - before - saved : null }
  })
  const yearlyReturns = savings
    .filter(item => item.growth !== null && (worthByYear.get(item.year - 1) ?? 0) > 0)
    // One wild year (a tiny starting balance, say) is capped before it's averaged in.
    .map(item => clamp(item.growth! / worthByYear.get(item.year - 1)!, -0.3, 0.3))
  const ownReturn = yearlyReturns.length ? yearlyReturns.reduce((total, value) => total + value, 0) / yearlyReturns.length : null

  const [incomeHistory, spendingHistory] = [growthOf(incomes), growthOf(spending)]
  const income = blend(incomeHistory.own, incomeHistory.years, TYPICAL_GROWTH, -0.05, 0.1)
  const spendingGrowth = blend(spendingHistory.own, spendingHistory.years, TYPICAL_GROWTH, -0.05, 0.1)
  const returns = blend(ownReturn, yearlyReturns.length, TYPICAL_RETURN, -0.02, 0.1)
  // The band starts 4 points either side and narrows toward 1 as your own history takes over.
  const spread = 0.01 + 0.03 * (BLEND_YEARS / (returns.years + BLEND_YEARS))

  // ---- What's ahead ----
  const [lastIncome, lastSpending] = [incomes[incomes.length - 1], spending[spending.length - 1]]
  const savedIn = (year: number) => lastIncome.value * (1 + income.rate) ** (year - lastIncome.year) - lastSpending.value * (1 + spendingGrowth.rate) ** (year - lastSpending.year)

  const currentYear = today.getFullYear()
  const base = worth[worth.length - 1].year >= currentYear ? worth[worth.length - 1] : { year: currentYear, net: worth[worth.length - 1].net }
  // The rest of this year first, so every later point is a year-end.
  const remaining = clamp((new Date(currentYear + 1, 0, 1).getTime() - today.getTime()) / (365 * 86_400_000), 0, 1)
  const run = (rate: number, length: number) => {
    const values: number[] = []
    let net = base.net * (1 + rate) ** remaining + savedIn(base.year) * remaining
    for (let step = 1; step <= length; step++) {
      net = net * (1 + rate) + savedIn(base.year + step)
      values.push(net)
    }
    return values
  }
  const [low, mid, high] = [run(returns.rate - spread, MILESTONE_HORIZON), run(returns.rate, MILESTONE_HORIZON), run(returns.rate + spread, MILESTONE_HORIZON)]
  const years: ProjectedYear[] = Array.from({ length: HORIZON }, (_, index) => ({ year: base.year + index + 1, low: low[index], mid: mid[index], high: high[index], saved: savedIn(base.year + index + 1) }))

  const reached = (values: number[], amount: number) => {
    const index = values.findIndex(value => value >= amount)
    return index < 0 ? null : base.year + index + 1
  }
  const milestones: Milestone[] = []
  for (const amount of nextMilestones(base.net)) {
    const from = reached(high, amount)
    if (from !== null) milestones.push({ amount, from, to: reached(low, amount) })
  }

  return { savings, income, spending: spendingGrowth, returns, spread, base: { year: base.year, net: base.net }, years, milestones }
}
