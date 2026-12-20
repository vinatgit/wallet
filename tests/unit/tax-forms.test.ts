import { describe, expect, it } from 'vitest'
import { taxFormsFor } from '@/lib/tax-forms'

describe('tax return wording by home currency', () => {
  it('keeps US calendar years and forms for dollars', () => {
    const us = taxFormsFor('USD')
    expect(us.yearLabel(2025)).toBe('2025')
    expect(us.yearTitle(2025)).toBe('2025 tax year')
    expect(us.wages.label).toBe('W-2 wages')
    expect(us.taxPaid.subtitle).toBe('Federal and state')
    expect(us.currentYear(new Date(2026, 1, 15))).toBe(2026)
  })

  it('uses Indian financial years (April to March) and forms for rupees', () => {
    const india = taxFormsFor('INR')
    expect(india.yearLabel(2025)).toBe('FY 2025–26')
    expect(india.yearLabel(2099)).toBe('FY 2099–00')
    expect(india.axisLabel(2005)).toBe('FY05–06')
    expect(india.wages.label).toBe('Salary')
    expect(india.wages.hint).toContain('Form 16')
    expect(india.taxPaid.hint).toContain('TDS')
    expect(india.currentYear(new Date(2026, 2, 31))).toBe(2025)
    expect(india.currentYear(new Date(2026, 3, 1))).toBe(2026)
  })
})
