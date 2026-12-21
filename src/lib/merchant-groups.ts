// Merchant groups: several bank names shown as one merchant, with one total. "COSTCO WHSE" and
// "COSTCO GAS" can be one Costco. Groups only change how merchants are shown and added up on the
// Overview and in the Merchant filter; category rules and learning keep using each bank name on
// its own, since two names for one merchant can be two different uses (groceries and gas).

import { platformOf } from './similar'

/** One stored row: a merchant key and its group's name ('' keeps it on its own). */
export type MerchantGroupEdit = { merchant: string; name: string }

/**
 * Apps whose bank names carry the restaurant or ride after them ("DOORDASH*THAI GINGER"), so
 * each order would otherwise be its own merchant. Uber rides and Uber Eats stay apart.
 */
const BUILT_IN: { name: string; matches: (key: string) => boolean }[] = [
  { name: 'DoorDash', matches: key => /^doordash\b/.test(key) },
  { name: 'Grubhub', matches: key => /^grubhub\b/.test(key) },
  { name: 'Instacart', matches: key => /^instacart\b/.test(key) },
  { name: 'Lyft', matches: key => /^lyft\b/.test(key) },
  { name: 'Uber Eats', matches: key => /^uber eat/.test(key) },
  { name: 'Uber', matches: key => /^uber\b/.test(key) && !/^uber eat/.test(key) },
]

/** The built-in group a merchant key falls in, or null. */
export const builtInGroup = (key: string) => BUILT_IN.find(group => group.matches(key))?.name ?? null

/** The id a group goes by in filters: "group:costco". Merchant keys never start with "group:". */
export const groupId = (name: string) => `group:${name.trim().toLowerCase()}`

/**
 * Resolves merchant keys to groups: your own rows first (an empty name keeps a merchant on its
 * own), then the built-in groups.
 */
export function merchantGrouping(edits: MerchantGroupEdit[]) {
  const saved = new Map(edits.map(edit => [edit.merchant, edit.name.trim()]))
  /** The group's name for a merchant key, or null when it stands on its own. */
  const nameOf = (key: string): string | null => {
    const name = saved.get(key)
    if (name !== undefined) return name || null
    return builtInGroup(key)
  }
  return {
    nameOf,
    /** The key a merchant is filtered and added up by: its group's id, or its own key. */
    keyOf: (key: string) => {
      const name = nameOf(key)
      return name ? groupId(name) : key
    },
    /** Whether a merchant is in a group because of a built-in rule rather than one of yours. */
    isBuiltIn: (key: string) => !saved.has(key) && builtInGroup(key) !== null,
    /** Merchants you took out of a built-in group. */
    keptApart: edits.filter(edit => !edit.name.trim()).map(edit => edit.merchant),
  }
}

export type GroupSummary = {
  id: string
  name: string
  /** Every bank name in the group that has transactions, or that you put in it. */
  members: string[]
  builtIn: boolean
}

/** The groups to list: yours (even before their merchants have transactions) and built-in ones that apply to your merchants. */
export function listGroups(edits: MerchantGroupEdit[], merchantKeys: string[]): GroupSummary[] {
  const grouping = merchantGrouping(edits)
  const groups = new Map<string, GroupSummary>()
  const add = (key: string) => {
    const name = grouping.nameOf(key)
    if (!name) return
    const id = groupId(name)
    const group = groups.get(id) ?? { id, name, members: [], builtIn: true }
    if (!group.members.includes(key)) group.members.push(key)
    if (!grouping.isBuiltIn(key)) group.builtIn = false
    groups.set(id, group)
  }
  for (const edit of edits) add(edit.merchant)
  for (const key of merchantKeys) add(key)
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// Words that start many unrelated merchants' names, so sharing one says nothing.
const COMMON_FIRST_WORDS = new Set([
  'the', 'city', 'state', 'county', 'bank', 'cafe', 'shop', 'market', 'new', 'san', 'los', 'las', 'saint', 'north', 'south', 'east',
  'west', 'united', 'american', 'first', 'great', 'little', 'big', 'best', 'golden', 'royal', 'star', 'sun', 'blue', 'green', 'red',
  'home', 'house', 'park', 'parking', 'airport', 'hotel', 'transfer', 'atm', 'check', 'fee', 'interest', 'late', 'annual', 'mobile',
])

/** Suggestions are remembered by their merchants, so a dismissed one returns only when a new name joins it. */
export const suggestionKey = (members: string[]) => [...members].sort().join('|')

export type GroupSuggestion = { key: string; members: string[] }

/**
 * Merchants that look like one: two or more bank names that aren't in a group yet and start with
 * the same distinctive word ("costco whse" and "costco gas"). Never merged until you say so.
 * `merchantKeys` comes biggest spend first; so do the members of each suggestion.
 */
export function suggestGroups(merchantKeys: string[], edits: MerchantGroupEdit[], dismissed: Set<string>): GroupSuggestion[] {
  const grouping = merchantGrouping(edits)
  const byWord = new Map<string, string[]>()
  for (const key of merchantKeys) {
    if (grouping.nameOf(key) !== null || grouping.keptApart.includes(key) || platformOf(key)) continue
    const word = key.split(' ')[0]
    if (word.length < 4 || COMMON_FIRST_WORDS.has(word)) continue
    byWord.set(word, [...(byWord.get(word) ?? []), key])
  }
  return [...byWord.values()]
    .filter(members => members.length > 1)
    .map(members => ({ key: suggestionKey(members), members }))
    .filter(suggestion => !dismissed.has(suggestion.key))
}

/** Settings keys that remember a suggestion you kept separate start with this. */
export const KEPT_SEPARATE_PREFIX = 'merchantsKeptSeparate:'
