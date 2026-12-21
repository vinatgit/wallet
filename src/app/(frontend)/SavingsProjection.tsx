'use client'

import { useMemo, useState } from 'react'
import type { TaxReturnData, TransactionData } from '@/lib/wallet-data'
import { project, type Assumption } from '@/lib/projection'
import { taxFormsFor } from '@/lib/tax-forms'
import { ChartTooltip } from './NetWorth'
import { useMoney } from './money'

const percent = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`
const signedPercent = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value * 100).toFixed(1)}%`

/** "from 4 years of your data", or how much of it is still a typical figure. */
const basis = (assumption: Assumption, typical: string) =>
  assumption.own === null ? `a typical ${typical}, until you have two years to compare` : `your last ${assumption.years === 1 ? 'year' : `${assumption.years} years`} (${signedPercent(assumption.own)}), blended with a typical ${typical}${assumption.capped ? ' and capped to stay cautious' : ''}`

/** How far the history part of the chart reaches back. */
const HISTORY_YEARS = 8

export default function SavingsProjection({ netWorth, taxReturns, transactions }: {
  /** Net worth for each year you have balances for; the current year's is today's. */
  netWorth: Array<{ year: number; net: number }>
  taxReturns: TaxReturnData[]
  transactions: TransactionData[]
}) {
  const money = useMoney()
  const forms = taxFormsFor(money.currency)
  const [hovered, setHovered] = useState<number | null>(null)
  const result = useMemo(
    () => project({ netWorth, taxReturns, transactions, startMonth: money.currency === 'INR' ? 3 : 0 }),
    [netWorth, taxReturns, transactions, money.currency],
  )

  if ('needs' in result) {
    // Nothing to say until there's a net worth to project from.
    if (!netWorth.length) return null
    return <section className="panel projection-panel">
      <div className="panel-heading"><div><p className="section-label">SAVINGS & PROJECTION</p><h3>Where you’re heading</h3></div></div>
      <p className="projection-empty">Wallet works this out on its own once it has {result.needs.join(' and ')}.</p>
    </section>
  }

  const { savings, years, base, milestones, income, spending, returns, spread } = result
  const latest = savings[savings.length - 1]
  const end = years[years.length - 1]

  // ---- Chart: what happened as a solid line, what's ahead as a dashed line inside its band ----
  const history = netWorth.filter(item => item.year <= base.year).sort((a, b) => a.year - b.year).slice(-HISTORY_YEARS)
  const points = [...history.map(item => ({ year: item.year, low: item.net, mid: item.net, high: item.net, projected: false })), ...years.map(item => ({ ...item, projected: true }))]
  const [top, bottom, left, right] = [26, 225, 44, 610]
  const max = Math.max(1, ...points.map(point => point.high))
  const min = Math.min(0, ...points.map(point => point.low))
  const x = (index: number) => (points.length > 1 ? left + (index * (right - left)) / (points.length - 1) : (left + right) / 2)
  const y = (value: number) => bottom - ((value - min) / (max - min)) * (bottom - top)
  const todayIndex = history.length - 1
  const ahead = points.map((point, index) => ({ point, index })).filter(({ index }) => index >= todayIndex)
  const band = [...ahead.map(({ point, index }) => `${x(index)},${y(point.high)}`), ...[...ahead].reverse().map(({ point, index }) => `${x(index)},${y(point.low)}`)].join(' ')
  const slot = points.length > 1 ? (right - left) / (points.length - 1) : right - left
  // Label every year when they fit, otherwise every other one, always ending on the last.
  const labelled = (index: number) => points.length <= 12 || (points.length - 1 - index) % 2 === 0
  const active = hovered !== null ? points[hovered] : null

  return <section className="panel projection-panel">
    <div className="panel-heading">
      <div><p className="section-label">SAVINGS & PROJECTION</p><h3>Where you’re heading</h3></div>
      <div className="worth-legend"><span className="net"></span>Net worth<span className="projected"></span>Projected<span className="band"></span>Likely range<small>Hover a year for figures</small></div>
    </div>

    <div className="projection-stats">
      {latest && <div>
        <span>Savings rate, {forms.yearLabel(latest.year)}</span>
        <strong>{latest.rate === null ? '—' : percent(latest.rate)}</strong>
        <small>{latest.saved >= 0 ? 'Saved' : 'Overspent by'} {money.whole.format(Math.abs(latest.saved))} of {money.whole.format(latest.income)} after tax</small>
      </div>}
      <div>
        <span>Net worth in {end.year}</span>
        <strong>{money.compact.format(end.mid)}</strong>
        <small>Likely between {money.compact.format(end.low)} and {money.compact.format(end.high)}</small>
      </div>
      {milestones.slice(0, 2).map(milestone => <div key={milestone.amount}>
        <span>Reaching {money.compact.format(milestone.amount)}</span>
        <strong>{milestone.to === null ? `${milestone.from} or later` : milestone.to === milestone.from ? milestone.from : `${milestone.from}–${milestone.to}`}</strong>
        <small>At your current pace</small>
      </div>)}
    </div>

    <div className="chart-hover-wrap worth-chart" onMouseLeave={() => setHovered(null)}>
      <svg viewBox="0 0 640 270" role="img" aria-label="Net worth so far and projected for the next ten years">
        {[top, (top + bottom) / 2].map(lineY => <line key={lineY} x1="30" y1={lineY} x2="620" y2={lineY} className="grid-line"/>)}
        <line x1="30" y1={y(0)} x2="620" y2={y(0)} className="zero-line"/>
        <text x="30" y={top - 6} className="chart-scale">{money.compact.format(max)}</text>
        <polygon points={band} className="projection-band"/>
        {history.length > 1 && <polyline points={history.map((item, index) => `${x(index)},${y(item.net)}`).join(' ')} className="net-worth-line"/>}
        <polyline points={ahead.map(({ point, index }) => `${x(index)},${y(point.mid)}`).join(' ')} className="projection-line"/>
        {points.map((point, index) => <g key={point.year} className={`worth-year ${hovered === index ? 'active' : ''}`} onMouseEnter={() => setHovered(index)}>
          <rect x={x(index) - slot / 2} y={0} width={slot} height={270} className="chart-hit"/>
          {(!point.projected || hovered === index) && <circle cx={x(index)} cy={y(point.mid)} r={hovered === index ? 5.5 : 4} className={point.projected ? 'worth-dot projected' : 'worth-dot'}/>}
          {labelled(index) && <text x={x(index)} y="258" textAnchor="middle" className="chart-year">{points.length > 12 ? `’${String(point.year % 100).padStart(2, '0')}` : point.year}</text>}
        </g>)}
      </svg>
      {active && hovered !== null && <ChartTooltip
        x={x(hovered) + 14}
        y={Math.max(10, y(active.high) - 10)}
        title={!active.projected ? (active.year === base.year ? `${active.year} · today` : `Dec 31, ${active.year}`) : `Dec 31, ${active.year} · projected`}
        rows={active.projected
          ? [
            { label: 'Net worth', value: money.signed(active.mid) },
            { label: 'Likely range', value: `${money.compact.format(active.low)} – ${money.compact.format(active.high)}` },
            { label: 'Saved that year', value: money.signed(years[hovered - history.length].saved) },
          ]
          : [{ label: 'Net worth', value: money.signed(active.mid) }]}
      />}
    </div>

    <p className="projection-basis">
      Worked out from your own numbers, nothing to fill in. <strong>Income {signedPercent(income.rate)} a year</strong> from {basis(income, '3%')}. <strong>Spending {signedPercent(spending.rate)} a year</strong> from {basis(spending, '3%')}. <strong>Returns {percent(returns.rate, 1)} a year</strong>{returns.own === null ? ', a typical figure until a year of your savings and balances can be compared' : ` from what your net worth grew beyond your savings (${signedPercent(returns.own)} a year over ${returns.years === 1 ? '1 year' : `${returns.years} years`}), blended with a typical 5%${returns.capped ? ' and capped to stay cautious' : ''}`}. The range is {percent(spread, 1)} either side of that return, and narrows as your history grows. This is an estimate, not advice.
    </p>

    {savings.length > 0 && <div className="table-wrap">
      <table className="projection-table">
        <thead><tr><th>Year</th><th className="amount">After-tax income</th><th className="amount">Spent</th><th className="amount">Saved</th><th className="amount">Savings rate</th><th className="amount">Growth beyond savings</th></tr></thead>
        <tbody>
          {[...savings].reverse().map(item => <tr key={item.year}>
            <th scope="row">{forms.yearLabel(item.year)}</th>
            <td className="amount">{money.whole.format(item.income)}</td>
            <td className="amount">{money.whole.format(item.spent)}</td>
            <td className="amount">{money.signed(item.saved)}</td>
            <td className="amount">{item.rate === null ? '—' : percent(item.rate)}</td>
            <td className="amount">{item.growth === null ? '—' : money.signed(item.growth)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}
  </section>
}
