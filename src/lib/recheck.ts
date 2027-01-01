import type { MonthShare } from './month-split'
import { applyChoice, choiceOf, isSpendingKind } from './categorize'
import { resolveImportRow, type LearnedRules, type LearnedSource, type ResolveOptions } from './learning'
import { REVERSED_REASON, pairReversed } from './reversed'
import { rowKey, type ParsedTransaction, type SkippedRow } from './statement-import'
import type { TransactionData } from './wallet-data'

// Re-checking past imports: reads the statement files you've imported again, with today's import
// code, and lists what would be different. Nothing here changes data; you review the list first.
//
// Transactions already in Wallet are never recategorized, even if your rules have changed since.
// Rules only fill in a category for rows that are new, or that become spending and have none.
//
// Rows are compared per account, not per file, because overlapping statements share rows: a
// transaction is only surplus when none of the account's files has it any more.

type Row = Pick<TransactionData, 'date' | 'description' | 'amount' | 'direction' | 'kind' | 'categoryId'>

export type SavedStatement = {
  id: number
  accountId: number
  name: string
  /** What the file holds when read today, or null when it's missing or can't be read. */
  parsed: { transactions: ParsedTransaction[]; skipped: SkippedRow[] } | null
  /** Rows (by rowKey) you left out when you imported it. */
  leftOut?: string[]
  /** Reversed rows (by rowKey) you imported anyway. */
  kept?: string[]
}

export type RecheckItem = {
  id: string
  type: 'remove' | 'add' | 'change'
  accountId: number
  /** The import it belongs to, for a new row the first one that has it. */
  statementId: number
  /** The transaction being removed or changed; null for a new one. */
  transactionId: number | null
  before: Row | null
  after: Row | null
  /** The bank's own category label, for a new row. */
  bankCategory: string
  /** Why the row goes, e.g. "Declined, never charged", or why a missing one is missing. */
  reason: string
  /** Where a newly filled in category came from (see src/lib/learning.ts). */
  source: LearnedSource | null
  bankLabel: string
  unknownStatus: string
  /** Your own work on the transaction. */
  handSet: boolean
  reimbursed: number
  countedIn: MonthShare[]
  hasNotes: boolean
  /** A new or newly changed row left without a category. */
  uncategorized: boolean
  /**
   * Why it isn't applied unless you say so ("you marked it reimbursed"), or '' when it is. Having
   * chosen a category isn't a reason to keep a charge that never went through: you may well
   * categorize everything.
   */
  heldBecause: string
}

/** Your own work that a removal would throw away, or ''. */
function workOn(t: TransactionData) {
  if (t.reimbursed > 0) return 'you marked it reimbursed'
  if (t.countedIn.length > 0) return 'you moved or split it'
  return t.notes === '' ? '' : 'you wrote a note on it'
}

export type RecheckPlan = { items: RecheckItem[]; filesRead: number; unreadable: string[] }

const cents = (amount: number) => Math.round(amount * 100)
const rowOf = (row: ParsedTransaction, resolved: Pick<Row, 'kind' | 'categoryId'>): Row => ({
  date: row.date, description: row.description, amount: row.amount, direction: row.direction, kind: resolved.kind, categoryId: resolved.categoryId,
})

type Expected = { row: ParsedTransaction; statementIds: number[] }

/** The transactions an account's files add up to, by key. Each file numbers its own repeats, as an import does. */
function expectedRows(files: SavedStatement[]) {
  const expected = new Map<string, Expected[]>()
  for (const file of files) {
    const counts = new Map<string, number>()
    for (const row of file.parsed?.transactions ?? []) {
      const key = rowKey(row)
      const index = counts.get(key) ?? 0
      counts.set(key, index + 1)
      const list = expected.get(key) ?? []
      if (!expected.has(key)) expected.set(key, list)
      if (list[index]) {
        list[index].statementIds.push(file.id)
        // Reversed since an earlier file listed it.
        if (row.reversed) list[index].row = row
      }
      else list.push({ row, statementIds: [file.id] })
    }
  }
  return expected
}

/**
 * Takes out reversed rows with nothing to cancel them out, and returns their keys. The refund may
 * be in another of the account's files, so this looks at all of them.
 */
function dropLoneReversals(expected: Map<string, Expected[]>, files: SavedStatement[]) {
  const dropped = new Set<string>()
  const pairs = pairReversed([...expected.values()].flat().map(item => item.row))
  const kept = new Set(files.flatMap(file => file.kept ?? []))
  for (const [key, list] of expected) {
    const rest = list.filter(({ row }) => kept.has(key) || !row.reversed || pairs.get(row))
    if (rest.length === list.length) continue
    dropped.add(key)
    if (rest.length) expected.set(key, rest)
    else expected.delete(key)
  }
  return dropped
}

/** The same transaction with one detail read differently, e.g. a corrected description. */
function sameButOneDetail(a: Pick<Row, 'date' | 'description' | 'amount' | 'direction'>, b: Pick<Row, 'date' | 'description' | 'amount' | 'direction'>) {
  return [a.date === b.date, a.description === b.description, cents(a.amount) === cents(b.amount), a.direction === b.direction].filter(Boolean).length === 3
}

/**
 * Compares transactions with the files they came from. With `statementId`, only lists what
 * concerns that import (the account's other files are still taken into account).
 */
export function planRecheck(
  transactions: TransactionData[],
  files: SavedStatement[],
  rules: LearnedRules,
  options: ResolveOptions,
  statementId: number | null = null,
): RecheckPlan {
  const items: RecheckItem[] = []
  const readable = new Set(files.filter(file => file.parsed).map(file => file.id))
  const scope = statementId === null ? files : files.filter(file => file.id === statementId)

  for (const accountId of new Set(scope.map(file => file.accountId))) {
    const accountFiles = files.filter(file => file.accountId === accountId)
    const expected = expectedRows(accountFiles)
    const skipReasons = new Map<string, string>()
    for (const file of accountFiles) for (const { row, reason } of file.parsed?.skipped ?? []) if (row) skipReasons.set(rowKey(row), reason)
    for (const key of dropLoneReversals(expected, accountFiles)) skipReasons.set(key, REVERSED_REASON)

    const existing = new Map<string, TransactionData[]>()
    for (const t of transactions) {
      if (t.accountId !== accountId) continue
      const key = rowKey(t)
      existing.set(key, [...(existing.get(key) ?? []), t])
    }

    const surplus: TransactionData[] = []
    const missing: Expected[] = []
    const pairs: Array<[TransactionData, Expected]> = []
    for (const key of new Set([...existing.keys(), ...expected.keys()])) {
      // Of identical transactions, one you've worked on is kept over one you haven't. One whose
      // file can't be read is always kept: there's nothing to check it against.
      const rank = (t: TransactionData) => (t.statementId === null || !readable.has(t.statementId) ? 0 : isYours(t) ? 1 : 2)
      const have = [...(existing.get(key) ?? [])].sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      const want = [...(expected.get(key) ?? [])]
      const kept = have.slice(0, want.length)
      surplus.push(...have.slice(want.length).filter(t => rank(t) > 0))
      for (const t of kept) {
        const same = want.findIndex(item => item.row.kind === t.kind)
        pairs.push([t, want.splice(Math.max(same, 0), 1)[0]])
      }
      missing.push(...want)
    }

    // A detail read differently shows up as one surplus and one missing row. Put those back
    // together, so the transaction keeps its category. Only when there's no doubt which is which.
    const matchesOf = (t: TransactionData) => missing.filter(item => item.statementIds.includes(t.statementId!) && sameButOneDetail(t, item.row))
    const removed: TransactionData[] = []
    const reread = new Set<Expected>()
    for (const t of surplus) {
      const [match, another] = skipReasons.has(rowKey(t)) ? [] : matchesOf(t)
      if (match && !another && surplus.filter(other => !skipReasons.has(rowKey(other)) && matchesOf(other).includes(match)).length === 1) {
        pairs.push([t, match])
        reread.add(match)
      } else removed.push(t)
    }

    for (const t of removed) items.push({ ...base(t), id: `remove:${t.id}`, type: 'remove', after: null, reason: skipReasons.get(rowKey(t)) ?? 'No longer found in the file', heldBecause: workOn(t) })
    for (const [t, { row }] of pairs) {
      const resolved = resolveImportRow({ ...row, accountId }, rules, options)
      let next: Pick<Row, 'kind' | 'categoryId'> = { kind: t.kind, categoryId: t.categoryId }
      let source: LearnedSource | null = null
      let bankLabel = ''
      // A category you chose also sets the type (a Venmo cashout filed under Entertainment is no
      // longer a transfer), so only what's left after applying your choice is a difference.
      if (t.manual) next = applyChoice(row, choiceOf(t))
      // The type differs because the file is read differently, not because a rule set it.
      else if (t.kind !== row.kind && t.kind !== resolved.kind) {
        if (!isSpendingKind(row.kind)) next = { kind: row.kind, categoryId: null }
        else if (isSpendingKind(t.kind) || t.categoryId !== null) next = { kind: row.kind, categoryId: t.categoryId }
        else {
          next = { kind: resolved.kind, categoryId: resolved.categoryId }
          source = resolved.source
          bankLabel = resolved.bankLabel ?? ''
        }
      }
      if (next.kind === t.kind && rowKey(row) === rowKey(t)) continue
      const replaced = choiceOf(next) !== choiceOf(t)
      const heldBecause = t.categoryId !== null && next.categoryId === null ? 'it would lose its category' : replaced ? workOn(t) : ''
      items.push({
        ...base(t), id: `change:${t.id}`, type: 'change', after: rowOf(row, next), source, bankLabel, unknownStatus: row.unknownStatus ?? '',
        uncategorized: choiceOf(next) === '' && choiceOf(t) !== '', heldBecause,
      })
    }
    for (const item of missing) {
      if (reread.has(item)) continue
      const { row, statementIds } = item
      if (statementId !== null && !statementIds.includes(statementId)) continue
      const resolved = resolveImportRow({ ...row, accountId }, rules, options)
      const leftOut = accountFiles.some(file => statementIds.includes(file.id) && file.leftOut?.includes(rowKey(row)))
      items.push({
        id: `add:${accountId}|${rowKey(row)}|${expected.get(rowKey(row))!.indexOf(item)}`, type: 'add', accountId, statementId: statementId ?? statementIds[0], transactionId: null,
        before: null, after: rowOf(row, resolved), bankCategory: row.category, reason: 'Missing from Wallet', source: resolved.source, bankLabel: resolved.bankLabel ?? '', unknownStatus: row.unknownStatus ?? '',
        handSet: false, reimbursed: 0, countedIn: [], hasNotes: false, uncategorized: choiceOf(resolved) === '', heldBecause: leftOut ? 'you chose not to import it' : '',
      })
    }
  }

  const dateOf = (item: RecheckItem) => (item.after ?? item.before)!.date
  return {
    items: items
      .filter(item => statementId === null || item.statementId === statementId)
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || a.id.localeCompare(b.id)),
    filesRead: scope.filter(file => file.parsed).length,
    unreadable: scope.filter(file => !file.parsed).map(file => file.name),
  }
}

/** You chose its category, marked it reimbursed, moved or split it, or wrote a note. */
const isYours = (t: TransactionData) => t.manual || t.reimbursed > 0 || t.countedIn.length > 0 || t.notes !== ''

/** What every item about an existing transaction has in common. */
function base(t: TransactionData) {
  return {
    accountId: t.accountId!, statementId: t.statementId!, transactionId: t.id,
    before: { date: t.date, description: t.description, amount: t.amount, direction: t.direction, kind: t.kind, categoryId: t.categoryId },
    bankCategory: t.bankCategory, reason: '', source: null, bankLabel: '', unknownStatus: '',
    handSet: t.manual, reimbursed: t.reimbursed, countedIn: t.countedIn, hasNotes: t.notes !== '', uncategorized: false,
  }
}
