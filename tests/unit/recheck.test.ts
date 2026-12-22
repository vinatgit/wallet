import { describe, expect, it } from 'vitest'
import { learnFromHistory, type ResolveOptions } from '@/lib/learning'
import { planRecheck, type SavedStatement } from '@/lib/recheck'
import type { ParsedTransaction, SkippedRow } from '@/lib/statement-import'
import type { TransactionData } from '@/lib/wallet-data'

const options: ResolveOptions = { categoryIds: new Map([['dining', 1], ['travel', 2]]), platformLimit: 100 }

const parsed = (description: string, over: Partial<ParsedTransaction> = {}): ParsedTransaction =>
  ({ date: '2026-05-01', description, amount: 20, direction: 'debit', kind: 'expense', category: '', ...over })
const declined = (row: ParsedTransaction): SkippedRow => ({ line: 1, values: [], reason: 'Declined, never charged', row })
let nextId = 1
const saved = (row: ParsedTransaction, over: Partial<TransactionData> = {}): TransactionData => ({
  id: nextId++, date: row.date, description: row.description, merchant: '', amount: row.amount, direction: row.direction, kind: row.kind,
  categoryId: null, accountId: 1, statementId: 1, notes: '', manual: false, bankCategory: '', reimbursed: 0, ...over,
})
const file = (id: number, transactions: ParsedTransaction[], skipped: SkippedRow[] = [], accountId = 1): SavedStatement => ({ id, accountId, name: `${id}.csv`, parsed: { transactions, skipped } })
const plan = (transactions: TransactionData[], files: SavedStatement[], statementId: number | null = null) =>
  planRecheck(transactions, files, learnFromHistory(transactions), options, statementId)

describe('planRecheck', () => {
  it('finds nothing when the files still match, even if rules would now choose another category', () => {
    const diner = parsed('LOCAL DINER')
    const old = saved(diner, { categoryId: 2 })
    const uncategorized = saved(parsed('LOCAL DINER', { date: '2026-05-02' }))
    // Your later choices would file it under Dining today.
    const rules = [3, 4].map(n => saved(parsed('LOCAL DINER', { date: `2026-05-0${n}` }), { categoryId: 1, manual: true }))
    const rows = [old, uncategorized, ...rules]
    expect(plan(rows, [file(1, rows.map(t => parsed('LOCAL DINER', { date: t.date })))]).items).toEqual([])
  })

  it('removes declined charges even if you categorized them, but holds back reimbursed ones and notes', () => {
    const [tickets, hotel, taxi, shoes] = ['TICKETS', 'HOTEL', 'TAXI', 'SHOES'].map(name => parsed(name))
    const rows = [saved(tickets, { categoryId: 2 }), saved(hotel, { categoryId: 2, manual: true }), saved(taxi, { reimbursed: 5 }), saved(shoes, { notes: 'Returned?' })]
    const { items } = plan(rows, [file(1, [], [tickets, hotel, taxi, shoes].map(declined))])
    expect(items.map(item => [item.before!.description, item.type, item.reason, item.heldBecause])).toEqual([
      ['TICKETS', 'remove', 'Declined, never charged', ''],
      ['HOTEL', 'remove', 'Declined, never charged', ''],
      ['TAXI', 'remove', 'Declined, never charged', 'you marked it reimbursed'],
      ['SHOES', 'remove', 'Declined, never charged', 'you wrote a note on it'],
    ])
  })

  it('keeps the real charge when a declined one was identical, preferring the one you categorized', () => {
    const tickets = parsed('TICKETS')
    const rows = [saved(tickets, { manual: true, categoryId: 2 }), saved(tickets)]
    const { items } = plan(rows, [file(1, [tickets], [declined(tickets)])])
    expect(items.map(item => [item.type, item.transactionId])).toEqual([['remove', rows[1].id]])
  })

  it('counts rows shared by overlapping files once, and keeps what another file still has', () => {
    const coffee = parsed('COFFEE')
    expect(plan([saved(coffee)], [file(1, [coffee]), file(2, [coffee])]).items).toEqual([])
    expect(plan([saved(coffee)], [file(1, []), file(2, [coffee])]).items).toEqual([])
  })

  it('leaves transactions alone when their file cannot be read', () => {
    const result = plan([saved(parsed('COFFEE'))], [{ id: 1, accountId: 1, name: 'gone.csv', parsed: null }])
    expect(result).toEqual({ items: [], filesRead: 0, unreadable: ['gone.csv'] })
  })

  it('adds missing rows with a category from today’s rules, and says which have none', () => {
    const history = [1, 2].map(n => saved(parsed('LOCAL DINER', { date: `2026-04-0${n}`, amount: n }), { categoryId: 1, manual: true }))
    const { items } = plan(history, [file(1, [...history.map(t => parsed('LOCAL DINER', { date: t.date, amount: t.amount })), parsed('LOCAL DINER'), parsed('MYSTERY')])])
    expect(items.map(item => [item.after!.description, item.type, item.after!.categoryId, item.source, item.uncategorized])).toEqual([
      ['LOCAL DINER', 'add', 1, 'merchant', false],
      ['MYSTERY', 'add', null, null, true],
    ])
  })

  it('changes a type, keeping a category where there is one', () => {
    const fee = parsed('ANNUAL', { kind: 'fee' })
    const zelle = parsed('SOMEONE', { kind: 'expense' })
    const own = parsed('MY OTHER BANK', { kind: 'transfer' })
    const rows = [
      saved(fee, { kind: 'expense', categoryId: 2 }),
      saved(zelle, { kind: 'transfer' }),
      saved(own, { kind: 'expense', categoryId: 1 }),
      saved(parsed('PLAIN', { kind: 'fee' }), { kind: 'expense' }),
      saved(parsed('VENMO CHOSEN'), { kind: 'transfer', manual: true }),
      saved(parsed('CHOSEN FEE'), { categoryId: 2, manual: true }),
    ]
    const { items } = plan(rows, [file(1, [fee, zelle, own, parsed('PLAIN', { kind: 'fee' }), parsed('VENMO CHOSEN'), parsed('CHOSEN FEE', { kind: 'fee' })])])
    const by = Object.fromEntries(items.map(item => [item.before!.description, item]))
    expect(by.ANNUAL).toMatchObject({ after: { kind: 'fee', categoryId: 2 }, heldBecause: '' })
    expect(by.SOMEONE).toMatchObject({ after: { kind: 'expense', categoryId: null }, uncategorized: true, heldBecause: '' })
    expect(by['MY OTHER BANK']).toMatchObject({ after: { kind: 'transfer', categoryId: null }, heldBecause: 'it would lose its category' })
    // You chose Transfer yourself. A fee that keeps your category is fine, though.
    expect(by['VENMO CHOSEN']).toMatchObject({ heldBecause: 'you chose its category' })
    expect(by['CHOSEN FEE']).toMatchObject({ after: { kind: 'fee', categoryId: 2 }, heldBecause: '' })
    // It was uncategorized before, so it isn't counted as newly uncategorized.
    expect(by.PLAIN).toMatchObject({ after: { kind: 'fee', categoryId: null }, uncategorized: false })
  })

  it('follows a transaction whose description is now read differently, keeping its category', () => {
    const row = saved(parsed('DINR'), { categoryId: 1 })
    const { items } = plan([row], [file(1, [parsed('LOCAL DINER')])])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ type: 'change', transactionId: row.id, after: { description: 'LOCAL DINER', categoryId: 1 }, heldBecause: '' })
    // Two candidates: no guessing.
    const unsure = plan([row], [file(1, [parsed('LOCAL DINER'), parsed('OTHER DINER')])])
    expect(unsure.items.map(item => item.type).sort()).toEqual(['add', 'add', 'remove'])
  })

  it('can look at one import, still counting the account’s other files', () => {
    const a = parsed('A')
    const b = parsed('B')
    const rows = [saved(a), saved(b, { statementId: 2 })]
    const files = [file(1, []), file(2, [], [declined(b)])]
    expect(plan(rows, files, 2).items.map(item => item.id)).toEqual([`remove:${rows[1].id}`])
    expect(plan(rows, files).items).toHaveLength(2)
    expect(plan(rows, [file(1, [a]), file(2, [a, b])], 1).items).toEqual([])
  })
})
