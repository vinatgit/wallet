'use client'

import { useState } from 'react'
import type { TransactionData } from '@/lib/wallet-data'
import { localToday } from '@/lib/account-freshness'
import { stripMoney } from '@/lib/money'
import { MAX_SHARES, addMonths, sharesOf, sharesProblem, splitEvenly, type MonthShare } from '@/lib/month-split'
import Dropdown from './Dropdown'
import { moveOrSplit, type ActionResult } from './actions'
import { Icon, formatDay } from './ui'
import { useMoney } from './money'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void
type Mode = 'move' | 'even' | 'custom'

const monthName = (month: string) => formatDay(`${month}-01`, { month: 'long', year: 'numeric' })
const same = (a: MonthShare[], b: MonthShare[]) => a.length === b.length && a.every((share, index) => share.month === b[index].month && Math.round(share.amount * 100) === Math.round(b[index].amount * 100))

/** Which months a charge counts in: another month, the same amount in several, or your own amounts. */
export default function SplitDialog({ transaction: t, onClose, act, pending }: { transaction: TransactionData; onClose: () => void; act: Act; pending: boolean }) {
  const money = useMoney()
  const paid = t.date.slice(0, 7)
  const saved = sharesOf(t)
  const savedMode: Mode = saved.length < 2 ? 'move' : same(saved, splitEvenly(t.amount, saved[0].month, saved.length)) ? 'even' : 'custom'
  const [mode, setMode] = useState<Mode>(savedMode)
  const [month, setMonth] = useState(saved.length === 1 ? saved[0].month : addMonths(paid, 1))
  const [start, setStart] = useState(savedMode === 'even' ? saved[0].month : paid)
  const [count, setCount] = useState(savedMode === 'even' ? String(saved.length) : '12')
  const [rows, setRows] = useState(savedMode === 'custom'
    ? saved.map(share => ({ month: share.month, text: share.amount.toFixed(2) }))
    : [{ month: paid, text: '' }, { month: addMonths(paid, 1), text: '' }])

  // A year before the charge to two years after, and any month already chosen.
  const months = [...new Set([...Array.from({ length: 37 }, (_, index) => addMonths(paid, index - 12)), ...saved.map(share => share.month), ...rows.map(row => row.month)])].sort()
  const options = months.map(value => ({ value, label: monthName(value) }))
  const exact = (amount: number) => money.exact.format(amount)

  const number = /^\d{1,3}$/.test(count.trim()) ? Number(count) : 0
  const countOk = number >= 2 && number <= MAX_SHARES && number <= Math.round(t.amount * 100)
  const amounts = rows.map(row => Math.round(Number(stripMoney(row.text) || 'x') * 100) / 100)
  const placed = amounts.reduce((total, amount) => total + (Number.isFinite(amount) ? Math.round(amount * 100) : 0), 0)
  const left = (Math.round(t.amount * 100) - placed) / 100

  const shares: MonthShare[] = mode === 'move' ? [{ month, amount: t.amount }]
    : mode === 'even' ? (countOk ? splitEvenly(t.amount, start, number) : [])
      : rows.map((row, index) => ({ month: row.month, amount: amounts[index] })).sort((a, b) => a.month.localeCompare(b.month))
  const stays = mode === 'move' && month === paid
  const valid = shares.length > 0 && sharesProblem(t.amount, shares) === '' && !(stays && !saved.length)
  const unchanged = same(shares, saved)
  const repeated = new Set(rows.map(row => row.month)).size < rows.length
  const later = valid && shares.some(share => share.month > localToday().slice(0, 7))
  const instead = `instead of ${exact(t.amount)} in ${monthName(paid)}`

  const setRow = (index: number, change: Partial<(typeof rows)[number]>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  const option = (value: Mode, title: string, note: string) => <label className={mode === value ? 'selected' : ''}>
    <input type="radio" name="split-mode" checked={mode === value} onChange={() => setMode(value)}/>
    <span><strong>{title}</strong><small>{note}</small></span>
  </label>

  return <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
    <section className="import-modal reimburse-modal" role="dialog" aria-label="Move/split charge" onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">MONTHS IT COUNTS IN</p>
      <h2>Move/split charge</h2>
      <p><strong>{t.merchant || t.description}</strong> · {formatDay(t.date)} · {exact(t.amount)}</p>
      <form onSubmit={event => { event.preventDefault(); if (valid) act(() => moveOrSplit(t.id, shares), onClose) }}>
        <div className="reimburse-options" role="radiogroup" aria-label="How to move or split it">
          {option('move', 'Move to another month', 'All of it counts in one month you choose')}
          {option('even', 'Split evenly', 'The same amount in each of several months')}
          {option('custom', 'Split by custom amounts', 'Choose the months and how much goes in each')}
        </div>
        {mode === 'move' && <div className="liability-form split-fields">
          <label className="wide"><span>Move to</span><Dropdown ariaLabel="Move to" options={options} value={month} onChange={setMonth}/></label>
        </div>}
        {mode === 'even' && <div className="liability-form split-fields">
          <label><span>Starting</span><Dropdown ariaLabel="Starting" options={options} value={start} onChange={setStart}/></label>
          <label><span>Number of months</span><input inputMode="numeric" value={count} onChange={event => setCount(event.target.value)} aria-label="Number of months"/></label>
        </div>}
        {mode === 'custom' && <div className="split-rows">
          {rows.map((row, index) => <div className="split-row liability-form" key={index}>
            <Dropdown ariaLabel={`Month ${index + 1}`} options={options} value={row.month} onChange={value => setRow(index, { month: value })}/>
            <div className="money-input"><b>{money.symbol}</b><input inputMode="decimal" placeholder="0.00" aria-label={`Amount ${index + 1}`} value={row.text} onChange={event => setRow(index, { text: event.target.value })}/></div>
            <button type="button" className="wallet-category-delete" aria-label={`Remove month ${index + 1}`} disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, i) => i !== index))}><Icon name="x" size={14}/></button>
          </div>)}
          <div className="split-foot">
            <button type="button" className="text-button" disabled={rows.length >= MAX_SHARES} onClick={() => setRows([...rows, { month: addMonths(rows.map(row => row.month).sort()[rows.length - 1], 1), text: '' }])}>+ Add a month</button>
            <span className={left === 0 ? 'split-ok' : left < 0 ? 'wallet-danger-text' : ''}>{left === 0 ? `✓ Adds up to ${exact(t.amount)}` : left > 0 ? `${exact(left)} left to place` : `${exact(-left)} too much`}</span>
          </div>
        </div>}
        <p className="reimburse-result">
          {mode === 'move' ? stays ? <>{monthName(paid)} is the month it was paid, so nothing moves.</> : <>Counts as {exact(t.amount)} in <strong>{monthName(month)}</strong>, instead of in {monthName(paid)}.</>
            : mode === 'even' ? countOk
              ? <>Counts as <strong>{Math.round(t.amount * 100) % number ? 'about ' : ''}{exact(shares[shares.length - 1].amount)} a month</strong> from {monthName(start)} to {monthName(addMonths(start, number - 1))}, {instead}.</>
              : <>Enter a number of months from 2 to {MAX_SHARES}.</>
              : repeated ? <span className="wallet-danger-text">Each month can be used only once.</span> : <>The amounts must add up to {exact(t.amount)}.</>}
          {later && ' Later months count once they arrive.'}
        </p>
        <div className="modal-actions">
          {saved.length > 0 && <button type="button" className="text-button wallet-danger-text reimburse-remove" disabled={pending} onClick={() => act(() => moveOrSplit(t.id, null), onClose)}>Undo move/split</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={pending || !valid || unchanged}>{pending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  </div>
}
