import { describe, expect, it } from 'vitest'
import { DEFAULT_PLATFORM_LIMIT, RECENT_ACCOUNT_CHOICES, RECENT_CHOICES, defaultPlatformLimit, editsByKey, learnFromHistory, listRules, matchesRule, resolveImportRow, type RuleEdit } from '@/lib/learning'
import type { TransactionData } from '@/lib/wallet-data'
import { transaction } from '../helpers/transactions'

/** A row whose category you chose yourself. */
const chosen = (description: string, categoryId: number | null, overrides: Partial<TransactionData> = {}) =>
  transaction({ description, categoryId, manual: true, ...overrides })

/** `count` rows like `chosen`, with different amounts so no amount rule forms. */
const several = (count: number, description: string, categoryId: number) =>
  Array.from({ length: count }, (_, index) => chosen(description, categoryId, { amount: 10 + index }))

const categoryIds = new Map([['groceries', 1], ['dining', 2], ['membership', 3], ['utilities', 4], ['household', 5]])
const options = { categoryIds, platformLimit: DEFAULT_PLATFORM_LIMIT }
const VENMO = 'VENMO            PAYMENT    1047200257360   WEB ID: 3264681992'

const row = (description: string, amount = 20, overrides: Partial<{ direction: 'debit' | 'credit'; kind: TransactionData['kind']; category: string }> = {}) =>
  ({ description, amount, direction: 'debit' as const, kind: 'expense' as const, category: '', ...overrides })

describe('learnFromHistory', () => {
  it('learns only from rows whose category you chose yourself', () => {
    const rules = learnFromHistory([
      chosen('SAFEWAY 1', 1),
      // Filled in by an import: says nothing about what you think.
      ...Array.from({ length: 5 }, () => transaction({ description: 'SAFEWAY', categoryId: 2 })),
      // Chosen, then left uncategorized.
      chosen('MYSTERY SHOP', null),
    ])
    expect(Object.fromEntries(rules.merchants)).toEqual({ safeway: { choice: '1', agree: 1, total: 1 } })
  })

  it('fills in the most common choice for a merchant when at least three in four agree', () => {
    const rules = learnFromHistory([...several(3, 'SAFEWAY', 1), chosen('SAFEWAY', 2, { amount: 99 }), ...several(3, 'CORNER SHOP', 1), ...several(2, 'CORNER SHOP', 2)])
    expect(rules.merchants.get('safeway')).toEqual({ choice: '1', agree: 3, total: 4 })
    expect(rules.merchants.get('corner shop')).toEqual({ choice: null, agree: 3, total: 5 })
  })

  it('remembers Transfer and Income choices too', () => {
    const rules = learnFromHistory([
      transaction({ description: 'BROKERAGE MOVE', kind: 'transfer', manual: true }),
      transaction({ description: 'SIDE GIG LLC', kind: 'income', direction: 'credit', manual: true }),
    ])
    expect(rules.merchants.get('brokerage move')?.choice).toBe('kind:transfer')
    expect(rules.merchants.get('side gig')?.choice).toBe('kind:income')
  })

  it('gives an amount you categorized twice its own rule, apart from the rest of the merchant', () => {
    const rules = learnFromHistory([
      ...Array.from({ length: 10 }, () => chosen('COSTCO WHSE #1', 3, { amount: 79.99 })),
      ...several(6, 'COSTCO WHSE #2', 1),
      // Seen once: not a rule of its own yet.
      chosen('COSTCO WHSE #3', 1, { amount: 250 }),
    ])
    expect(rules.amounts.get('costco whse|debit|7999')).toEqual({ choice: '3', agree: 10, total: 10 })
    expect(rules.amounts.has('costco whse|debit|25000')).toBe(false)
    // Without the $79.99 rows, Costco is plainly Groceries.
    expect(rules.merchants.get('costco whse')).toEqual({ choice: '1', agree: 7, total: 7 })
  })

  it('keeps an amount with mixed choices in the merchant\'s general count', () => {
    const rules = learnFromHistory([chosen('SAFEWAY', 1, { amount: 50 }), chosen('SAFEWAY', 2, { amount: 50 })])
    expect(rules.amounts.get('safeway|debit|5000')?.choice).toBeNull()
    expect(rules.merchants.get('safeway')).toEqual({ choice: null, agree: 1, total: 2 })
  })

  it('never gives a payment app a general rule', () => {
    const rules = learnFromHistory([chosen(VENMO, 4, { amount: 72 }), chosen(VENMO, 4, { amount: 72 }), chosen(VENMO, 2, { amount: 31 }), chosen('ZELLE PAYMENT TO SAM', 2), chosen('Cash App*Lunch', 2)])
    expect([...rules.merchants.keys()]).toEqual([])
    expect([...rules.amounts.keys()]).toEqual(['venmo|debit|7200'])
  })

  it('maps a bank label to the category you move its rows into, once you have done so twice', () => {
    const rules = learnFromHistory([
      chosen('A', 2, { bankCategory: 'Food & Drink' }),
      chosen('B', 2, { bankCategory: ' food & drink ' }),
      transaction({ description: 'C', bankCategory: 'Food & Drink', categoryId: 1 }),
      chosen('D', 5, { bankCategory: 'Shopping' }),
    ])
    expect(Object.fromEntries(rules.bankLabels)).toEqual({ 'food & drink': { choice: '2', agree: 2, total: 2 } })
  })
})

describe('defaultPlatformLimit', () => {
  it('is $100, or ₹10,000 for Indian rupees', () => {
    expect(['USD', 'INR', 'XYZ'].map(defaultPlatformLimit)).toEqual([100, 10_000, 100])
  })
})

describe('resolveImportRow', () => {
  const rules = learnFromHistory([
    ...several(3, 'SAFEWAY', 1),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    ...several(4, 'COSTCO WHSE', 1),
    chosen('CORNER SHOP', 1),
    chosen('CORNER SHOP', 2),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 2, { amount: 14 }),
    chosen(VENMO, 1, { amount: 200 }),
    chosen(VENMO, 2, { amount: 200 }),
    chosen(VENMO, 4, { amount: 300 }),
    chosen(VENMO, 4, { amount: 300 }),
    chosen('X', 5, { bankCategory: 'Shopping' }),
    chosen('Y', 5, { bankCategory: 'Shopping' }),
    chosen('OLD PLACE', 77),
  ])
  const resolve = (...args: Parameters<typeof row>) => resolveImportRow(row(...args), rules, options)

  it('uses your usual category for a merchant', () => {
    expect(resolve('SAFEWAY #3')).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
  })

  it('prefers the rule for the exact amount', () => {
    expect(resolve('COSTCO WHSE #9', 79.99)).toEqual({ kind: 'expense', categoryId: 3, source: 'amount' })
    expect(resolve('COSTCO WHSE #9', 84.99)).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    // Money coming back is not the same charge.
    expect(resolve('COSTCO WHSE #9', 79.99, { direction: 'credit', kind: 'refund' })).toEqual({ kind: 'refund', categoryId: 1, source: 'merchant' })
  })

  it('leaves a merchant uncategorized when your choices for it are mixed, whatever the bank says', () => {
    expect(resolve('CORNER SHOP', 20, { category: 'Groceries' })).toEqual({ kind: 'expense', categoryId: null, source: 'mixed' })
  })

  it('categorizes a payment-app row only by an amount you have categorized twice', () => {
    expect(resolve(VENMO, 72)).toEqual({ kind: 'expense', categoryId: 4, source: 'amount' })
    // Chosen once, never chosen, and (with a higher limit) chosen two different ways.
    expect(resolve(VENMO, 14)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolve(VENMO, 60)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolveImportRow(row(VENMO, 200), rules, { categoryIds, platformLimit: 500 })).toEqual({ kind: 'expense', categoryId: null, source: 'mixed' })
  })

  it('leaves payment-app rows above your limit alone, even with a rule for the amount', () => {
    expect(resolve(VENMO, 300)).toEqual({ kind: 'expense', categoryId: null, source: 'large' })
    expect(resolveImportRow(row(VENMO, 300), rules, { categoryIds, platformLimit: 300 })).toEqual({ kind: 'expense', categoryId: 4, source: 'amount' })
    // The limit is for payment apps only.
    expect(resolve('SAFEWAY', 900)).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    // A transfer the statement itself recognized stays one, with no note.
    expect(resolve('ZELLE PAYMENT TO JANE TESTER', 900, { kind: 'transfer' })).toEqual({ kind: 'transfer', categoryId: null, source: null })
  })

  it('then uses the bank\'s category when you have one of the same name', () => {
    expect(resolve('NEW PLACE', 20, { category: 'Merchandise & Supplies-Groceries' })).toEqual({ kind: 'expense', categoryId: 1, source: null })
  })

  it('then the category you keep moving that bank label into', () => {
    expect(resolve('NEW PLACE', 20, { category: 'shopping' })).toEqual({ kind: 'expense', categoryId: 5, source: 'bank', bankLabel: 'shopping' })
  })

  it('otherwise leaves the row uncategorized, showing the bank\'s label', () => {
    expect(resolve('NEW PLACE', 20, { category: 'Travel' })).toEqual({ kind: 'expense', categoryId: null, source: null, bankLabel: 'Travel' })
    expect(resolve('NEW PLACE')).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolve('#123')).toEqual({ kind: 'expense', categoryId: null, source: null })
  })

  it('ignores a rule for a category you have deleted', () => {
    expect(resolve('OLD PLACE')).toEqual({ kind: 'expense', categoryId: null, source: null })
  })

  it('does not apply bank categories to transfers and income', () => {
    expect(resolve('NEW PLACE', 20, { kind: 'transfer', category: 'Groceries' })).toEqual({ kind: 'transfer', categoryId: null, source: null })
  })
})

describe('rules you set yourself', () => {
  const rules = learnFromHistory([
    ...several(3, 'SAFEWAY', 1),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 4, { amount: 72 }),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    chosen('COSTCO WHSE', 3, { amount: 79.99 }),
    ...several(4, 'COSTCO WHSE', 1),
  ])
  const edit = (merchant: string, choice: string | null, amountCents: number | null = null): RuleEdit => ({ merchant, accountId: null, direction: amountCents === null ? null : 'debit', amountCents, choice })
  const resolve = (edits: RuleEdit[], ...args: Parameters<typeof row>) => resolveImportRow(row(...args), rules, { ...options, edits: editsByKey(edits) })

  it('a pin beats what was learned', () => {
    expect(resolve([edit('safeway', '2')], 'SAFEWAY #3')).toEqual({ kind: 'expense', categoryId: 2, source: 'pinned' })
    expect(resolve([edit('new place', 'kind:transfer')], 'NEW PLACE')).toEqual({ kind: 'transfer', categoryId: null, source: 'pinned' })
  })

  it('an exact amount you learned still beats a pin for the merchant in general', () => {
    expect(resolve([edit('costco whse', '5')], 'COSTCO WHSE #9', 79.99)).toEqual({ kind: 'expense', categoryId: 3, source: 'amount' })
    expect(resolve([edit('costco whse', '5')], 'COSTCO WHSE #9', 12)).toEqual({ kind: 'expense', categoryId: 5, source: 'pinned' })
    expect(resolve([edit('costco whse', '5', 7999)], 'COSTCO WHSE #9', 79.99)).toEqual({ kind: 'expense', categoryId: 5, source: 'pinned' })
  })

  it('a pinned payment-app amount applies above your limit', () => {
    expect(resolve([edit('zelle', '4', 190000)], 'ZELLE PAYMENT TO LANDLORD', 1900)).toEqual({ kind: 'expense', categoryId: 4, source: 'pinned' })
    expect(resolve([edit('zelle', '4', 190000)], 'ZELLE PAYMENT TO LANDLORD', 1950)).toEqual({ kind: 'expense', categoryId: null, source: 'large' })
  })

  it('a rule turned off fills nothing in, even the bank\'s own category', () => {
    expect(resolve([edit('safeway', null)], 'SAFEWAY #3', 20, { category: 'Groceries' })).toEqual({ kind: 'expense', categoryId: null, source: 'off' })
    expect(resolve([edit('venmo', null, 7200)], VENMO, 72)).toEqual({ kind: 'expense', categoryId: null, source: 'off' })
    // Turning off the merchant turns off its amounts too, but not an amount you pinned.
    expect(resolve([edit('costco whse', null)], 'COSTCO WHSE', 79.99)).toEqual({ kind: 'expense', categoryId: null, source: 'off' })
    expect(resolve([edit('costco whse', null), edit('costco whse', '3', 7999)], 'COSTCO WHSE', 79.99)).toEqual({ kind: 'expense', categoryId: 3, source: 'pinned' })
  })

  it('a pin to a deleted category is ignored', () => {
    expect(resolve([edit('safeway', '77')], 'SAFEWAY #3')).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
  })
})

describe('listRules', () => {
  const history = [
    ...several(4, 'COSTCO WHSE #1', 1),
    chosen('COSTCO WHSE #2', 3, { amount: 79.99 }),
    chosen('COSTCO WHSE #2', 3, { amount: 79.99 }),
    chosen('CORNER SHOP', 1, { amount: 3 }),
    chosen('CORNER SHOP', 2, { amount: 4 }),
    chosen(VENMO, 4, { amount: 72 }),
    chosen(VENMO, 4, { amount: 72 }),
    ...several(3, 'SAFEWAY', 1),
  ]
  const rules = learnFromHistory(history)

  it('lists your rules first, then learned, mixed and off, with readable names', () => {
    const edits: RuleEdit[] = [
      { merchant: 'safeway', accountId: null, direction: null, amountCents: null, choice: '2' },
      { merchant: 'corner shop', accountId: null, direction: null, amountCents: null, choice: null },
      { merchant: 'zelle', accountId: null, direction: 'debit', amountCents: 190000, choice: '5' },
    ]
    const listed = listRules(rules, edits, history)
    expect(listed.map(r => [r.key, r.label, r.status, r.choice, r.differs])).toEqual([
      ['safeway', 'Safeway', 'pinned', '2', true],
      ['zelle|debit|190000', 'Zelle', 'pinned', '5', false],
      ['costco whse', 'Costco Whse', 'learned', '1', false],
      ['costco whse|debit|7999', 'Costco Whse', 'learned', '3', false],
      ['venmo|debit|7200', 'Venmo', 'learned', '4', false],
      // The account the made-up rows are in: its choices are too mixed to use.
      ['@1|*', 'An account', 'mixed', null, false],
      ['corner shop', 'Corner Shop', 'off', null, false],
    ])
    expect(listed.find(r => r.key === 'venmo|debit|7200')).toMatchObject({ platform: true, amountCents: 7200, learned: { agree: 2, total: 2 } })
  })

  it('shows a mixed rule as mixed', () => {
    expect(listRules(rules, [], history).find(r => r.key === 'corner shop')).toMatchObject({ status: 'mixed', choice: null })
  })
})

describe('matchesRule', () => {
  it('matches the merchant, and for an amount rule the amount and direction too', () => {
    const rule = { merchant: 'venmo', accountId: null, direction: 'debit' as const, amountCents: 7200 }
    expect(matchesRule(rule, transaction({ description: VENMO, amount: 72 }))).toBe(true)
    expect(matchesRule(rule, transaction({ description: VENMO, amount: 72, direction: 'credit' }))).toBe(false)
    expect(matchesRule(rule, transaction({ description: VENMO, amount: 73 }))).toBe(false)
    expect(matchesRule({ merchant: 'safeway', accountId: null, direction: null, amountCents: null }, transaction({ description: 'SAFEWAY #9', amount: 1 }))).toBe(true)
  })
})

describe('recent choices', () => {
  const day = (index: number) => `2026-${String(1 + Math.floor(index / 28)).padStart(2, '0')}-${String(1 + (index % 28)).padStart(2, '0')}`

  it('counts only your latest choices for a merchant, so a habit change takes over', () => {
    // 30 old Groceries choices, then 16 newer Household ones: all-time that is mixed, recently it is Household.
    const old = Array.from({ length: 30 }, (_, index) => chosen('COSTCO WHSE', 1, { amount: 10 + index, date: `2025-01-${String(1 + (index % 28)).padStart(2, '0')}` }))
    const recent = Array.from({ length: 16 }, (_, index) => chosen('COSTCO WHSE', 5, { amount: 100 + index, date: day(index) }))
    const rule = learnFromHistory([...recent, ...old]).merchants.get('costco whse')
    expect(rule).toEqual({ choice: '5', agree: 16, total: RECENT_CHOICES })
  })

  it('goes blank while new choices are still a minority of the latest ones', () => {
    const old = Array.from({ length: 30 }, (_, index) => chosen('COSTCO WHSE', 1, { amount: 10 + index, date: `2025-01-${String(1 + (index % 28)).padStart(2, '0')}` }))
    const recent = Array.from({ length: 6 }, (_, index) => chosen('COSTCO WHSE', 5, { amount: 100 + index, date: day(index) }))
    expect(learnFromHistory([...old, ...recent]).merchants.get('costco whse')).toEqual({ choice: null, agree: 14, total: RECENT_CHOICES })
  })

  it('keeps the latest choices for an exact amount and an account too', () => {
    const amountRows = [
      ...Array.from({ length: 25 }, (_, index) => chosen('GYM CLUB', 3, { amount: 40, date: `2024-01-${String(1 + (index % 28)).padStart(2, '0')}` })),
      ...Array.from({ length: 20 }, (_, index) => chosen('GYM CLUB', 2, { amount: 40, date: day(index) })),
    ]
    expect(learnFromHistory(amountRows).amounts.get('gym club|debit|4000')).toEqual({ choice: '2', agree: 20, total: RECENT_CHOICES })

    const accountRows = [
      ...Array.from({ length: 60 }, (_, index) => chosen(`OLD SHOP ${index}`, 1, { accountId: 7, date: `2024-02-${String(1 + (index % 28)).padStart(2, '0')}` })),
      ...Array.from({ length: 50 }, (_, index) => chosen(`NEW SHOP ${index}`, 4, { accountId: 7, date: day(index) })),
    ]
    expect(learnFromHistory(accountRows).accounts.get(7)).toEqual({ choice: '4', agree: 50, total: RECENT_ACCOUNT_CHOICES })
  })
})

describe('accounts', () => {
  // Account 7 is a card used almost only for dining; account 8 is mixed.
  // A different merchant for every row, so only the account has anything in common.
  const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet']
  const onCard = (count: number, categoryId: number, accountId = 7) =>
    Array.from({ length: count }, (_, index) => chosen(`${WORDS[index]}${WORDS[categoryId]} ${WORDS[accountId]}`, categoryId, { accountId, amount: 10 + index }))
  const history = [...onCard(9, 2), ...onCard(1, 1), ...onCard(3, 2, 8), ...onCard(2, 1, 8), ...several(3, 'SAFEWAY', 1).map(t => ({ ...t, accountId: 7 }))]
  const rules = learnFromHistory(history)
  const edit = (merchant: string, choice: string | null, accountId: number | null, amountCents: number | null = null): RuleEdit => ({ merchant, accountId, direction: amountCents === null ? null : 'debit', amountCents, choice })
  const resolve = (edits: RuleEdit[], accountId: number | null, ...args: Parameters<typeof row>) =>
    resolveImportRow({ ...row(...args), accountId }, rules, { ...options, edits: editsByKey(edits) })

  it('learns an account\'s usual category only when at least 90% of 5 or more choices agree', () => {
    // 9 of 13 on card 7 are Dining (Safeway counts too): below 90%.
    expect(rules.accounts.get(7)).toEqual({ choice: null, agree: 9, total: 13 })
    const dining = learnFromHistory([...onCard(9, 2), ...onCard(1, 1)])
    expect(dining.accounts.get(7)).toEqual({ choice: '2', agree: 9, total: 10 })
    expect(learnFromHistory(onCard(4, 2)).accounts.has(7)).toBe(false)
  })

  it('uses the account only for merchants nothing is known about, after the bank\'s own category', () => {
    const dining = learnFromHistory([...onCard(9, 2), ...onCard(1, 1), ...several(3, 'SAFEWAY', 1).map(t => ({ ...t, accountId: 9 })), chosen('CORNER SHOP', 1, { accountId: 9 }), chosen('CORNER SHOP', 5, { accountId: 9, amount: 6 })])
    const go = (description: string, category = '') => resolveImportRow({ ...row(description, 20, { category }), accountId: 7 }, dining, options)
    expect(go('NEW PLACE')).toEqual({ kind: 'expense', categoryId: 2, source: 'account' })
    expect(go('SAFEWAY')).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    expect(go('CORNER SHOP')).toEqual({ kind: 'expense', categoryId: null, source: 'mixed' })
    expect(go('NEW PLACE', 'Groceries')).toEqual({ kind: 'expense', categoryId: 1, source: null })
    expect(go(VENMO)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolveImportRow({ ...row('NEW PLACE'), accountId: 8 }, dining, options)).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolveImportRow({ ...row('NEW PLACE', 20, { kind: 'transfer' }), accountId: 7 }, dining, options)).toEqual({ kind: 'transfer', categoryId: null, source: null })
  })

  it('applies a rule you limited to one account only there, ahead of the same rule for every account', () => {
    const edits = [edit('costco whse', '1', null), edit('costco whse', '5', 8)]
    expect(resolve(edits, 8, 'COSTCO WHSE')).toEqual({ kind: 'expense', categoryId: 5, source: 'pinned' })
    expect(resolve(edits, 7, 'COSTCO WHSE')).toEqual({ kind: 'expense', categoryId: 1, source: 'pinned' })
    expect(resolve([edit('costco whse', null, 8)], 8, 'COSTCO WHSE')).toEqual({ kind: 'expense', categoryId: null, source: 'off' })
    expect(resolve([edit('venmo', '4', 8, 26000)], 8, VENMO, 260)).toEqual({ kind: 'expense', categoryId: 4, source: 'pinned' })
    expect(resolve([edit('venmo', '4', 8, 26000)], 7, VENMO, 260)).toEqual({ kind: 'expense', categoryId: null, source: 'large' })
  })

  it('a rule for everything else on an account comes after merchant rules, and can be turned off', () => {
    const edits = [edit('', '5', 8)]
    expect(resolve(edits, 8, 'NEW PLACE', 20, { category: 'Groceries' })).toEqual({ kind: 'expense', categoryId: 5, source: 'pinned' })
    expect(resolve(edits, 8, 'SAFEWAY')).toEqual({ kind: 'expense', categoryId: 1, source: 'merchant' })
    expect(resolve(edits, 7, 'NEW PLACE')).toEqual({ kind: 'expense', categoryId: null, source: null })
    expect(resolve(edits, 8, VENMO, 50)).toEqual({ kind: 'expense', categoryId: null, source: null })
    const dining = learnFromHistory([...onCard(9, 2), ...onCard(1, 1)])
    expect(resolveImportRow({ ...row('NEW PLACE'), accountId: 7 }, dining, { ...options, edits: editsByKey([edit('', null, 7)]) })).toEqual({ kind: 'expense', categoryId: null, source: null })
  })

  it('lists account rules after merchant rules, named after the account', () => {
    const dining = learnFromHistory([...onCard(9, 2), ...onCard(1, 1)])
    const listed = listRules(dining, [edit('costco whse', '5', 8)], [], new Map([[7, 'Amex Gold'], [8, 'Citi']]))
    expect(listed.filter(r => r.accountId !== null).map(r => [r.key, r.label, r.accountId, r.status])).toEqual([
      ['@8|costco whse', 'Costco Whse', 8, 'pinned'],
      ['@7|*', 'Amex Gold', 7, 'learned'],
    ])
    // Last among the learned rules.
    expect(listed.at(-1)?.key).toBe('@7|*')
  })

  it('a rule for everything else on an account covers its uncategorized spending', () => {
    const rule = { merchant: '', accountId: 7, direction: null, amountCents: null }
    expect(matchesRule(rule, transaction({ accountId: 7 }))).toBe(true)
    expect(matchesRule(rule, transaction({ accountId: 7, categoryId: 3 }))).toBe(false)
    expect(matchesRule(rule, transaction({ accountId: 7, kind: 'transfer' }))).toBe(false)
    expect(matchesRule(rule, transaction({ accountId: 8 }))).toBe(false)
    expect(matchesRule({ merchant: 'safeway', accountId: 7, direction: null, amountCents: null }, transaction({ description: 'SAFEWAY', accountId: 8 }))).toBe(false)
  })
})

describe('a rule you add for a merchant\'s first word', () => {
  it('covers every merchant key starting with it, but a full key wins', () => {
    const rules = learnFromHistory([])
    const edits = editsByKey([
      { merchant: 'costco', accountId: null, direction: null, amountCents: null, choice: '1' },
      { merchant: 'costco gas', accountId: null, direction: null, amountCents: null, choice: '5' },
    ])
    const go = (description: string) => resolveImportRow(row(description), rules, { ...options, edits }).categoryId
    expect([go('COSTCO WHSE #1'), go('COSTCO GAS #2'), go('COSTCOMART')]).toEqual([1, 5, null])
    expect(matchesRule({ merchant: 'costco', accountId: null, direction: null, amountCents: null }, transaction({ description: 'COSTCO WHSE #1' }))).toBe(true)
  })
})
