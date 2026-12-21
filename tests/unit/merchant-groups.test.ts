import { describe, expect, it } from 'vitest'
import { builtInGroup, groupId, listGroups, merchantGrouping, suggestGroups, suggestionKey } from '@/lib/merchant-groups'
import { merchantKey } from '@/lib/similar'

describe('builtInGroup', () => {
  it('groups delivery and ride apps, keeping Uber rides and Uber Eats apart', () => {
    const keys = ['DOORDASH*THAI GINGER', 'DOORDASH*CHIPOTLE', 'UBER *TRIP', 'UBER *EATS', 'LYFT *RIDE TUE 5PM', 'INSTACART*SAFEWAY', 'COSTCO WHSE #0001']
    expect(keys.map(text => builtInGroup(merchantKey(text)))).toEqual(['DoorDash', 'DoorDash', 'Uber', 'Uber Eats', 'Lyft', 'Instacart', null])
  })
})

describe('merchantGrouping', () => {
  it('uses your groups first, then the built-in ones', () => {
    const grouping = merchantGrouping([
      { merchant: 'costco whse', name: 'Costco' },
      { merchant: 'costco gas', name: 'Costco' },
      { merchant: 'doordash dashpas', name: '' },
      { merchant: 'uber trip', name: 'Rides' },
    ])
    expect(grouping.keyOf('costco gas')).toBe(groupId('Costco'))
    expect(grouping.nameOf('costco whse')).toBe('Costco')
    expect(grouping.keyOf('doordash thai')).toBe('group:doordash')
    // Taken out of the DoorDash group: on its own.
    expect(grouping.keyOf('doordash dashpas')).toBe('doordash dashpas')
    expect(grouping.nameOf('uber trip')).toBe('Rides')
    expect(grouping.keyOf('safeway')).toBe('safeway')
    expect(grouping.keptApart).toEqual(['doordash dashpas'])
  })

  it('a group of one renames a merchant', () => {
    expect(merchantGrouping([{ merchant: 'seattle city', name: 'City Light' }]).nameOf('seattle city')).toBe('City Light')
  })
})

describe('listGroups', () => {
  it('lists your groups, and built-in ones only for merchants you have', () => {
    const groups = listGroups([{ merchant: 'costco whse', name: 'Costco' }, { merchant: 'costco gas', name: 'Costco' }], ['doordash thai', 'doordash chipotle', 'costco whse', 'safeway'])
    expect(groups).toEqual([
      { id: 'group:costco', name: 'Costco', members: ['costco whse', 'costco gas'], builtIn: false },
      { id: 'group:doordash', name: 'DoorDash', members: ['doordash thai', 'doordash chipotle'], builtIn: true },
    ])
  })

  it('counts a built-in group you edited as yours', () => {
    const [group] = listGroups([{ merchant: 'doordash thai', name: 'DoorDash' }], ['doordash thai', 'doordash chipotle'])
    expect(group).toMatchObject({ members: ['doordash thai', 'doordash chipotle'], builtIn: false })
  })
})

describe('suggestGroups', () => {
  const keys = ['costco whse', 'trader joe', 'costco gas', 'starbuck', 'starbuck mobile', 'seattle city', 'seattle parking', 'city market', 'city parking', 'venmo', 'doordash thai', 'doordash chipotle']

  it('suggests names that start with the same distinctive word, biggest first', () => {
    expect(suggestGroups(keys, [], new Set()).map(s => s.members)).toEqual([['costco whse', 'costco gas'], ['starbuck', 'starbuck mobile'], ['seattle city', 'seattle parking']])
  })

  it('leaves out grouped merchants and suggestions you kept separate', () => {
    const suggestions = suggestGroups(keys, [{ merchant: 'costco whse', name: 'Costco' }], new Set([suggestionKey(['starbuck mobile', 'starbuck'])]))
    expect(suggestions.map(s => s.members)).toEqual([['seattle city', 'seattle parking']])
  })

  it('suggests again when a new name joins a kept-separate pair', () => {
    const kept = new Set([suggestionKey(['starbuck', 'starbuck mobile'])])
    expect(suggestGroups([...keys, 'starbuck reserve'], [], kept).map(s => s.members)).toContainEqual(['starbuck', 'starbuck mobile', 'starbuck reserve'])
  })
})
