'use client'

import { useState } from 'react'
import { cardVerdict, type CardLine, type CardValue } from '@/lib/card-value'
import { stripMoney } from '@/lib/money'
import { merchantKey } from '@/lib/similar'
import type { AccountData, CategoryData } from '@/lib/wallet-data'
import { saveCardBenefits, type ActionResult } from './actions'
import { useMoney } from './money'
import { Icon, formatDay } from './ui'

/** Repeats of the same credit (a monthly dining credit) on one line, with their total. */
function groupLines(items: CardLine[]) {
  const groups = new Map<string, CardLine & { count: number; last: string }>()
  for (const item of items) {
    const key = merchantKey(item.description) || item.description
    const group = groups.get(key)
    if (group) {
      group.count += 1
      group.amount = Math.round((group.amount + item.amount) * 100) / 100
      group.last = item.date > group.last ? item.date : group.last
    } else groups.set(key, { ...item, count: 1, last: item.date })
  }
  return [...groups.values()]
}

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/**
 * Do your cards pay for themselves? For each open credit card: the fees it charged and the credits
 * you filed under fees over its latest 12 months, plus one optional yearly estimate of benefits
 * that never show on a statement. See src/lib/card-value.ts for what counts.
 */
export default function CardValues({ values, accounts, categories, act, pending }: { values: CardValue[]; accounts: AccountData[]; categories: CategoryData[]; act: Act; pending: boolean }) {
  const money = useMoney()
  const [open, setOpen] = useState<number | null>(null)
  const [editing, setEditing] = useState<{ accountId: number; text: string } | null>(null)
  if (!values.length) return null
  const accountName = (id: number) => {
    const account = accounts.find(item => item.id === id)
    return account ? `${account.nickname}${account.lastFour ? ` •• ${account.lastFour}` : ''}` : 'Card'
  }
  const categoryName = (id: number | null) => categories.find(category => category.id === id)?.name ?? 'Uncategorized'

  function saveEstimate() {
    if (!editing) return
    const text = stripMoney(editing.text)
    const amount = text === '' ? null : Number(text)
    act(() => saveCardBenefits(editing.accountId, amount), () => setEditing(null))
  }

  const lines = (title: string, items: CardLine[], sign: '' | '−', note?: string, grouped = false) => items.length > 0 && <div className="card-value-lines">
    <h5>{title}{note && <span> · {note}</span>}</h5>
    {(grouped ? groupLines(items) : items.map(item => ({ ...item, count: 1, last: item.date }))).map(item => <div className="card-value-line" key={`${title}-${item.id}`}>
      <span>{item.count > 1 ? `${formatDay(item.date, { month: 'short', year: 'numeric' })} – ${formatDay(item.last, { month: 'short', year: 'numeric' })}` : formatDay(item.date)}</span>
      <span title={item.description}>{item.description}{item.count > 1 && <em> × {item.count}</em>}</span>
      <strong>{sign}{money.exact.format(item.amount)}</strong>
    </div>)}
  </div>

  return <section className="panel card-values" aria-label="Do your cards pay for themselves?">
    <div className="panel-heading"><div>
      <p className="section-label">CARD VALUE · LATEST 12 MONTHS</p>
      <h3>Do your cards pay for themselves?</h3>
      <p className="wallet-muted">Fees each card charged, less the credits and cash back you filed under fees. Add benefits a statement never shows, like points or lounge access, if you want them counted.</p>
    </div></div>
    <div className="card-value-table" role="table">
      <div className="card-value-row card-value-head" role="row">
        <span role="columnheader">Card</span><span role="columnheader">Fees</span><span role="columnheader">Credits</span><span role="columnheader">Benefits you add</span><span role="columnheader">Result</span>
      </div>
      {values.map(value => {
        const verdict = cardVerdict(value, amount => money.whole.format(amount))
        const expanded = open === value.accountId
        const name = accountName(value.accountId)
        const editingThis = editing?.accountId === value.accountId
        return <div className={`card-value-item ${expanded ? 'open' : ''}`} key={value.accountId} role="rowgroup">
          <div className="card-value-row" role="row">
            <span role="cell" className="card-value-name">
              <button type="button" className="card-value-toggle" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : value.accountId)}><Icon name="chevron" size={14}/>{name}</button>
              <small>{formatDay(value.from)} – {formatDay(value.to)}{value.months < 12 ? ` · ${value.months} month${value.months === 1 ? '' : 's'} of history` : ''}</small>
            </span>
            <span role="cell" data-label="Fees">{value.feeTotal ? money.whole.format(value.feeTotal) : '—'}</span>
            <span role="cell" data-label="Credits">{value.creditTotal ? `−${money.whole.format(value.creditTotal)}` : '—'}</span>
            <span role="cell" data-label="Benefits you add">
              {editingThis
                ? <span className="card-value-estimate">
                  <span className="rules-limit-input"><span>{money.symbol}</span><input autoFocus inputMode="decimal" aria-label={`Yearly benefits for ${name}`} value={editing.text} placeholder="0" onChange={event => setEditing({ accountId: value.accountId, text: event.target.value.replace(/[^0-9.,]/g, '') })} onKeyDown={event => { if (event.key === 'Enter') saveEstimate(); if (event.key === 'Escape') setEditing(null) }}/></span>
                  <button type="button" className="text-button" disabled={pending} onClick={saveEstimate}>Save</button>
                  <button type="button" className="text-button card-value-cancel" onClick={() => setEditing(null)}>Cancel</button>
                </span>
                : <button type="button" className="text-button" onClick={() => setEditing({ accountId: value.accountId, text: value.benefits ? String(value.benefits) : '' })} aria-label={value.benefits ? `Change benefits for ${name}` : `Add benefits for ${name}`}>{value.benefits ? `−${money.whole.format(value.benefits)}` : 'Add'}</button>}
            </span>
            <span role="cell" data-label="Result"><span className={`card-verdict ${verdict.tone}`}>{verdict.label}</span></span>
          </div>
          {expanded && <div className="card-value-details">
            {lines('Fees', value.fees, '')}
            {lines('Credits', value.credits, '−', 'filed under fees', true)}
            {lines('Reversed', value.reversed, '', 'a fee and its refund, not counted')}
            {value.otherCredits.length > 0 && <p className="wallet-muted card-value-note">
              Not counted: {money.exact.format(value.otherCredits.reduce((sum, item) => sum + item.amount, 0))} of card credits you filed in {[...new Set(value.otherCredits.map(item => categoryName(item.categoryId)))].join(', ')}, which lower that spending instead. To count a credit against the fee, file it under fees.
            </p>}
            {!value.fees.length && !value.credits.length && !value.reversed.length && <p className="wallet-muted card-value-note">No fees or credits under fees on this card in these 12 months.</p>}
            {value.benefits > 0 && <p className="wallet-muted card-value-note">Your estimate of {money.whole.format(value.benefits)} a year changes only this result, not your spending.</p>}
          </div>}
        </div>
      })}
    </div>
  </section>
}
