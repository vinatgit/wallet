import { describe, expect, it } from 'vitest'
import { pairReversed } from '@/lib/reversed'
import type { ParsedTransaction } from '@/lib/statement-import'

const row = (over: Partial<ParsedTransaction> = {}): ParsedTransaction => ({ date: '2026-10-09', description: 'BOOK FAIR', amount: 40, direction: 'debit', kind: 'expense', category: '', ...over })
const reversed = (over: Partial<ParsedTransaction> = {}) => row({ reversed: { cancelledOn: null }, ...over })
const dates = (rows: ParsedTransaction[]) => [...pairReversed(rows).values()]

describe('pairReversed', () => {
  it('finds the refund that cancels a reversed charge, also when it is named as one', () => {
    expect(dates([reversed(), row({ date: '2026-10-12', direction: 'credit' })])).toEqual(['2026-10-12'])
    expect(dates([reversed(), row({ date: '2026-10-12', direction: 'credit', description: 'REVERSAL: BOOK FAIR' })])).toEqual(['2026-10-12'])
  })

  it('finds none for another merchant, amount, direction or a faraway date', () => {
    const others = [row({ direction: 'credit', description: 'LOCAL DINER' }), row({ direction: 'credit', amount: 41 }), row(), row({ direction: 'credit', date: '2026-12-30' })]
    expect(dates([reversed(), ...others])).toEqual([null])
  })

  it('lets a refund cancel only one charge, and pairs two rows that are both marked reversed', () => {
    expect(dates([reversed(), reversed(), row({ direction: 'credit' })])).toEqual(['2026-10-09', null])
    expect(dates([reversed(), reversed({ direction: 'credit', date: '2026-10-10' })])).toEqual(['2026-10-10', '2026-10-09'])
  })
})
