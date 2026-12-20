'use client'

import { useState } from 'react'
import type { TransactionData } from '@/lib/wallet-data'
import { reimbursedPart } from '@/lib/categorize'
import { setReimbursed, type ActionResult } from './actions'
import { Icon, formatDay } from './ui'
import { stripMoney } from '@/lib/money'
import { useMoney } from './money'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/** How much of a purchase was paid back to you (e.g. by your employer, with your salary). Spending counts only the rest. */
export default function ReimburseDialog({ transaction: t, onClose, act, pending }: { transaction: TransactionData; onClose: () => void; act: Act; pending: boolean }) {
  const money = useMoney()
  const saved = reimbursedPart(t)
  const [mode, setMode] = useState<'full' | 'custom'>(saved > 0 && saved < t.amount ? 'custom' : 'full')
  const [text, setText] = useState(saved > 0 && saved < t.amount ? String(saved) : '')

  const typed = Number(stripMoney(text))
  const amount = mode === 'full' ? t.amount : text.trim() && Number.isFinite(typed) ? Math.round(typed * 100) / 100 : null
  const problem = mode === 'custom' && text.trim() !== ''
    ? amount === null || amount <= 0 ? 'Enter an amount above zero.' : amount > t.amount ? `That’s more than the ${money.exact.format(t.amount)} purchase.` : ''
    : ''
  const valid = amount !== null && amount > 0 && amount <= t.amount
  const unchanged = valid && Math.round(amount * 100) === Math.round(saved * 100)

  return <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
    <section className="import-modal reimburse-modal" role="dialog" aria-label="Reimbursement" onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">REIMBURSEMENT</p>
      <h2>{saved > 0 ? 'Edit reimbursement' : 'Mark as reimbursed'}</h2>
      <p><strong>{t.merchant || t.description}</strong> · {formatDay(t.date)} · {money.exact.format(t.amount)}</p>
      <form onSubmit={event => { event.preventDefault(); if (valid) act(() => setReimbursed(t.id, amount), onClose) }}>
        <div className="reimburse-options" role="radiogroup" aria-label="How much was reimbursed">
          <label className={mode === 'full' ? 'selected' : ''}>
            <input type="radio" name="reimburse-mode" checked={mode === 'full'} onChange={() => setMode('full')}/>
            <span><strong>Full reimbursement</strong><small>All {money.exact.format(t.amount)} was paid back</small></span>
          </label>
          <label className={mode === 'custom' ? 'selected' : ''}>
            <input type="radio" name="reimburse-mode" checked={mode === 'custom'} onChange={() => setMode('custom')}/>
            <span><strong>Custom amount</strong><small>Only part of it was paid back</small></span>
          </label>
        </div>
        {mode === 'custom' && <div className="liability-form reimburse-amount">
          <label className="wide">
            <span>Amount reimbursed</span>
            <div className="money-input"><b>{money.symbol}</b><input inputMode="decimal" autoFocus value={text} onChange={event => setText(event.target.value)} placeholder="0.00" aria-label="Amount reimbursed"/></div>
            {problem && <small className="wallet-danger-text">{problem}</small>}
          </label>
        </div>}
        <p className="reimburse-result">
          {valid ? <>Counts as <strong>{money.exact.format(t.amount - amount)}</strong> in spending instead of {money.exact.format(t.amount)}.</> : <>Spending counts only the part you paid yourself.</>}
        </p>
        <div className="modal-actions">
          {saved > 0 && <button type="button" className="text-button wallet-danger-text reimburse-remove" disabled={pending} onClick={() => act(() => setReimbursed(t.id, null), onClose)}>Remove reimbursement</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={pending || !valid || unchanged}>{pending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  </div>
}
