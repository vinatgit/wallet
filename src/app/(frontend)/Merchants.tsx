'use client'

import { useState } from 'react'
import { byChange, bySpend, type MerchantSummary, type PriceChange } from '@/lib/merchants'
import { useMoney } from './money'
import { formatDay } from './ui'

type Category = { id: number; name: string; color: string }

/** A merchant's row in Top merchants: the period's spend and visits, plus the change comparison. */
export type TopMerchantRow = MerchantSummary & {
  /** Spent in the compared period (the latest year in All time). */
  now: number
}

const VISIBLE = 8

/**
 * Top merchants on the Overview: spend, visits and average bill per merchant, and how each moved
 * since the period it's compared with. With one category filtered, it opens sorted by change, so
 * it explains what moved that category.
 */
export function TopMerchants({ rows, title, compareLabel, canCompare, category, reimbursed, categoryOf, onShow }: {
  rows: TopMerchantRow[]
  title: string
  compareLabel: string
  canCompare: boolean
  category: Category | null
  reimbursed: boolean
  categoryOf: (id: number | null) => Category
  onShow: (key: string) => void
}) {
  const money = useMoney()
  const [sort, setSort] = useState<'spend' | 'change' | null>(null)
  const [showAll, setShowAll] = useState(false)
  const sortBy = !canCompare ? 'spend' : sort ?? (category ? 'change' : 'spend')
  // byChange compares total with prior, so it gets the compared period's spend as the total.
  const sorted = sortBy === 'change'
    ? byChange(rows.map(row => ({ ...row, total: row.now, spent: row.total }))).map(row => ({ ...row, total: row.spent }))
    : bySpend(rows)
  const visible = showAll ? sorted : sorted.slice(0, VISIBLE)
  const categoryChange = rows.reduce((total, row) => total + row.now - row.prior, 0)

  return <section className="panel wallet-merchants" aria-label="Top merchants">
    <div className="panel-heading">
      <div>
        <p className="section-label">{sortBy === 'change' ? `WHAT CHANGED · ${compareLabel.replace(/^vs /, `${title} vs `).toUpperCase()}` : `MERCHANTS · ${title.toUpperCase()}`}</p>
        <h3>{sortBy === 'change' && category
          ? <>{category.name} {categoryChange >= 0 ? '↑' : '↓'} {money.whole.format(Math.abs(categoryChange))}</>
          : sortBy === 'change' ? 'Biggest changes by merchant' : 'Top merchants'}</h3>
      </div>
      {canCompare && <div className="period-toggle" aria-label="Sort merchants">
        <button className={sortBy === 'spend' ? 'active' : ''} onClick={() => setSort('spend')}>By spend</button>
        <button className={sortBy === 'change' ? 'active' : ''} onClick={() => setSort('change')}>By change</button>
      </div>}
    </div>
    {sorted.length === 0
      ? <p className="wallet-muted">{sortBy === 'change' ? 'No merchant changed.' : reimbursed ? 'No reimbursements in this period.' : 'No spending in this period.'}</p>
      : <div className="wallet-merchant-table" role="table">
        <div className="wallet-merchant-row head" role="row">
          <span role="columnheader">Merchant</span>
          <span role="columnheader">Visits</span>
          <span role="columnheader">Avg bill</span>
          <span role="columnheader">{reimbursed ? 'Paid back' : 'Spent'}</span>
          {canCompare && <span role="columnheader">{compareLabel}</span>}
        </div>
        {visible.map(row => {
          const change = row.now - row.prior
          const isNew = canCompare && row.prior === 0 && row.now > 0
          const isGone = canCompare && row.prior > 0 && row.now === 0
          return <button type="button" role="row" className="wallet-merchant-row" key={row.key} title={`See ${row.label}`} onClick={() => onShow(row.key)}>
            <span role="cell" className="wallet-merchant-name">
              <i style={{ backgroundColor: categoryOf(row.categoryId).color }}/>
              <span>{row.label}</span>
              {isNew && <b className="wallet-merchant-tag">New</b>}
              {isGone && <b className="wallet-merchant-tag gone">Stopped</b>}
            </span>
            <span role="cell">{row.visits}</span>
            <span role="cell">{row.visits ? money.whole.format(row.total / row.visits) : '—'}</span>
            <span role="cell"><strong>{money.whole.format(row.total)}</strong></span>
            {canCompare && <span role="cell" className={Math.abs(change) < 1 ? '' : change > 0 ? 'wallet-merchant-up' : 'wallet-merchant-down'}>
              {Math.abs(change) < 1 ? '—' : `${change > 0 ? '+' : '−'}${money.whole.format(Math.abs(change))}`}
            </span>}
          </button>
        })}
      </div>}
    {sorted.length > VISIBLE && <button type="button" className="text-button wallet-merchant-more" onClick={() => setShowAll(value => !value)}>
      {showAll ? 'Show fewer' : `Show all ${sorted.length} merchants`}
    </button>}
  </section>
}

export type MerchantDetails = {
  label: string
  category: Category
  first: string
  last: string
  visits: number
  years: { year: number; visits: number; average: number }[]
  priceChanges: PriceChange[]
  cards: { label: string; value: number }[]
  /** The bank names behind it, each with its own category; more than one for a group. */
  names: { key: string; label: string; value: number; category: { name: string; color: string } }[]
}

/** With one merchant filtered, this takes the place of the category breakdown. */
export function MerchantPanel({ merchant, periodLabel, onEditGroup }: { merchant: MerchantDetails; periodLabel: string; onEditGroup: () => void }) {
  const money = useMoney()
  const percent = (from: number, to: number) => `${to > from ? '↑' : '↓'} ${Math.abs(((to - from) / from) * 100).toFixed(0)}%`
  return <article className="panel category-panel wallet-merchant-panel" aria-label={`${merchant.label} details`}>
    <div className="panel-heading"><div><p className="section-label">MERCHANT · {periodLabel.toUpperCase()}</p><h3>{merchant.label}</h3></div>
      <button type="button" className="text-button" onClick={onEditGroup}>{merchant.names.length > 1 ? 'Edit group' : 'Rename or group'}</button>
    </div>
    <dl className="wallet-merchant-facts">
      <div><dt>Usual category</dt><dd><i style={{ backgroundColor: merchant.category.color }}/>{merchant.category.name}</dd></div>
      <div><dt>First seen</dt><dd>{formatDay(merchant.first)}</dd></div>
      <div><dt>Last seen</dt><dd>{formatDay(merchant.last)}</dd></div>
    </dl>
    {merchant.names.length > 1 && <>
      <p className="wallet-merchant-sub">In this group</p>
      <ul className="wallet-merchant-list">{merchant.names.map(name => <li key={name.key}>
        <span className="wallet-merchant-name-cell"><i style={{ backgroundColor: name.category.color }}/>{name.label}<small>{name.category.name}</small></span>
        <strong>{money.whole.format(name.value)}</strong>
      </li>)}</ul>
    </>}
    {merchant.cards.length > 0 && <>
      <p className="wallet-merchant-sub">Paid with</p>
      <ul className="wallet-merchant-list">{merchant.cards.map(card => <li key={card.label}><span>{card.label}</span><strong>{money.whole.format(card.value)}</strong></li>)}</ul>
    </>}
    {merchant.priceChanges.length > 0 ? <>
      <p className="wallet-merchant-sub">Price changes</p>
      <ul className="wallet-merchant-list">{[...merchant.priceChanges].reverse().map(change => <li key={change.date}>
        <span>{formatDay(change.date)}</span>
        <strong>{money.exact.format(change.from)} → {money.exact.format(change.to)}</strong>
        <em className={change.to > change.from ? 'wallet-merchant-up' : 'wallet-merchant-down'}>{percent(change.from, change.to)}</em>
      </li>)}</ul>
    </> : merchant.years.length > 0 && <>
      <p className="wallet-merchant-sub">Average bill by year</p>
      <ul className="wallet-merchant-list">{merchant.years.map((year, index) => {
        const before = merchant.years[index - 1]
        return <li key={year.year}>
          <span>{year.year}</span>
          <strong>{money.whole.format(year.average)} <small>· {year.visits} visit{year.visits === 1 ? '' : 's'}</small></strong>
          <em className={before ? (year.average > before.average ? 'wallet-merchant-up' : 'wallet-merchant-down') : ''}>{before ? percent(before.average, year.average) : ''}</em>
        </li>
      })}</ul>
    </>}
  </article>
}
