// How amounts are shown. Each Wallet has one home currency, picked when the account is created.
// Amounts are never converted: the currency only decides the symbol and the digit grouping.
//
// Grouping is US style (1,234,567.89) for every currency except the Indian rupee, which uses
// Indian grouping (₹12,34,567.89, and lakh/crore when shortened). It depends only on the
// currency, not on the device, so the phone and the computer always show the same thing.

/** The currencies offered when creating an account. Limited to these two for now. */
export const CURRENCIES = [
  { code: 'USD', name: 'US dollar' },
  { code: 'INR', name: 'Indian rupee' },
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
