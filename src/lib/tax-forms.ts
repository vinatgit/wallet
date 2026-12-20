// How the Tax returns section talks about a year's return. The home currency decides the country:
// rupee Wallets follow India (financial year April–March, Form 16 / AIS), every other Wallet the US
// (calendar year, W-2 / Form 1040). Only the wording and the year labels differ; the saved figures
// are the same four amounts plus other income lines either way.

export type TaxForms = {
  /** "2025" in the US, "FY 2025–26" in India. A return is saved under the year it starts in. */
  yearLabel: (year: number) => string
  /** Shorter, under the chart's bars: "2025" or "FY25–26". */
  axisLabel: (year: number) => string
  /** Chart tooltip title, e.g. "2025 tax year" or "FY 2025–26". */
  yearTitle: (year: number) => string
  /** The tax year that has started by `today`: the calendar year, or the financial year from April. */
  currentYear: (today?: Date) => number
  /** `name` is how an error message refers to the box. */
  wages: { label: string; name: string; hint: string }
  interestIncome: { hint: string }
  capitalGains: { hint: string }
  taxPaid: { hint: string; subtitle: string }
  otherIncomePlaceholder: string
  notesPlaceholder: string
  /** What a return holds, for the empty state. */
  summary: string
  /** The same, shorter, for the Add data card. */
  cardSummary: string
}

const us: TaxForms = {
  yearLabel: year => String(year),
  axisLabel: year => String(year),
  yearTitle: year => `${year} tax year`,
  currentYear: (today = new Date()) => today.getFullYear(),
  wages: { label: 'W-2 wages', name: 'W-2 wages', hint: 'Box 1 of your W-2s, added together' },
  interestIncome: { hint: '1099-INT, Form 1040 line 2b' },
  capitalGains: { hint: 'Net gain, Form 1040 line 7. Enter a loss as negative' },
  taxPaid: { hint: 'Total federal + state income tax for the year', subtitle: 'Federal and state' },
  otherIncomePlaceholder: 'e.g. Dividends, Rental, 1099-NEC',
  notesPlaceholder: 'Optional, e.g. filed jointly',
  summary: 'W-2 wages, interest, capital gains and the tax you paid',
  cardSummary: 'A year’s wages, interest, capital gains and tax paid',
}

const twoDigits = (year: number) => String(year % 100).padStart(2, '0')
const financialYear = (year: number) => `FY ${year}–${twoDigits(year + 1)}`

const india: TaxForms = {
  yearLabel: financialYear,
  axisLabel: year => `FY${twoDigits(year)}–${twoDigits(year + 1)}`,
  yearTitle: financialYear,
  // April (month 3) starts a new financial year.
  currentYear: (today = new Date()) => (today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1),
  wages: { label: 'Salary', name: 'salary', hint: 'Gross salary, Form 16 Part B (Form 130 from FY 2026–27)' },
  interestIncome: { hint: 'Savings and FD interest, as shown in your AIS' },
  capitalGains: { hint: 'Short- and long-term gains combined, net. Enter a loss as negative' },
  taxPaid: { hint: 'TDS + advance tax + self-assessment tax, from Form 26AS / AIS', subtitle: 'TDS, advance and self-assessment' },
  otherIncomePlaceholder: 'e.g. Rent, Dividends, Freelance',
  notesPlaceholder: 'Optional, e.g. new regime',
  summary: 'salary, interest, capital gains and the tax you paid',
  cardSummary: 'A financial year’s salary, interest, capital gains and tax paid',
}

export const taxFormsFor = (currency: string): TaxForms => (currency === 'INR' ? india : us)
