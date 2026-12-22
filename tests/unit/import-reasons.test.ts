import { describe, expect, it } from 'vitest'
import { countGroups, explainSkipped, statusEvidence } from '@/lib/import-reasons'
import type { ParsedTransaction } from '@/lib/statement-import'

const row = (over: Partial<ParsedTransaction> = {}): ParsedTransaction => ({ date: '2026-10-09', description: 'HARBOR HOTEL', amount: 40, direction: 'debit', kind: 'expense', category: '', ...over })

describe('explainSkipped', () => {
  it('says what each reason means', () => {
    expect(['Declined, never charged', 'Pending, not posted yet', 'Balance line, not a transaction', 'Zero amount', 'No date'].map(reason => explainSkipped({ reason }).group))
      .toEqual(['declined', 'pending', 'balance line', 'zero amount', 'unreadable'])
    expect(explainSkipped({ reason: 'No date' }).detail).toContain('No date.')
  })

  it('sums up the reasons, most common first', () => {
    expect(countGroups(['pending', 'declined', 'declined'])).toBe('2 declined, 1 pending')
  })
})

describe('statusEvidence', () => {
  it('finds the refund that cancels a charge, before a repeat of it', () => {
    const odd = row({ unknownStatus: 'Reversed' })
    expect(statusEvidence(odd, [odd, row({ date: '2026-10-10' }), row({ date: '2026-10-12', direction: 'credit' })])).toEqual({ type: 'opposite', date: '2026-10-12' })
    expect(statusEvidence(odd, [odd, row({ date: '2026-10-10' })])).toEqual({ type: 'repeat', date: '2026-10-10' })
  })

  it('finds nothing for other merchants, amounts, faraway dates or rows as unclear as itself', () => {
    const odd = row({ unknownStatus: 'Other' })
    const others = [row({ description: 'LOCAL DINER' }), row({ amount: 41 }), row({ date: '2026-10-20' }), row({ date: '2026-12-30', direction: 'credit' }), row({ unknownStatus: 'Other' })]
    expect(statusEvidence(odd, [odd, ...others])).toBeNull()
  })
})
