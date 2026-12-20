import { describe, expect, it } from 'vitest'
import { CURRENCIES, localeFor, makeMoney, stripMoney } from '@/lib/money'

describe('home currency formatting', () => {
  it('offers only US dollars and Indian rupees for now', () => {
    expect(CURRENCIES.map(c => c.code)).toEqual(['USD', 'INR'])
  })

  it('uses US grouping for dollars', () => {
    expect(makeMoney('USD').exact.format(1234567.5)).toBe('$1,234,567.50')
    expect(makeMoney('USD').whole.format(1234567.5)).toBe('$1,234,568')
    expect(makeMoney('USD').compact.format(1234567)).toBe('$1.2M')
  })

  it('uses Indian grouping for rupees, and lakh/crore when shortened', () => {
    expect(localeFor('INR')).toBe('en-IN')
    expect(makeMoney('INR').exact.format(1234567.5)).toBe('₹12,34,567.50')
    expect(makeMoney('INR').whole.format(123456789)).toBe('₹12,34,56,789')
    expect(makeMoney('INR').compact.format(1234567)).toBe('₹12.3L')
  })

  it('gives the symbol for amount inputs and a typographic minus', () => {
    expect(makeMoney('INR').symbol).toBe('₹')
    expect(makeMoney('USD').symbol).toBe('$')
    expect(makeMoney('USD').signed(-1234.6)).toBe('−$1,235')
  })

  it('falls back to dollars for a currency that isn’t offered', () => {
    expect(makeMoney('XYZ').currency).toBe('USD')
    expect(makeMoney('EUR').currency).toBe('USD')
  })

  it('strips symbols and separators from typed amounts', () => {
    expect(stripMoney('₹1,23,456.50')).toBe('123456.50')
    expect(stripMoney(' € 1,234 ')).toBe('1234')
    expect(stripMoney('-$12.00')).toBe('-12.00')
  })
})
