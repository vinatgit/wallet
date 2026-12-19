'use client'

import { useState, type PointerEvent } from 'react'
import Dropdown from './Dropdown'
import {
  UNCATEGORIZED_KEY,
  buildGrids,
  compareFor,
  comparedMonth,
  dailyFor,
  daysIn,
  rankCategories,
  runningTotal,
  seriesFor,
  shownYears,
  toDateChange,
  yearChange,
  type ChartRow,
} from '@/lib/spending-chart'

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fullMonthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdCompact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
/** Categories shown before "Show all". */
const TOP_CATEGORIES = 9

type Category = { id: number; name: string; color: string }
type MonthCompare = 'previous' | 'lastYear'

type Props = {
  rows: ChartRow[]
  /** Every year with transactions, oldest first. */
  years: number[]
  year: number
  selectedMonth: number
  period: 'all' | 'year' | 'month'
  /** The last month with data in `year` (11 for a finished year). */
  lastMonthOfYear: number
  /** The latest transaction's date, to tell a month still in progress. */
  latestDate: string
  reimbursed: boolean
  categoryOf: (id: number | null) => Category
  onOpenYear: (year: number) => void
  onOpenMonth: (month: number) => void
  onShowCategory: (id: number) => void
}

/**
 * The chart always shows the level below what's selected at the top: years for All, a year's
 * months, or a month's days. By category, each category gets its own small chart over the same
 * span; a month shows spending to date, so it can be compared day for day with another month.
 */
export default function SpendingOverTime(props: Props) {
  const { rows, year, period, selectedMonth: month, reimbursed, categoryOf } = props
  const [view, setView] = useState<'total' | 'category'>('total')
  const [compare, setCompare] = useState<MonthCompare>('previous')
  const [showAll, setShowAll] = useState(false)

  const grids = buildGrids(rows)
  const years = shownYears(props.years)
  const dayCount = daysIn(year, month)
  const dayLabels = Array.from({ length: dayCount }, (_, index) => String(index + 1))
  const labels = period === 'all' ? years.map(String) : period === 'year' ? monthNames : dayLabels
  const measure = reimbursed ? 'Reimbursed' : 'Spending'

  // A month still in progress is compared with the same days of the other month.
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
  const lastDay = props.latestDate.startsWith(monthKey) ? Number(props.latestDate.slice(8, 10)) : dayCount
  const other = comparedMonth(year, month, compare)
  const otherLabel = compare === 'lastYear' ? `${monthNames[month]} ${year - 1}` : `${monthNames[other.month]}${other.year !== year ? ` ${other.year}` : ''}`

  const totals = period === 'month' ? dailyFor(rows, year, month) : seriesFor(grids.total, period === 'all' ? 'years' : 'months', year, years)

  // Categories ranked by their total in what's shown.
  const ranked = period === 'month'
    ? [...grids.byCategory.entries()].map(([id, grid]) => ({ id, total: grid.get(year)?.[month] ?? 0 })).filter(item => item.total > 0).sort((a, b) => b.total - a.total)
    : rankCategories(grids, period === 'all' ? 'years' : 'months', year, years)
  const shownCategories = showAll ? ranked : ranked.slice(0, TOP_CATEGORIES)

  function clickBar(index: number) {
    if (period === 'all') props.onOpenYear(years[index])
    else if (period === 'year') props.onOpenMonth(index)
  }

  const label = period === 'all' ? 'LONG-TERM VIEW' : period === 'year' ? `WITHIN ${year}` : `${fullMonthNames[month].toUpperCase()} ${year}`
  return <article className="panel spend-panel">
    <div className="panel-heading spend-heading">
      <div>
        <p className="section-label">{label}</p>
        <h3>{measure} over time</h3>
      </div>
      <div className="spend-controls">
        <div className="period-toggle" aria-label="Chart view">
          <button type="button" className={view === 'total' ? 'active' : ''} onClick={() => setView('total')}>Total</button>
          <button type="button" className={view === 'category' ? 'active' : ''} onClick={() => setView('category')}>By category</button>
        </div>
        {view === 'category' && period === 'month' && <Dropdown
          ariaLabel="Compare with"
          icon={<span className="spend-compare-label">Compare</span>}
          options={[{ value: 'previous', label: 'Previous month' }, { value: 'lastYear', label: 'Same month last year' }]}
          value={compare}
          onChange={value => setCompare(value as MonthCompare)}
        />}
      </div>
    </div>

    {view === 'total'
      ? <>
        <BarChart labels={labels} values={totals} kind={period === 'all' ? 'years' : period === 'year' ? 'months' : 'days'} onClick={period === 'month' ? null : clickBar}/>
        <div className="spend-legend">
          <small>{period === 'all' ? 'Click a year to see its months.' : period === 'year' ? 'Click a month to see its days.' : 'Each bar is one day.'}</small>
        </div>
      </>
      : <>
        {ranked.length === 0 && <p className="wallet-muted">{reimbursed ? 'No reimbursements here.' : 'No spending here.'}</p>}
        <div className="spend-grid">
          {shownCategories.map(({ id, total }) => {
            const category = id === UNCATEGORIZED_KEY ? categoryOf(null) : categoryOf(id)
            const grid = grids.byCategory.get(id)!
            let values: number[]
            let before: number[] | null = null
            let change: number | null = null
            let changeLabel = ''
            // What the hover label calls a point on the line, and on the dashed line.
            let pointName = (index: number) => labels[index]
            let compareName = (index: number) => labels[index]
            if (period === 'all') {
              values = seriesFor(grid, 'years', year, years)
            } else if (period === 'year') {
              values = seriesFor(grid, 'months', year, years)
              before = compareFor(grid, 'months', year, years, 'lastYear')
              change = yearChange(grid, year, props.lastMonthOfYear)
              // A year in progress is compared over the same months, and says so.
              changeLabel = props.lastMonthOfYear === 11 ? String(year - 1)
                : `${props.lastMonthOfYear === 0 ? 'Jan' : `Jan–${monthNames[props.lastMonthOfYear]}`} ${year - 1}`
              pointName = index => `${labels[index]} ${year}`
              compareName = index => `${labels[index]} ${year - 1}`
            } else {
              const days = dailyFor(rows, year, month, id)
              const otherDays = dailyFor(rows, other.year, other.month, id)
              values = runningTotal(days).slice(0, lastDay)
              before = runningTotal(otherDays)
              change = toDateChange(days, otherDays, lastDay)
              changeLabel = otherLabel
              // Running totals: what was spent from the 1st up to that day.
              const upTo = (name: string, index: number) => `${name} 1${index ? `–${index + 1}` : ''}`
              pointName = index => upTo(monthNames[month], index)
              compareName = index => `${upTo(monthNames[other.month], index)}${other.year !== year ? `, ${other.year}` : ''}`
            }
            return <button type="button" className="spend-card" key={id} title={`See ${category.name} transactions`} onClick={() => props.onShowCategory(id)}>
              <span className="spend-card-top">
                <span className="spend-card-name"><i style={{ backgroundColor: category.color }}/>{category.name}</span>
                <strong>{usd.format(total)}</strong>
              </span>
              <span className={`spend-card-change ${change === null || Math.abs(change) < 0.5 ? '' : change > 0 ? 'up' : 'down'}`}>
                {change === null ? '\u00a0' : `${Math.abs(change) < 0.5 ? 'Same as' : `${change > 0 ? '↑' : '↓'} ${Math.abs(change).toFixed(0)}% vs`} ${changeLabel}${period === 'month' && lastDay < dayCount ? ' to date' : ''}`}
              </span>
              <Sparkline values={values} compare={before} length={labels.length} color={category.color} labels={labels} pointName={pointName} compareName={compareName}/>
              <span className="spend-card-axis"><span>{labels[0]}</span>{labels.length > 2 && <span>{labels[Math.floor((labels.length - 1) / 2)]}</span>}<span>{labels[labels.length - 1]}</span></span>
            </button>
          })}
        </div>
        <div className="spend-legend">
          {ranked.length > TOP_CATEGORIES && <button type="button" className="text-button" onClick={() => setShowAll(!showAll)}>{showAll ? `Show top ${TOP_CATEGORIES}` : `Show all ${ranked.length}`}</button>}
          {ranked.length > 0 && <small>{period === 'all'
            ? 'Each chart has its own scale.'
            : period === 'year'
              ? `Each chart has its own scale; the dashed line is ${year - 1}.`
              : `Spending to date through the month; the dashed line is ${otherLabel}.`} Click one to see its transactions.</small>}
        </div>
      </>}
  </article>
}

function BarChart({ labels, values, kind, onClick }: {
  labels: string[]
  values: number[]
  kind: 'years' | 'months' | 'days'
  onClick: ((index: number) => void) | null
}) {
  const maxUp = Math.max(0, ...values)
  const maxDown = Math.max(0, ...values.map(value => -value))
  // One scale for both directions, so a -$200 bar is as long as a $200 bar.
  const scale = 150 / Math.max(1, maxUp + maxDown)
  const labelSpace = kind === 'days' ? 6 : 22
  const upZone = maxUp * scale + labelSpace
  const downZone = maxDown > 0 ? maxDown * scale + labelSpace : 0
  // Days: label every fifth day so 31 labels don't collide.
  const showLabel = (index: number) => kind !== 'days' || index === 0 || (index + 1) % 5 === 0
  return <div className={`spend-bars ${kind}`}>
    {maxDown > 0 && <span className="wallet-zero-axis" style={{ bottom: `${downZone + 26}px` }}/>}
    {values.map((value, index) => {
      const title = `${kind === 'days' ? `Day ${labels[index]}` : labels[index]}: ${usd.format(value)}`
      const bar = <span className={`bar current ${value < 0 ? 'negative' : ''}`} style={{ height: `${value === 0 ? 0 : Math.max(2, Math.abs(value) * scale)}px` }}/>
      const content = <>
        <span className="spend-zone up" style={{ height: `${upZone}px` }}>
          {value >= 0 && kind !== 'days' && <span className="bar-value">{usdCompact.format(value)}</span>}
          {value >= 0 && bar}
        </span>
        {maxDown > 0 && <span className="spend-zone down" style={{ height: `${downZone}px` }}>
          {value < 0 && bar}
          {value < 0 && kind !== 'days' && <span className="bar-value">{usdCompact.format(value)}</span>}
        </span>}
        <span className="spend-label">{showLabel(index) ? labels[index] : ''}</span>
      </>
      return onClick
        ? <button type="button" key={labels[index]} className="spend-column" aria-label={title} title={title} onClick={() => onClick(index)}>{content}</button>
        : <span key={labels[index]} className="spend-column static" role="img" aria-label={title} title={title}>{content}</span>
    })}
  </div>
}

function Sparkline({ values, compare, length, color, labels, pointName, compareName }: {
  values: number[]
  compare: number[] | null
  length: number
  color: string
  labels: string[]
  pointName: (index: number) => string
  compareName: (index: number) => string
}) {
  // With a mouse, hovering shows the amounts at the nearest point (a tap on a phone opens the card instead).
  const [hovered, setHovered] = useState<number | null>(null)
  const all = [...values, ...(compare ?? [])]
  const max = Math.max(1, ...all)
  const min = Math.min(0, ...all)
  const width = 300
  const height = 80
  const x = (index: number) => 4 + (index * (width - 8)) / Math.max(1, length - 1)
  const y = (value: number) => height - 4 - ((value - min) / (max - min)) * (height - 14)
  const path = (series: number[]) => series.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join('')
  const last = values.length - 1
  const compared = compare?.slice(0, length) ?? null
  const track = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.pointerType !== 'mouse') return
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = ((event.clientX - box.left) / box.width) * width
    const index = Math.round(((fraction - 4) * Math.max(1, length - 1)) / (width - 8))
    setHovered(Math.min(length - 1, Math.max(0, index)))
  }
  const point = hovered === null ? null : {
    left: (x(hovered) / width) * 100,
    value: hovered < values.length ? values[hovered] : null,
    before: compared && hovered < compared.length ? compared[hovered] : null,
  }
  const at = (value: number) => `${(y(value) / height) * 100}%`
  return <span className="spend-spark-wrap" onPointerMove={track} onPointerLeave={() => setHovered(null)}>
    <svg className="spend-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={values.map((value, index) => `${labels[index]} ${usd.format(value)}`).join(', ')}>
      <line x1="0" x2={width} y1={y(0)} y2={y(0)} className="spend-spark-base"/>
      {compared && <path d={path(compared)} className="spend-spark-compare" vectorEffect="non-scaling-stroke"/>}
      {values.length > 0 && <path d={`${path(values)}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} fill={color} opacity=".13"/>}
      <path d={path(values)} stroke={color} className="spend-spark-line" vectorEffect="non-scaling-stroke"/>
    </svg>
    {point && hovered !== null && <span className="spend-hover" aria-hidden="true">
      <span className="spend-hover-guide" style={{ left: `${point.left}%` }}/>
      {point.before !== null && <span className="spend-hover-dot compare" style={{ left: `${point.left}%`, top: at(point.before) }}/>}
      {point.value !== null && <span className="spend-hover-dot" style={{ left: `${point.left}%`, top: at(point.value), borderColor: color }}/>}
      <span className={`spend-hover-label ${point.left < 30 ? 'start' : point.left > 70 ? 'end' : ''}`} style={{ left: `${point.left}%` }}>
        {point.value !== null && <span><i style={{ backgroundColor: color }}/>{pointName(hovered)} <b>{usd.format(point.value)}</b></span>}
        {point.before !== null && <span><i className="dashed"/>{compareName(hovered)} <b>{usd.format(point.before)}</b></span>}
      </span>
    </span>}
  </span>
}
