import { describe, expect, it } from 'vitest'
import { perYear, recurringReview, reviewedValue } from '@/lib/recurring'
import type { TransactionData } from '@/lib/wallet-data'

let nextId = 1
function t(date: string, description: string, amount: number, extra: Partial<TransactionData> = {}): TransactionData {
  return { id: nextId++, date, description, merchant: '', amount, direction: 'debit', kind: 'expense', categoryId: null, accountId: 1, statementId: null, notes: '', manual: false, bankCategory: '', reimbursed: 0, countedIn: [], ...extra }
}

/** One charge on the given day of each month in a range, e.g. monthly('2026-04', 6, 25, ...). */
function monthly(start: string, months: number, day: number, description: string, amount: number | ((index: number) => number), extra: Partial<TransactionData> = {}) {
  const [year, month] = start.split('-').map(Number)
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 + index, day)).toISOString().slice(0, 10)
    return t(date, description, typeof amount === 'number' ? amount : amount(index), extra)
  })
}

/** A line that only sets how far the data goes. */
const through = (date: string) => t(date, 'TRADER JOES #552', 31.2)

const summary = (rows: TransactionData[], reviewed = {}) => recurringReview(rows, reviewed).items.map(item => [item.type, item.label, item.cadence, item.bill, item.amount])

describe('recurringReview', () => {
  it('lists a new monthly subscription once it has 2 charges a month apart', () => {
    const rows = [...monthly('2026-08', 2, 25, 'HLU*HULUPLUS HULU.COM/BILL', 13.25), through('2026-10-01')]
    const review = recurringReview(rows)
    expect(review.items).toHaveLength(1)
    expect(review.items[0]).toMatchObject({ type: 'new', label: 'Hlu Huluplus', cadence: 'monthly', bill: false, amount: 13.25, since: '2026-08-25', count: 2, yearly: 159, previous: null })
    expect(review.through).toBe('2026-10-01')
    expect(review.yearly).toBe(159)
  })

  it('does not list a single charge, or subscriptions that started more than 6 months before the latest data', () => {
    expect(summary([t('2026-09-25', 'NETFLIX.COM', 15.49), through('2026-10-01')])).toEqual([])
    expect(summary([...monthly('2025-01', 22, 24, 'LEMONADE INSURANCE', 5), through('2026-10-28')])).toEqual([])
  })

  it('leaves out irregular repeats like groceries and takeout', () => {
    const days = ['2026-06-02', '2026-06-05', '2026-06-19', '2026-07-01', '2026-07-03', '2026-07-30', '2026-08-04', '2026-08-29', '2026-09-02']
    expect(summary(days.map((day, index) => t(day, 'AplPay UBER EATS help.uber.com', 20 + index)))).toEqual([])
    expect(summary(days.map(day => t(day, 'WHOLEFDS WSL 10216 SEATTLE WA', 37.23)))).toEqual([])
  })

  it('calls a monthly charge with a changing amount a bill, once it has 3 charges', () => {
    const amounts = [79, 139, 99]
    expect(summary([...monthly('2026-07', 2, 8, 'ClassPass', i => amounts[i]), through('2026-09-01')])).toEqual([])
    const review = recurringReview([...monthly('2026-07', 3, 8, 'ClassPass', i => amounts[i]), through('2026-09-10')])
    expect(review.items[0]).toMatchObject({ type: 'new', label: 'Classpass', bill: true, low: 79, high: 139, amount: 105.67, count: 3, yearly: 1268 })
  })

  it('does not call quarterly or weekly charges with changing amounts bills', () => {
    const quarterly = ['2026-01-10', '2026-04-11', '2026-07-12', '2026-10-10'].map((day, index) => t(day, 'SAFEWAY SEATTLE', 20 + index))
    expect(summary(quarterly)).toEqual([])
  })

  it('needs 3 quarterly or 4 weekly charges of the same amount, but only 2 yearly ones', () => {
    expect(summary([t('2026-04-11', 'COMET TAVERN', 60.95), t('2026-07-12', 'COMET TAVERN', 60.95)])).toEqual([])
    expect(summary(['2026-01-05', '2026-04-05', '2026-07-05'].map(day => t(day, 'WATER DISTRICT', 80)))).toEqual([['new', 'Water District', 'quarterly', false, 80]])
    expect(summary(['2026-09-01', '2026-09-08', '2026-09-15'].map(day => t(day, 'FARMERS MARKET BOX', 25)))).toEqual([])
    expect(summary(['2026-09-01', '2026-09-08', '2026-09-15', '2026-09-22'].map(day => t(day, 'FARMERS MARKET BOX', 25)))).toEqual([['new', 'Farmers Market', 'weekly', false, 25]])
    const yearly = recurringReview([t('2025-12-01', 'COSTCO ANNUAL RENEWAL', 65), t('2026-12-02', 'COSTCO ANNUAL RENEWAL', 65)])
    expect(yearly.items[0]).toMatchObject({ type: 'new', cadence: 'yearly', amount: 65, since: '2025-12-01', yearly: 65 })
  })

  it('lists a price increase once the new price has charged twice', () => {
    const rows = [...monthly('2025-01', 21, 5, 'LEMONADE INSURANCE', i => (i < 19 ? 5 : 7.5)), through('2026-10-06')]
    const review = recurringReview(rows)
    expect(review.items).toHaveLength(1)
    expect(review.items[0]).toMatchObject({ type: 'price-up', amount: 7.5, previous: 5, since: '2026-08-05', count: 2, yearly: 30 })
    // One charge at the new price isn't enough yet.
    expect(summary(rows.slice(0, 20).concat(through('2026-09-06')))).toEqual([])
  })

  it('ignores price drops', () => {
    expect(summary(monthly('2025-01', 21, 5, 'LEMONADE INSURANCE', i => (i < 19 ? 7.5 : 5)))).toEqual([])
  })

  it('hides what you said "Got it" to, until its price goes up', () => {
    const rows = monthly('2026-07', 3, 25, 'SPOTIFY USA', 11.99)
    const [item] = recurringReview(rows).items
    expect(reviewedValue(item)).toBe(1199)
    expect(summary(rows, { [item.key]: 1199 })).toEqual([])
    // It's been around for a while, then goes up: listed again as a price increase.
    const later = [...monthly('2026-01', 8, 25, 'SPOTIFY USA', 11.99), ...monthly('2026-09', 2, 25, 'SPOTIFY USA', 12.99)]
    expect(summary(later, { [item.key]: 1199 })).toEqual([['price-up', 'Spotify', 'monthly', false, 12.99]])
    expect(summary(later, { [item.key]: 1299 })).toEqual([])
  })

  it('remembers a bill by name, whatever its amount', () => {
    const rows = monthly('2026-07', 3, 8, 'VERIZON WIRELESS PAYMENTS', i => [71.94, 80.1, 75.5][i])
    const [item] = recurringReview(rows).items
    expect(reviewedValue(item)).toBe(0)
    expect(summary(rows, { [item.key]: 0 })).toEqual([])
  })

  it('leaves out stopped subscriptions', () => {
    expect(summary([...monthly('2026-05', 2, 25, 'HLU*HULUPLUS', 13.25), through('2026-10-30')])).toEqual([])
  })

  it('does not call a charge stopped because its account is behind the others', () => {
    const rows = [...monthly('2026-05', 2, 25, 'HLU*HULUPLUS', 13.25, { accountId: 2 }), through('2026-10-30')]
    expect(summary(rows)).toEqual([['new', 'Hlu Huluplus', 'monthly', false, 13.25]])
  })

  it('finds one subscription among other charges at the same merchant, with 3 charges', () => {
    const orders = ['2026-06-03', '2026-06-20', '2026-07-09', '2026-08-02', '2026-08-15'].map((day, index) => t(day, 'AMZN Mktp US*2K4', 12 + index * 7))
    const prime = monthly('2026-06', 3, 14, 'Amazon Prime*1A2B3', 14.99)
    const review = recurringReview([...orders, ...prime])
    expect(review.items).toHaveLength(1)
    expect(review.items[0]).toMatchObject({ key: 'amazon@1499', label: 'Amazon', amount: 14.99, cadence: 'monthly', charges: prime.map(row => ({ id: row.id, date: row.date, amount: 14.99 })) })
  })

  it('counts a payment app only when the same amount repeats 3 times on a rhythm', () => {
    expect(summary(monthly('2026-07', 2, 1, 'Zelle payment to JOHN', 1200))).toEqual([])
    const review = recurringReview(monthly('2026-07', 3, 1, 'Zelle payment to JOHN', 1200))
    expect(review.items[0]).toMatchObject({ key: 'zelle@120000', label: 'Zelle', amount: 1200, yearly: 14400 })
  })

  it('skips transfers, income, refunds and charges paid back in full', () => {
    expect(summary(monthly('2026-07', 3, 1, 'AUTOPAY PAYMENT', 500, { kind: 'transfer' }))).toEqual([])
    expect(summary(monthly('2026-07', 3, 1, 'PAYROLL', 500, { direction: 'credit', kind: 'income' }))).toEqual([])
    expect(summary(monthly('2026-07', 3, 1, 'GYM SHARED', 60, { reimbursed: 60 }))).toEqual([])
  })

  it('lists newest first and adds up the yearly cost', () => {
    const review = recurringReview([...monthly('2026-06', 3, 25, 'HLU*HULUPLUS', 13.25), ...monthly('2026-07', 3, 27, 'ASTOUND TEL', 40)])
    expect(review.items.map(item => item.label)).toEqual(['Astound Tel', 'Hlu Huluplus'])
    expect(review.yearly).toBe(639)
  })

  it('works on no data', () => {
    expect(recurringReview([])).toEqual({ items: [], through: '', yearly: 0 })
  })
})

describe('perYear', () => {
  it('counts charges in a year', () => {
    expect([perYear('weekly'), perYear('monthly'), perYear('quarterly'), perYear('yearly')]).toEqual([52, 12, 4, 1])
  })
})
