'use client'

import { splitLabel } from '@/lib/month-split'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { NON_SPENDING_CATEGORIES, applyChoice, choiceOf, spendValue } from '@/lib/categorize'
import type { RecheckItem } from '@/lib/recheck'
import { merchantKey } from '@/lib/similar'
import type { AccountData, CategoryData, StatementData } from '@/lib/wallet-data'
import { applyRecheck, checkImports, type RecheckReview } from './actions'
import Dropdown, { NO_CHOICE, type DropdownOption } from './Dropdown'
import { UNCATEGORIZED_COLOR, hintFor } from './ImportDialog'
import { Icon, KIND_LABELS, formatDay } from './ui'
import { useMoney } from './money'

type Filter = 'all' | RecheckItem['type'] | 'uncategorized' | 'unchanged'

// Each row says what will happen to it, and its button offers the opposite.
const OUTCOMES = {
  remove: { on: 'Will be removed', off: 'Stays in Wallet', turnOff: 'Keep it', turnOn: 'Remove it' },
  add: { on: 'Will be added', off: 'Won’t be added', turnOff: 'Don’t add', turnOn: 'Add it' },
  change: { on: 'Will change', off: 'Stays as is', turnOff: 'Keep as is', turnOn: 'Change it' },
}

// What a changed row turned out to be, for the reason beside its new category.
const READS_AS = {
  transfer: 'a move between your own accounts', income: 'income', expense: 'spending', fee: 'spending', refund: 'money back',
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * Reads imported statement files again with the current import code and lists what would change,
 * for you to review before anything is saved. See src/lib/recheck.ts.
 */
export default function RecheckDialog({ statement, accounts, categories, platformLimit, onClose, onFinished }: {
  /** Only this import, or null for all of them. */
  statement: StatementData | null
  accounts: AccountData[]
  categories: CategoryData[]
  platformLimit: number
  onClose: () => void
  onFinished: (message: string) => void
}) {
  const money = useMoney()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [review, setReview] = useState<RecheckReview | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [included, setIncluded] = useState<Set<string>>(() => new Set())
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const statementId = statement?.id ?? null

  useEffect(() => {
    let current = true
    checkImports(statementId).then(result => {
      if (!current) return
      if (!result.ok) return setError(result.error)
      setReview(result.review)
      setIncluded(new Set(result.review.items.filter(item => !item.heldBecause).map(item => item.id)))
    }, () => { if (current) setError('The imports could not be checked. Try again.') })
    return () => { current = false }
  }, [statementId])

  const categoryOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'Uncategorized', color: UNCATEGORIZED_COLOR },
    ...categories.map(category => ({ value: String(category.id), label: category.name, color: category.color })),
    ...NON_SPENDING_CATEGORIES.map(item => ({ value: item.value, label: item.name, color: item.color, group: 'Not spending' })),
  ], [categories])
  const optionOf = (choice: string) => categoryOptions.find(option => option.value === choice)
  const accountNames = useMemo(() => new Map(accounts.map(account => [account.id, account.nickname])), [accounts])

  const rows = useMemo(() => (review?.items ?? []).map(item => {
    const choice = picked[item.id]
    const after = item.after && choice !== undefined ? { ...item.after, ...applyChoice(item.after, choice) } : item.after
    return { item, after, uncategorized: choice === undefined ? item.uncategorized : choice === '', on: included.has(item.id) }
  }), [review, picked, included])

  const count = (type: RecheckItem['type']) => rows.filter(({ item, on }) => on && item.type === type).length
  const uncategorizedCount = rows.filter(row => row.uncategorized && row.on).length
  const unchanged = rows.filter(row => !row.on).length
  const applying = rows.length - unchanged
  const spendingChange = rows.filter(row => row.on).reduce((sum, { item, after }) =>
    sum + (after ? spendValue({ ...after, reimbursed: item.reimbursed }) : 0) - (item.before ? spendValue({ ...item.before, reimbursed: item.reimbursed }) : 0), 0)

  const visible = rows.filter(({ item, uncategorized, on }) =>
    filter === 'all' || (filter === 'uncategorized' ? uncategorized && on : filter === 'unchanged' ? !on : on && item.type === filter))
  if (filter === 'uncategorized') {
    // A merchant's rows sit together, so they can be ticked in one go.
    visible.sort((a, b) => merchantKey(a.after!.description).localeCompare(merchantKey(b.after!.description)))
  }
  const selectedRows = visible.filter(({ item }) => selected.has(item.id)).map(({ item }) => item)
  const allSelected = selectedRows.length > 0 && selectedRows.length === visible.length

  function showRows(next: Filter) {
    setFilter(next)
    setSelected(new Set())
  }

  const toggleSelected = (id: string) => setSelected(current => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })

  function setInclude(items: RecheckItem[], on: boolean) {
    setIncluded(current => {
      const next = new Set(current)
      for (const { id } of items) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
    setSelected(new Set())
  }

  /** Picking a category for a row that wasn't going to change also turns it on. */
  function setCategory(items: RecheckItem[], choice: string) {
    const categorizable = items.filter(item => item.after)
    setPicked(current => ({ ...current, ...Object.fromEntries(categorizable.map(item => [item.id, choice])) }))
    setInclude(categorizable, true)
  }

  function submit() {
    if (!review) return
    startTransition(async () => {
      const result = await applyRecheck({ statementId, token: review.token, include: [...included], choices: picked })
      if (!result.ok) return setError(result.error)
      router.refresh()
      if (result.message) onFinished(result.message)
      onClose()
    })
  }

  /** What's different about a row, in words: what it was if it will change, or what's suggested if it won't. */
  function changesOf({ id, before, after, type, reason }: RecheckItem, shown: RecheckItem['after'], on: boolean) {
    if (type !== 'change' || !before || !after || !shown) return [reason]
    const parts: string[] = []
    // The category says it all, unless only the type differs (a purchase that's really a fee).
    const recategorized = choiceOf(before) !== choiceOf(shown)
    const why = picked[id] === undefined ? `it reads as ${READS_AS[after.kind]}` : ''
    if (!on) {
      if (recategorized) parts.push(`Suggested: ${optionOf(choiceOf(shown))?.label}${why && `, because ${why}`}`)
      else if (before.kind !== shown.kind) parts.push(`Suggested type: ${KIND_LABELS[shown.kind]}`)
      if (before.description !== after.description) parts.push(`Suggested description: “${after.description}”`)
      if (before.date !== after.date) parts.push(`Suggested date: ${formatDay(after.date)}`)
      if (before.amount !== after.amount) parts.push(`Suggested amount: ${money.exact.format(after.amount)}`)
      if (before.direction !== after.direction) parts.push(after.direction === 'credit' ? 'Suggested: money in, not out' : 'Suggested: money out, not in')
      return parts
    }
    if (recategorized) {
      if (why) parts.push(`Because ${why}`)
    } else if (before.kind !== shown.kind) parts.push(`${KIND_LABELS[before.kind]} → ${KIND_LABELS[shown.kind]}`)
    if (before.description !== after.description) parts.push(`Was “${before.description}”`)
    if (before.date !== after.date) parts.push(`Was ${formatDay(before.date)}`)
    if (before.amount !== after.amount) parts.push(`Was ${money.exact.format(before.amount)}`)
    if (before.direction !== after.direction) parts.push(after.direction === 'credit' ? 'Money in, not out' : 'Money out, not in')
    return parts
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
      <section className="import-modal wallet-import-wide" onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={pending}><Icon name="x"/></button>
        <p className="section-label">PAST IMPORTS</p>
        <h2>{statement ? `Re-check ${statement.displayName}` : 'Re-check past imports'}</h2>
        <p>Reads your saved statement files again with the latest import fixes. Transactions you already have keep their categories, and nothing changes until you apply it.</p>
        {error && <div className="import-error">{error}</div>}
        {!review && !error && <p className="wallet-muted" role="status">Reading your files…</p>}

        {review && <>
          {review.unreadable.length > 0 && <div className="transfer-callout"><Icon name="card"/><span><strong>{plural(review.unreadable.length, 'file')} couldn&apos;t be read</strong>Their transactions stay as they are: {review.unreadable.join(', ')}</span></div>}
          {rows.length === 0 && <p role="status"><strong>Nothing to change.</strong> {plural(review.filesRead, 'file')} read; everything matches what&apos;s in Wallet.</p>}
        </>}

        {review && rows.length > 0 && <div className="import-preview">
          <div className="preview-heading">
            <div><span>{plural(review.filesRead, 'file')} read</span><strong>{plural(rows.length, 'difference')}</strong></div>
            <b>{Math.abs(spendingChange) < 0.005 ? 'Spending stays the same' : `Spending ${spendingChange < 0 ? 'down' : 'up'} ${money.exact.format(Math.abs(spendingChange))}`}</b>
          </div>
          <div className="wallet-filter-chips" role="tablist" aria-label="Filter changes">
            {([
              ['all', 'All', rows.length],
              ['uncategorized', 'Uncategorized', uncategorizedCount],
              ['remove', 'Remove', count('remove')],
              ['add', 'Add', count('add')],
              ['change', 'Change', count('change')],
              ['unchanged', 'Not changing', unchanged],
            ] as const).filter(([key, , total]) => key === 'all' || key === filter || total > 0).map(([key, label, total]) => (
              <button key={key} role="tab" aria-selected={filter === key} className={`${key === 'uncategorized' && total > 0 ? 'attention' : ''} ${filter === key ? 'active' : ''}`} onClick={() => showRows(key)}>
                {label} <span>{total}</span>
              </button>
            ))}
          </div>

          {selectedRows.length > 0 && <div className="bulk-bar wallet-import-bulk" role="region" aria-label="Selected changes">
            <strong>{selectedRows.length} selected</strong>
            {selectedRows.some(item => item.after) && <Dropdown ariaLabel="Set category for selected" options={categoryOptions} placeholder="Set category" value={NO_CHOICE} onChange={choice => setCategory(selectedRows, choice)}/>}
            <button type="button" className="text-button" onClick={() => setInclude(selectedRows, true)}>Apply</button>
            <button type="button" className="text-button" onClick={() => setInclude(selectedRows, false)}>Don&apos;t apply</button>
            <button type="button" className="text-button" onClick={() => setSelected(new Set())}>Clear</button>
          </div>}

          <div className="wallet-import-table">
            <table>
              <thead><tr>
                <th className="select-cell"><input
                  type="checkbox"
                  aria-label="Select all changes shown"
                  checked={allSelected}
                  ref={el => { if (el) el.indeterminate = selectedRows.length > 0 && !allSelected }}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map(({ item }) => item.id)))}
                  disabled={visible.length === 0}
                /></th>
                <th>Date</th><th>Description</th><th>What happens</th><th>Category</th><th className="amount">Amount</th><th><span className="visually-hidden">Actions</span></th>
              </tr></thead>
              <tbody>
                {visible.length === 0 && <tr><td colSpan={7} className="wallet-muted">{filter === 'uncategorized' ? 'Every row has a category.' : 'No rows in this group.'}</td></tr>}
                {visible.map(({ item, after, on }) => {
                  // A row that stays as is shows what it is now, not what it would become.
                  const staying = item.type === 'change' && !on
                  const row = (staying ? item.before : after ?? item.before)!
                  const choice = choiceOf(row)
                  const hint = !staying && item.source && picked[item.id] === undefined ? hintFor(item.source, money.whole.format(platformLimit)) : null
                  const was = !staying && item.before && after && choiceOf(item.before) !== choice ? optionOf(choiceOf(item.before))?.label : ''
                  const flags = [
                    item.reimbursed > 0 && `Reimbursed ${money.exact.format(item.reimbursed)}`,
                    item.countedIn.length > 0 && splitLabel(item.countedIn, (item.before ?? item.after)!.date),
                    item.hasNotes && 'Has a note',
                  ].filter(Boolean)
                  return <tr key={item.id} className={`${selected.has(item.id) ? 'selected' : ''}`}>
                    <td className="select-cell"><input type="checkbox" aria-label={`Select ${row.description} on ${formatDay(row.date)}`} checked={selected.has(item.id)} onChange={() => toggleSelected(item.id)}/></td>
                    <td>{formatDay(row.date)}</td>
                    <td>{row.description}<small className="wallet-bank-category">{accountNames.get(item.accountId)}</small></td>
                    <td>
                      <span className={`category-tag recheck-${on ? item.type : 'off'}`}>{on ? OUTCOMES[item.type].on : OUTCOMES[item.type].off}</span>
                      {!on && item.heldBecause && <small className="wallet-row-status">Because {item.heldBecause}</small>}
                      {changesOf(item, after, on).map(text => <small key={text} className="recheck-detail">{text}</small>)}
                      {item.unknownStatus && <small className="wallet-row-status">Status: {item.unknownStatus}</small>}
                      {flags.length > 0 && <small className="wallet-row-status">{flags.join(' · ')}</small>}
                    </td>
                    <td>
                      {after
                        ? <Dropdown variant="pill" color={optionOf(choice)?.color} ariaLabel={`Category for ${row.description}`} options={categoryOptions} value={choice} onChange={value => setCategory([item], value)}/>
                        : optionOf(choice)?.label}
                      {was && <small className="wallet-bank-category">Was {was}</small>}
                      {!staying && item.bankLabel && <small className="wallet-bank-category">Bank: {item.bankLabel}</small>}
                      {hint && <em className={`wallet-learned ${hint.filled ? '' : 'wallet-left-blank'}`} title={hint.title}>{hint.label}</em>}
                    </td>
                    <td className={`amount ${row.direction === 'credit' ? 'wallet-credit' : ''}`}><strong>{row.direction === 'credit' ? '+' : '−'}{money.exact.format(row.amount)}</strong></td>
                    <td><button type="button" className="text-button" aria-label={`${on ? OUTCOMES[item.type].turnOff : OUTCOMES[item.type].turnOn}: ${row.description} on ${formatDay(row.date)}`} onClick={() => setInclude([item], !on)}>{on ? OUTCOMES[item.type].turnOff : OUTCOMES[item.type].turnOn}</button></td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
          <p className="wallet-import-footnote">Transactions you marked reimbursed, moved or split, or wrote a note on aren&apos;t removed unless you say so, and a category you have isn&apos;t dropped unless you say so. Rows you chose not to import stay out too. A backup is saved before anything is applied.</p>
        </div>}

        {review && (rows.length > 0
          ? <button className="btn primary full review-button" disabled={pending || applying === 0} onClick={submit}>{pending ? 'Applying…' : applying === 0 ? 'Nothing to apply' : `Apply ${plural(applying, 'change')}`}</button>
          : <button className="btn primary full review-button" onClick={onClose}>Done</button>)}
      </section>
    </div>
  )
}
