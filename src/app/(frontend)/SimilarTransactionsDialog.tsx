'use client'

import { useState } from 'react'
import type { SimilarMatch } from '@/lib/similar'
import type { AccountData, TransactionData } from '@/lib/wallet-data'
import { Icon, formatDay } from './ui'
import { useMoney } from './money'

/** A checkbox that can also show a partly-selected (dash) state. */
function Checkbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate: boolean; onChange: () => void; label: string }) {
  return <input
    type="checkbox"
    checked={checked}
    ref={element => { if (element) element.indeterminate = indeterminate }}
    onChange={onChange}
    onClick={event => event.stopPropagation()}
    aria-label={label}
  />
}

export default function SimilarTransactionsDialog({
  source,
  category,
  matches,
  labelOf,
  accountsById,
  onApply,
  onClose,
}: {
  source: TransactionData
  category: { name: string; color: string }
  matches: SimilarMatch[]
  labelOf: (t: TransactionData) => { name: string; color: string }
  accountsById: Map<number, AccountData>
  onApply: (ids: number[]) => void
  onClose: () => void
}) {
  const money = useMoney()
  // Likely matches start ticked: the same merchant, or for Venmo and the like the same amount too.
  // The rest are weaker guesses, so they start unticked.
  const [selected, setSelected] = useState<Set<number>>(() => new Set(matches.filter(m => m.likely).map(m => m.transaction.id)))
  const everythingOn = matches.length > 0 && matches.every(m => selected.has(m.transaction.id))
  const merchantMatches = matches.filter(m => m.sameMerchant)
  const amountMatches = matches.filter(m => !m.sameMerchant)

  const toggle = (id: number) => setSelected(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const setGroup = (group: SimilarMatch[], on: boolean) => setSelected(current => {
    const next = new Set(current)
    for (const match of group) {
      if (on) next.add(match.transaction.id)
      else next.delete(match.transaction.id)
    }
    return next
  })

  const renderGroup = (title: string, hint: string, group: SimilarMatch[]) => {
    if (!group.length) return null
    const allOn = group.every(m => selected.has(m.transaction.id))
    const someOn = !allOn && group.some(m => selected.has(m.transaction.id))
    return <div className="wallet-similar-group">
      <div className="wallet-similar-heading">
        <div><strong>{title}</strong><span>{hint}</span></div>
      </div>
      <div className="wallet-import-table">
        <table>
          <thead><tr><th><Checkbox checked={allOn} indeterminate={someOn} onChange={() => setGroup(group, !allOn)} label={`Select all in ${title}`}/></th><th>Date</th><th>Description</th><th>Account</th><th>Current category</th><th className="amount">Amount</th></tr></thead>
          <tbody>{group.map(({ transaction: t, sameMerchant, sameAmount }) => {
            const current = labelOf(t)
            const account = t.accountId !== null ? accountsById.get(t.accountId) : undefined
            return <tr key={t.id} onClick={() => toggle(t.id)} className="wallet-similar-row">
              <td><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} onClick={event => event.stopPropagation()} aria-label={`Update ${t.description}`}/></td>
              <td>{formatDay(t.date)}</td>
              <td>{t.merchant || t.description}{sameMerchant && sameAmount && <em className="wallet-similar-badge">same amount</em>}</td>
              <td>{account?.nickname ?? '—'}</td>
              <td><span className="category-tag" style={{ backgroundColor: `${current.color}18`, color: current.color }}>{current.name}</span></td>
              <td className={`amount ${t.direction === 'credit' ? 'wallet-credit' : ''}`}><strong>{t.direction === 'credit' ? '+' : ''}{money.exact.format(t.amount)}</strong></td>
            </tr>
          })}</tbody>
        </table>
      </div>
    </div>
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="import-modal wallet-import-wide" onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
        <p className="section-label">SIMILAR TRANSACTIONS</p>
        <h2>Apply <span style={{ color: category.color }}>{category.name}</span> to these too?</h2>
        <p>You set <strong>{source.merchant || source.description}</strong> ({money.exact.format(source.amount)}, {formatDay(source.date)}) to {category.name}. These transactions look related.</p>
        {matches.length > 1 && <label className="wallet-select-all">
          <Checkbox checked={everythingOn} indeterminate={!everythingOn && selected.size > 0} onChange={() => setGroup(matches, !everythingOn)} label="Select all suggestions"/>
          <span>Select all {matches.length} suggestions</span>
        </label>}
        {renderGroup('Same merchant', `${merchantMatches.length} found`, merchantMatches)}
        {renderGroup('Same amount, different merchant', 'Possibly the same recurring charge under another name', amountMatches)}
        <div className="modal-actions">
          <button className="btn secondary" onClick={onClose}>Just this one</button>
          <button className="btn primary" disabled={!selected.size} onClick={() => onApply([...selected])}>
            {selected.size ? `Update ${selected.size} transaction${selected.size === 1 ? '' : 's'}` : 'Select transactions to update'}
          </button>
        </div>
      </section>
    </div>
  )
}
