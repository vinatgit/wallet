import { describe, expect, it } from 'vitest'
import { isManual } from '@/lib/wallet-data'

describe('isManual', () => {
  it('treats rows updated more than 5 seconds after they were created as edited by you', () => {
    expect(isManual({ createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:05Z' })).toBe(false)
    expect(isManual({ createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:06Z' })).toBe(true)
  })
})
