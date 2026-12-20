'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { TaxReturnData } from '@/lib/wallet-data'
import { deleteTaxReturn, saveTaxReturn, type ActionResult } from './actions'
import Dropdown from './Dropdown'
import { ChartTooltip } from './NetWorth'
import { Icon } from './ui'
import { stripMoney } from '@/lib/money'
import { useMoney } from './money'
import { taxFormsFor } from '@/lib/tax-forms'


/** Blank → null; otherwise a number (NaN when it isn't one). Accepts currency symbols, commas and a leading minus or parentheses. */
const parseAmount = (text: string) => {
  let cleaned = stripMoney(text)
  if (!cleaned) return null
  if (/^\(.*\)$/.test(cleaned)) cleaned = `-${cleaned.slice(1, -1)}`
  const value = Number(cleaned.replace('−', '-'))
  return Number.isFinite(value) ? value : Number.NaN
}

export const totalIncome = (r: TaxReturnData) => r.wages + r.interestIncome + r.capitalGains + r.otherIncome.reduce((total, item) => total + item.amount, 0)

/** Income per year with the tax paid out of it, for the Net worth tab's chart row. */
export function TaxChart({ taxReturns }: { taxReturns: TaxReturnData[] }) {
  const money = useMoney()
  const forms = taxFormsFor(money.currency)
  const [hovered, setHovered] = useState<number | null>(null)
  const years = [...taxReturns].sort((a, b) => a.year - b.year).map(r => ({ year: r.year, income: totalIncome(r), tax: r.taxPaid }))
  const max = Math.max(1, ...years.map(item => item.income), ...years.map(item => item.tax))
  const slot = 560 / Math.max(years.length, 1)
  const width = Math.min(46, slot * 0.55)
  const top = 30
  const base = 225
  const h = (value: number) => (Math.max(0, value) / max) * (base - top)
  const active = hovered !== null ? years[hovered] : null
  const activeX = hovered !== null ? 40 + slot * hovered + (slot + width) / 2 + 9 : 0
  return (
    <article className="panel worth-chart tax-chart">
      <div className="panel-heading">
        <div><p className="section-label">YEAR BY YEAR</p><h3>Income & tax</h3></div>
        <div className="worth-legend"><span className="income"></span>Income<span className="tax"></span>Tax paid<small>Hover a year for figures</small></div>
      </div>
      <div className="chart-hover-wrap" onMouseLeave={() => setHovered(null)}>
        <svg viewBox="0 0 640 270" role="img" aria-label="Total income and tax paid by year">
          {[top, (top + base) / 2].map(lineY => <line key={lineY} x1="30" y1={lineY} x2="620" y2={lineY} className="grid-line"/>)}
          {years.map((item, index) => {
            const x = 40 + slot * index + (slot - width) / 2
            return <g key={item.year} className={`worth-year ${hovered === index ? 'active' : ''}`} onMouseEnter={() => setHovered(index)}>
              <rect x={40 + slot * index} y={0} width={slot} height={270} className="chart-hit"/>
              <rect x={x} y={base - h(item.income)} width={width} height={h(item.income)} rx="5" className="income-bar"/>
              <rect x={x} y={base - h(item.tax)} width={width} height={h(item.tax)} rx="5" className="tax-bar"/>
              <text x={x + width / 2} y="258" textAnchor="middle" className="chart-year">{forms.axisLabel(item.year)}</text>
            </g>
          })}
          <line x1="30" y1={base} x2="620" y2={base} className="zero-line"/>
        </svg>
        {active && <ChartTooltip
          x={activeX}
          y={Math.max(10, base - h(active.income))}
          title={forms.yearTitle(active.year)}
          rows={[
            { label: 'Total income', value: money.signed(active.income), tone: '#a9c4c4' },
            { label: 'Tax paid', value: money.whole.format(active.tax), tone: '#d99163' },
            { label: 'Effective rate', value: active.income > 0 ? `${((active.tax / active.income) * 100).toFixed(1)}%` : '—' },
            { label: 'After tax', value: money.signed(active.income - active.tax) },
          ]}
        />}
      </div>
    </article>
  )
}

type Draft = {
  year: number
  wages: string
  interestIncome: string
  capitalGains: string
  taxPaid: string
  otherIncome: Array<{ label: string; amount: string }>
  notes: string
}

const asText = (value: number) => (value ? String(value) : '')

export default function TaxReturns({
  taxReturns,
  pending,
  act,
  request = 0,
  onRequestHandled,
}: {
  taxReturns: TaxReturnData[]
  pending: boolean
  act: (action: () => Promise<ActionResult>, onSuccess?: () => void) => void
  /** Bumped by the parent to open the form. */
  request?: number
  /** Called once the form has opened, so the request isn't replayed when the tab is shown again. */
  onRequestHandled?: () => void
}) {
  const money = useMoney()
  const forms = taxFormsFor(money.currency)
  const currentYear = forms.currentYear()
  const byYear = useMemo(() => new Map(taxReturns.map(r => [r.year, r])), [taxReturns])
  const savedYears = useMemo(() => [...byYear.keys()].sort((a, b) => b - a), [byYear])

  const [open, setOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [draft, setDraft] = useState<Draft>(() => draftFor(currentYear - 1))

  function draftFor(year: number): Draft {
    const saved = byYear.get(year)
    return {
      year,
      wages: saved ? asText(saved.wages) : '',
      interestIncome: saved ? asText(saved.interestIncome) : '',
      capitalGains: saved ? asText(saved.capitalGains) : '',
      taxPaid: saved ? asText(saved.taxPaid) : '',
      otherIncome: saved ? saved.otherIncome.map(item => ({ label: item.label, amount: String(item.amount) })) : [],
      notes: saved?.notes ?? '',
    }
  }

  function openForm(year?: number) {
    // Default to last year: that's the return people have in hand.
    setDraft(draftFor(year ?? (byYear.has(currentYear - 1) || !savedYears.length ? currentYear - 1 : savedYears[0])))
    setConfirmDelete(false)
    setOpen(true)
  }

  useEffect(() => {
    if (request > 0) {
      openForm()
      onRequestHandled?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  const yearOptions = Array.from({ length: 16 }, (_, index) => currentYear - index)
  for (const year of savedYears) if (!yearOptions.includes(year)) yearOptions.push(year)

  const fields = [
    { key: 'wages', label: forms.wages.label, hint: forms.wages.hint },
    { key: 'interestIncome', label: 'Interest income', hint: forms.interestIncome.hint },
    { key: 'capitalGains', label: 'Capital gains', hint: forms.capitalGains.hint },
    { key: 'taxPaid', label: 'Tax paid', hint: forms.taxPaid.hint },
  ] as const

  const parsed = {
    wages: parseAmount(draft.wages),
    interestIncome: parseAmount(draft.interestIncome),
    capitalGains: parseAmount(draft.capitalGains),
    taxPaid: parseAmount(draft.taxPaid),
  }
  const otherParsed = draft.otherIncome.map(item => ({ label: item.label, amount: parseAmount(item.amount) }))
  const invalid =
    Object.entries(parsed).some(([key, value]) => Number.isNaN(value) || (key !== 'capitalGains' && value !== null && value < 0)) ||
    otherParsed.some(item => Number.isNaN(item.amount) || (item.amount !== null && !item.label.trim()))
  const empty = Object.values(parsed).every(value => value === null) && otherParsed.every(item => item.amount === null)

  function submit() {
    if (invalid || empty) return
    const year = draft.year
    act(
      () => saveTaxReturn({
        year,
        ...parsed,
        otherIncome: otherParsed.filter(item => item.amount !== null).map(item => ({ label: item.label, amount: item.amount as number })),
        notes: draft.notes,
      }),
      () => setOpen(false),
    )
  }

  // Oldest → newest, opened scrolled to the newest year.
  const columns = [...savedYears].reverse()
  const tableWrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tableWrap.current) tableWrap.current.scrollLeft = tableWrap.current.scrollWidth
  }, [columns.length])
  const otherLabels = [...new Set(columns.flatMap(year => byYear.get(year)!.otherIncome.map(item => item.label)))]
  const otherFor = (r: TaxReturnData, label: string) => {
    const items = r.otherIncome.filter(item => item.label === label)
    return items.length ? items.reduce((total, item) => total + item.amount, 0) : null
  }
  const incomeRows: Array<{ label: string; value: (r: TaxReturnData) => number | null }> = [
    { label: forms.wages.label, value: r => r.wages || null },
    { label: 'Interest income', value: r => r.interestIncome || null },
    { label: 'Capital gains', value: r => r.capitalGains || null },
    ...otherLabels.map(label => ({ label, value: (r: TaxReturnData) => otherFor(r, label) })),
  ]
  const cell = (year: number, content: string, className = '') => <td key={year} className="nw-cell">
    <button type="button" className={`nw-value ${className}`} title={`Edit your ${forms.yearLabel(year)} return`} onClick={() => openForm(year)}>{content}</button>
  </td>
  const editing = byYear.get(draft.year)

  return <>
    <section className="panel nw-panel tax-panel">
      <div className="panel-heading">
        <div><p className="section-label">TAX RETURNS</p><h3>Income and taxes</h3></div>
        <button type="button" className="btn primary" onClick={() => openForm()}>+ Add tax return</button>
      </div>
      {columns.length === 0
        ? <div className="data-note"><Icon name="receipt"/><span>Add the figures from each year&apos;s return with <strong>+ Add tax return</strong>: {forms.summary}.</span></div>
        : <>
          <p className="wallet-muted nw-hint">Figures as reported on each year&apos;s return. Select a value to edit that return.</p>
          <div className="nw-table-wrap" ref={tableWrap}>
            <table className="nw-table tax-table">
              <thead>
                <tr><th scope="col">Income</th>{columns.map(year => <th scope="col" key={year}>{forms.yearLabel(year)}</th>)}</tr>
              </thead>
              <tbody>
                {incomeRows.map(row => <tr key={row.label}>
                  <th scope="row" className="nw-name"><div className="nw-name-inner"><div><strong title={row.label}>{row.label}</strong></div></div></th>
                  {columns.map(year => {
                    const value = row.value(byYear.get(year)!)
                    return cell(year, value === null ? '—' : money.signed(value), value === null ? 'empty' : value < 0 ? 'wallet-negative' : '')
                  })}
                </tr>)}
                <tr className="nw-subtotal">
                  <th scope="row">Total income</th>
                  {columns.map(year => <td key={year}>{money.signed(totalIncome(byYear.get(year)!))}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="nw-name"><div className="nw-name-inner"><div><strong>Tax paid</strong><span>{forms.taxPaid.subtitle}</span></div></div></th>
                  {columns.map(year => {
                    const r = byYear.get(year)!
                    return cell(year, r.taxPaid ? money.whole.format(r.taxPaid) : '—', r.taxPaid ? '' : 'empty')
                  })}
                </tr>
                <tr className="nw-subtotal">
                  <th scope="row">Effective tax rate</th>
                  {columns.map(year => {
                    const r = byYear.get(year)!
                    const income = totalIncome(r)
                    return <td key={year}>{income > 0 ? `${((r.taxPaid / income) * 100).toFixed(1)}%` : '—'}</td>
                  })}
                </tr>
                <tr className="nw-total">
                  <th scope="row">After tax</th>
                  {columns.map(year => {
                    const r = byYear.get(year)!
                    const after = totalIncome(r) - r.taxPaid
                    return <td key={year} className={after < 0 ? 'wallet-negative' : ''}>{money.signed(after)}</td>
                  })}
                </tr>
              </tbody>
            </table>
          </div>
          {columns.some(year => byYear.get(year)!.notes) && <div className="tax-notes">
            {columns.filter(year => byYear.get(year)!.notes).map(year => <p key={year} className="wallet-muted"><strong>{forms.yearLabel(year)}:</strong> {byYear.get(year)!.notes}</p>)}
          </div>}
        </>}
    </section>

    {open && <div className="modal-backdrop" onMouseDown={() => !pending && setOpen(false)}>
      <section className="import-modal data-entry-modal" onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setOpen(false)} aria-label="Close"><Icon name="x"/></button>
        <p className="section-label">TAX RETURN</p>
        <h2>{editing ? `Edit your ${forms.yearLabel(draft.year)} return` : 'Add tax return details'}</h2>
        <p>Enter the totals from your return for one tax year. Leave anything that doesn&apos;t apply blank.</p>
        <div className="liability-form">
          <label><span>Tax year</span>
            <Dropdown
              ariaLabel="Tax year"
              options={yearOptions.map(year => ({ value: String(year), label: byYear.has(year) ? `${forms.yearLabel(year)} · saved` : forms.yearLabel(year) }))}
              value={String(draft.year)}
              onChange={value => { setDraft(draftFor(Number(value))); setConfirmDelete(false) }}
            />
          </label>
          <div className="tax-form-spacer"/>
          {fields.map(field => <label key={field.key}>
            <span>{field.label}</span>
            <div className="money-input"><b>{money.symbol}</b><input inputMode="decimal" value={draft[field.key]} onChange={event => setDraft(current => ({ ...current, [field.key]: event.target.value }))} placeholder="0"/></div>
            <small className={Number.isNaN(parsed[field.key]) || (field.key !== 'capitalGains' && (parsed[field.key] ?? 0) < 0) ? 'wallet-danger-text' : ''}>{field.hint}</small>
          </label>)}
          <div className="wide tax-other">
            <span>Other income</span>
            {draft.otherIncome.map((item, index) => <div className="tax-other-row" key={index}>
              <input value={item.label} onChange={event => setDraft(current => ({ ...current, otherIncome: current.otherIncome.map((row, i) => (i === index ? { ...row, label: event.target.value } : row)) }))} placeholder={forms.otherIncomePlaceholder}/>
              <div className="money-input"><b>{money.symbol}</b><input inputMode="decimal" value={item.amount} onChange={event => setDraft(current => ({ ...current, otherIncome: current.otherIncome.map((row, i) => (i === index ? { ...row, amount: event.target.value } : row)) }))} placeholder="0"/></div>
              <button type="button" className="modal-close tax-other-remove" aria-label="Remove line" onClick={() => setDraft(current => ({ ...current, otherIncome: current.otherIncome.filter((_, i) => i !== index) }))}><Icon name="x" size={14}/></button>
            </div>)}
            <button type="button" className="text-button" onClick={() => setDraft(current => ({ ...current, otherIncome: [...current.otherIncome, { label: '', amount: '' }] }))}>+ Add an income line</button>
          </div>
          <label className="wide"><span>Notes</span><input value={draft.notes} onChange={event => setDraft(current => ({ ...current, notes: event.target.value }))} placeholder={forms.notesPlaceholder}/></label>
        </div>
        {editing && confirmDelete && <div className="wallet-category-confirm">
          <span>Delete your <strong>{forms.yearLabel(draft.year)}</strong> tax return figures?</span>
          <button type="button" className="text-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
          <button type="button" className="text-button wallet-danger-text" disabled={pending} onClick={() => act(() => deleteTaxReturn(editing.id), () => setOpen(false))}>Delete</button>
        </div>}
        <div className="modal-actions">
          {editing && !confirmDelete && <button className="btn secondary wallet-danger-text nw-delete" onClick={() => setConfirmDelete(true)}>Delete</button>}
          <button className="btn secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn primary" disabled={pending || invalid || empty} onClick={submit}>{pending ? 'Saving…' : 'Save return'}</button>
        </div>
      </section>
    </div>}
  </>
}
