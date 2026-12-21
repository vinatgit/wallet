import { describe, expect, it } from 'vitest'
import { BLEND_YEARS, HORIZON, TYPICAL_GROWTH, TYPICAL_RETURN, fullYearSpending, nextMilestones, project, type Projection } from '@/lib/projection'
import type { TaxReturnData } from '@/lib/wallet-data'
import { transaction } from '../helpers/transactions'

const taxReturn = (year: number, wages: number, taxPaid: number): TaxReturnData => ({ id: year, year, wages, interestIncome: 0, capitalGains: 0, taxPaid, otherIncome: [], notes: '' })

/** `perMonth` of spending in every month of `year`. */
const yearOfSpending = (year: number, perMonth: number) =>
  Array.from({ length: 12 }, (_, month) => transaction({ date: `${year}-${String(month + 1).padStart(2, '0')}-15`, amount: perMonth }))

const today = new Date(2026, 11, 31, 23, 59, 59)
const ready = (result: ReturnType<typeof project>) => {
  if ('needs' in result) throw new Error(`Not ready: ${result.needs.join(', ')}`)
  return result as Projection
}

describe('fullYearSpending', () => {
  it('counts only years covered from start to finish', () => {
    const spent = fullYearSpending([...yearOfSpending(2024, 100).slice(6), ...yearOfSpending(2025, 100), ...yearOfSpending(2026, 100).slice(0, 5)])
    expect([...spent]).toEqual([[2025, 1200]])
  })

  it('subtracts refunds and leaves out transfers and income', () => {
    const spent = fullYearSpending([
      ...yearOfSpending(2025, 100),
      transaction({ date: '2025-06-01', amount: 50, direction: 'credit', kind: 'refund' }),
      transaction({ date: '2025-06-02', amount: 900, kind: 'transfer' }),
      transaction({ date: '2025-06-03', amount: 5000, direction: 'credit', kind: 'income' }),
    ])
    expect(spent.get(2025)).toBe(1150)
  })

  it('follows April to March years when asked', () => {
    const spent = fullYearSpending([...yearOfSpending(2024, 100), ...yearOfSpending(2025, 100), ...yearOfSpending(2026, 100)], 3)
    // FY 2024–25 and FY 2025–26 are whole; FY 2023–24 starts before the data and FY 2026–27 isn't over.
    expect([...spent].sort()).toEqual([[2024, 1200], [2025, 1200]])
  })
})

describe('nextMilestones', () => {
  it('picks the next round amounts', () => {
    expect(nextMilestones(180_000)).toEqual([250_000, 500_000, 1_000_000])
    expect(nextMilestones(1_000_000)).toEqual([2_500_000, 5_000_000, 10_000_000])
    expect(nextMilestones(-5)).toEqual([])
  })
})

describe('project', () => {
  it('says what is missing instead of guessing', () => {
    expect(project({ netWorth: [], taxReturns: [], transactions: [], today })).toEqual({ needs: ['a balance under Net worth', 'a tax return', 'a full year of transactions'] })
    expect(project({ netWorth: [{ year: 2026, net: 1000 }], taxReturns: [taxReturn(2025, 100_000, 20_000)], transactions: yearOfSpending(2026, 10).slice(0, 3), today })).toEqual({ needs: ['a full year of transactions'] })
  })

  it('uses typical rates with a single year, and grows net worth by savings plus returns', () => {
    const result = ready(project({
      netWorth: [{ year: 2026, net: 100_000 }],
      taxReturns: [taxReturn(2025, 100_000, 20_000)],
      transactions: yearOfSpending(2025, 5000),
      today,
    }))
    expect(result.savings).toEqual([{ year: 2025, income: 80_000, spent: 60_000, saved: 20_000, rate: 0.25, growth: null }])
    expect(result.income).toEqual({ rate: TYPICAL_GROWTH, own: null, years: 0, capped: false })
    expect(result.returns).toEqual({ rate: TYPICAL_RETURN, own: null, years: 0, capped: false })
    expect(result.spread).toBeCloseTo(0.04)
    expect(result.years).toHaveLength(HORIZON)
    // 2027: last year's 20,000 saved, grown 3% a year for two years, on top of 5% growth.
    const saved2027 = 20_000 * 1.03 ** 2
    expect(result.years[0].year).toBe(2027)
    expect(result.years[0].saved).toBeCloseTo(saved2027)
    expect(result.years[0].mid).toBeCloseTo(100_000 * 1.05 + saved2027, -1)
    expect(result.years[0].low).toBeLessThan(result.years[0].mid)
    expect(result.years[0].high).toBeGreaterThan(result.years[0].mid)
  })

  it('leans on your own rates more with each year of history, and narrows the range', () => {
    const years = [2021, 2022, 2023, 2024, 2025]
    // Income grows 10% a year, spending 2%; net worth grows 8% beyond savings.
    const taxReturns = years.map((year, index) => taxReturn(year, 100_000 * 1.1 ** index, 0))
    const transactions = years.flatMap((year, index) => yearOfSpending(year, (60_000 * 1.02 ** index) / 12))
    const netWorth = [{ year: 2020, net: 200_000 }]
    years.forEach((year, index) => {
      const saved = 100_000 * 1.1 ** index - 60_000 * 1.02 ** index
      netWorth.push({ year, net: netWorth[index].net * 1.08 + saved })
    })
    netWorth.push({ year: 2026, net: netWorth[netWorth.length - 1].net })
    const result = ready(project({ netWorth, taxReturns, transactions, today }))

    expect(result.savings).toHaveLength(5)
    expect(result.income.own).toBeCloseTo(0.1)
    expect(result.income.years).toBe(4)
    // Four steps of history: a weight of 4 / (4 + 2) on your own rate.
    expect(result.income.rate).toBeCloseTo((4 * 0.1 + BLEND_YEARS * TYPICAL_GROWTH) / (4 + BLEND_YEARS))
    expect(result.spending.own).toBeCloseTo(0.02)
    expect(result.returns.own).toBeCloseTo(0.08)
    expect(result.returns.years).toBe(5)
    expect(result.returns.rate).toBeCloseTo((5 * 0.08 + BLEND_YEARS * TYPICAL_RETURN) / (5 + BLEND_YEARS))
    expect(result.spread).toBeLessThan(0.02)
    expect(result.savings[4].growth).toBeCloseTo(netWorth[4].net * 0.08, 0)
  })

  it('caps a wild year so it cannot set the future', () => {
    const result = ready(project({
      // Net worth went from 1,000 to 500,000 in a year with 20,000 saved: an inheritance, not a return.
      netWorth: [{ year: 2024, net: 1000 }, { year: 2025, net: 500_000 }, { year: 2026, net: 500_000 }],
      taxReturns: [taxReturn(2025, 100_000, 20_000)],
      transactions: yearOfSpending(2025, 5000),
      today,
    }))
    expect(result.returns.own).toBe(0.3)
    expect(result.returns.rate).toBeLessThanOrEqual(0.1)
  })

  it('finds when the next round amounts are reached', () => {
    const result = ready(project({
      netWorth: [{ year: 2026, net: 180_000 }],
      taxReturns: [taxReturn(2025, 100_000, 20_000)],
      transactions: yearOfSpending(2025, 5000),
      today,
    }))
    const [first] = result.milestones
    expect(first.amount).toBe(250_000)
    expect(first.from).toBeLessThanOrEqual(first.to!)
    // Reached in the year the high line first passes it.
    const year = result.years.find(item => item.high >= 250_000)!.year
    expect(first.from).toBe(year)
  })

  it('counts the rest of this year before the first projected year-end', () => {
    const input = { netWorth: [{ year: 2026, net: 100_000 }], taxReturns: [taxReturn(2025, 100_000, 20_000)], transactions: yearOfSpending(2025, 5000) }
    const atYearEnd = ready(project({ ...input, today }))
    const atMidYear = ready(project({ ...input, today: new Date(2026, 6, 2) }))
    expect(atMidYear.years[0].mid).toBeGreaterThan(atYearEnd.years[0].mid)
  })
})
