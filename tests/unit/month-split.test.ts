import { describe, expect, it } from 'vitest'
import { spendValue } from '@/lib/categorize'
import { addMonths, countedRows, parseShares, resizeShares, sharesOf, sharesProblem, splitEvenly, splitLabel } from '@/lib/month-split'
import { fullYearSpending } from '@/lib/projection'
import { transaction } from '../helpers/transactions'

const total = (amounts: number[]) => Math.round(amounts.reduce((sum, amount) => sum + amount * 100, 0)) / 100

describe('splitting an amount', () => {
  it('counts months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-03', 24)).toBe('2028-03')
  })

  it('splits evenly to the cent', () => {
    expect(splitEvenly(1200, '2026-01', 12)).toEqual(Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, amount: 100 })))
    expect(splitEvenly(100, '2026-12', 3)).toEqual([{ month: '2026-12', amount: 33.34 }, { month: '2027-01', amount: 33.33 }, { month: '2027-02', amount: 33.33 }])
  })

  it('keeps the proportions when the amount changes', () => {
    const resized = resizeShares([{ month: '2026-01', amount: 30 }, { month: '2026-02', amount: 60 }], 100)
    expect(resized.map(share => share.amount)).toEqual([33.34, 66.66])
  })

  it('says what is wrong with shares that cannot be saved', () => {
    const jan = { month: '2026-01', amount: 50 }
    expect(sharesProblem(50, [jan])).toBe('')
    expect(sharesProblem(0.3, [{ month: '2026-01', amount: 0.1 }, { month: '2026-02', amount: 0.2 }])).toBe('')
    expect(sharesProblem(50, [])).toBe('Choose a month.')
    expect(sharesProblem(50, [{ month: '2026-13', amount: 50 }])).toBe('Choose a month.')
    expect(sharesProblem(100, [jan, jan])).toBe('Each month can be used only once.')
    expect(sharesProblem(50, [jan, { month: '2026-02', amount: 0 }])).toBe('Enter an amount above zero for each month.')
    expect(sharesProblem(50, [{ month: '2026-01', amount: NaN }])).toBe('Enter an amount above zero for each month.')
    expect(sharesProblem(60, [jan])).toBe('The amounts must add up to the charge.')
  })

  it('ignores saved shares it cannot read', () => {
    expect(parseShares('[{"month":"2026-01","amount":5}]')).toEqual([{ month: '2026-01', amount: 5 }])
    for (const saved of [null, '', 'nope', '{}', '[{"month":"soon","amount":5}]', '[null]']) expect(parseShares(saved)).toEqual([])
  })
})

describe('countedRows', () => {
  const insurance = transaction({ date: '2026-01-15', amount: 1200, countedIn: splitEvenly(1200, '2026-01', 12) })

  it('replaces a split charge with its shares, on the 1st of each month', () => {
    const coffee = transaction()
    const rows = countedRows([insurance, coffee])
    expect(rows).toHaveLength(13)
    expect(rows[1]).toMatchObject({ date: '2026-02-01', amount: 100, countedIn: [], original: insurance })
    expect(rows[12]).toBe(coffee)
  })

  it('leaves out months that have not arrived', () => {
    expect(countedRows([insurance], '2026-03').map(row => row.date)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('divides a reimbursement over the shares', () => {
    const rows = countedRows([{ ...insurance, reimbursed: 500 }])
    expect(total(rows.map(row => row.reimbursed))).toBe(500)
    expect(total(rows.map(spendValue))).toBe(700)
    expect(countedRows([{ ...insurance, reimbursed: 1200 }]).every(row => spendValue(row) === 0)).toBe(true)
  })

  it('does nothing to rows that are not spending', () => {
    const transfer = { ...insurance, kind: 'transfer' as const }
    expect(sharesOf(transfer)).toEqual([])
    expect(countedRows([transfer])).toEqual([transfer])
  })

  it('is what a year of spending adds up', () => {
    const rows = [
      transaction({ date: '2024-12-20' }), transaction({ date: '2025-06-01', amount: 10 }),
      transaction({ date: '2025-12-30', amount: 2000, countedIn: [{ month: '2026-01', amount: 2000 }] }),
      transaction({ date: '2026-01-05', amount: 7 }),
    ]
    // 2026 isn't covered to its end, even though a charge counts in it.
    expect([...fullYearSpending(rows)]).toEqual([[2025, 10]])
  })
})

describe('splitLabel', () => {
  const label = (paid: string, ...months: string[]) => splitLabel(months.map(month => ({ month, amount: 1 })), paid)
  it('says where a charge counts, with years only when needed', () => {
    expect(label('2026-02-09', '2026-03')).toBe('Moved to Mar')
    expect(label('2025-12-30', '2026-01')).toBe('Moved to Jan 2026')
    expect(label('2026-01-15', ...splitEvenly(12, '2026-01', 12).map(s => s.month))).toBe('Split Jan–Dec')
    expect(label('2025-12-15', '2026-01', '2026-02')).toBe('Split Jan–Feb 2026')
    expect(label('2026-12-15', '2026-12', '2027-01')).toBe('Split Dec 2026–Jan 2027')
    expect(label('2026-01-15', '2026-01', '2026-04', '2026-07')).toBe('Split Jan, Apr, Jul')
    expect(label('2026-01-15', '2026-01', '2026-04', '2026-07', '2026-10')).toBe('Split over 4 months')
  })
})
