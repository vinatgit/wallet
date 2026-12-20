// How amounts are shown. Each Wallet has one home currency, picked when the account is created.
// Amounts are never converted: the currency only decides the symbol and the digit grouping.
//
// Grouping is US style (1,234,567.89) for every currency except the Indian rupee, which uses
// Indian grouping (₹12,34,567.89, and lakh/crore when shortened). It depends only on the
// currency, not on the device, so the phone and the computer always show the same thing.

/** The currencies offered when creating an account, most common first. */
export const CURRENCIES = [
  { code: 'USD', name: 'US dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'British pound' },
  { code: 'INR', name: 'Indian rupee' },
  { code: 'CAD', name: 'Canadian dollar' },
  { code: 'AUD', name: 'Australian dollar' },
  { code: 'NZD', name: 'New Zealand dollar' },
  { code: 'SGD', name: 'Singapore dollar' },
  { code: 'HKD', name: 'Hong Kong dollar' },
  { code: 'JPY', name: 'Japanese yen' },
  { code: 'CNY', name: 'Chinese yuan' },
  { code: 'KRW', name: 'South Korean won' },
  { code: 'CHF', name: 'Swiss franc' },
  { code: 'SEK', name: 'Swedish krona' },
  { code: 'NOK', name: 'Norwegian krone' },
  { code: 'DKK', name: 'Danish krone' },
  { code: 'PLN', name: 'Polish złoty' },
  { code: 'AED', name: 'UAE dirham' },
  { code: 'SAR', name: 'Saudi riyal' },
  { code: 'ZAR', name: 'South African rand' },
  { code: 'BRL', name: 'Brazilian real' },
  { code: 'MXN', name: 'Mexican peso' },
  { code: 'IDR', name: 'Indonesian rupiah' },
  { code: 'MYR', name: 'Malaysian ringgit' },
  { code: 'THB', name: 'Thai baht' },
  { code: 'PHP', name: 'Philippine peso' },
  { code: 'PKR', name: 'Pakistani rupee' },
  { code: 'BDT', name: 'Bangladeshi taka' },
  { code: 'LKR', name: 'Sri Lankan rupee' },
  { code: 'NPR', name: 'Nepalese rupee' },
] as const

export const DEFAULT_CURRENCY = 'USD'

export const isCurrency = (code: string) => CURRENCIES.some(currency => currency.code === code)

/** The locale whose digit grouping a currency uses. */
export const localeFor = (currency: string) => (currency === 'INR' ? 'en-IN' : 'en-US')

export type Money = {
  currency: string
  /** Rounded to whole units, e.g. $1,235. */
  whole: Intl.NumberFormat
  /** Shortened for chart labels, e.g. $1.2M or ₹12.3L. */
  compact: Intl.NumberFormat
  /** With the currency's usual decimals, e.g. $1,234.56. */
  exact: Intl.NumberFormat
  /** The symbol on its own, for amount inputs, e.g. $ or CA$. */
  symbol: string
  /** Whole units with a typographic minus for negatives, e.g. −$1,235. */
  signed: (value: number) => string
}

export function makeMoney(currency: string): Money {
  const code = isCurrency(currency) ? currency : DEFAULT_CURRENCY
  const locale = localeFor(code)
  const exact = new Intl.NumberFormat(locale, { style: 'currency', currency: code })
  const whole = new Intl.NumberFormat(locale, { style: 'currency', currency: code, maximumFractionDigits: 0 })
  return {
    currency: code,
    whole,
    compact: new Intl.NumberFormat(locale, { style: 'currency', currency: code, notation: 'compact', maximumFractionDigits: 1 }),
    exact,
    symbol: exact.formatToParts(0).find(part => part.type === 'currency')?.value ?? code,
    signed: value => `${value < 0 ? '−' : ''}${whole.format(Math.abs(value))}`,
  }
}

/** Removes currency symbols, thousands separators and spaces from a typed or imported amount. */
export const stripMoney = (text: string) => text.replace(/[\p{Sc},\s]/gu, '')
