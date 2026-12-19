'use client'

import { useState } from 'react'
import Dropdown from './Dropdown'
import { Icon } from './ui'
import {
  UNCATEGORIZED_KEY,
  buildGrids,
  compareFor,
  rankCategories,
  seriesFor,
  shownYears,
  monthChange,
  yearChange,
  type ChartCompare,
  type ChartRow,
  type ChartZoom,
} from '@/lib/spending-chart'

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdCompact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
/** Categories shown before "Show all". */
const TOP_CATEGORIES = 9

type Category = { id: number; name: string; color: string }

type Props = {
  rows: ChartRow[]
  /** Every year with transactions, oldest first. */
  years: number[]
  year: number
  selectedMonth: number
  period: 'year' | 'month'
  /** The last month with data in `year` (11 for a finished year). */
  lastMonthOfYear: number
  reimbursed: boolean
  categoryOf: (id: number | null) => Category
  onSelectYear: (year: number) => void
  onSelectMonth: (month: number | null) => void
  onShowCategory: (id: number) => void
}

export default function SpendingOverTime(props: Props) {
  const { rows, year, period, selectedMonth, reimbursed, categoryOf } = props
  const [zoom, setZoom] = useState<ChartZoom>(period === 'month' ? 'months' : 'years')
  // Choosing Month at the top zooms the chart into that year's months.
  const [seenPeriod, setSeenPeriod] = useState(period)
  if (seenPeriod !== period) {
    setSeenPeriod(period)
    if (period === 'month') setZoom('months')
  }
  const [view, setView] = useState<'total' | 'category'>('total')
  const [compare, setCompare] = useState<ChartCompare>('lastYear')
  const [showAll, setShowAll] = useState(false)

  const grids = buildGrids(rows)
  const years = shownYears(props.years)
  const labels = zoom === 'years' ? years.map(String) : monthNames
  // With a year selected (or zoomed out) the only comparison is the year before: "previous" in the
  // menu. Zoomed into a year's months, that means each month against the same month a year earlier.
  // With a month selected: the month before, or the same month last year.
  const monthMode = period === 'month' && zoom === 'months'
  const effectiveCompare: ChartCompare = !monthMode && compare === 'lastYear' ? 'previous' : compare
  const seriesCompare: ChartCompare = effectiveCompare !== 'none' && zoom === 'months' && !monthMode ? 'lastYear' : effectiveCompare
  const previousMonth = selectedMonth === 0 ? `Dec ${year - 1}` : monthNames[selectedMonth - 1]
  const selectedIndex = zoom === 'years' ? years.indexOf(year) : period === 'month' ? selectedMonth : -1
  const yearIndex = props.years.indexOf(year)
  const measure = reimbursed ? 'Reimbursed' : 'Spending'

  const current = seriesFor(grids.total, zoom, year, years)
  const compared = compareFor(grids.total, zoom, year, years, seriesCompare)
  const compareLabel = zoom === 'years' ? 'Year before' : seriesCompare === 'lastYear' ? String(year - 1) : 'Month before'
  const changeLabel = !monthMode ? String(year - 1) : effectiveCompare === 'lastYear' ? `${monthNames[selectedMonth]} ${year - 1}` : previousMonth

  // With a month selected, categories are ranked by that month, then by the rest of what's shown.
  const ranked = rankCategories(grids, zoom, year, years)
    .map(item => ({ ...item, month: monthMode ? grids.byCategory.get(item.id)!.get(year)?.[selectedMonth] ?? 0 : 0 }))
    .sort((a, b) => b.month - a.month || b.total - a.total)
  const shownCategories = showAll ? ranked : ranked.slice(0, TOP_CATEGORIES)

  function clickBar(index: number) {
    if (zoom === 'years') {
      props.onSelectYear(years[index])
      setZoom('months')
    } else {
      // Clicking the selected month again goes back to the whole year.
      props.onSelectMonth(period === 'month' && selectedMonth === index ? null : index)
    }
  }

  return <article className="panel spend-panel">
    <div className="panel-heading spend-heading">
      <div>
        <p className="section-label">{zoom === 'years' ? 'LONG-TERM VIEW' : `WITHIN ${year}`}</p>
        <h3>{measure} over time</h3>
        <nav className="spend-crumbs" aria-label="Chart zoom">
          {zoom === 'years'
            ? <strong>All years</strong>
            : <><button type="button" className="text-button" onClick={() => { setZoom('years'); if (period === 'month') props.onSelectMonth(null) }}>All years</button><span>›</span><strong>{year}</strong></>}
        </nav>
      </div>
      <div className="spend-controls">
        {zoom === 'months' && <div className="spend-arrows">
          <button type="button" aria-label="Previous year" disabled={yearIndex <= 0} onClick={() => props.onSelectYear(props.years[yearIndex - 1])}><Icon name="chevron" size={15}/></button>
          <button type="button" aria-label="Next year" disabled={yearIndex < 0 || yearIndex >= props.years.length - 1} onClick={() => props.onSelectYear(props.years[yearIndex + 1])}><Icon name="chevron" size={15}/></button>
        </div>}
        <div className="period-toggle" aria-label="Chart view">
          <button type="button" className={view === 'total' ? 'active' : ''} onClick={() => setView('total')}>Total</button>
          <button type="button" className={view === 'category' ? 'active' : ''} onClick={() => setView('category')}>By category</button>
        </div>
        <Dropdown
          ariaLabel="Compare with"
          icon={<span className="spend-compare-label">Compare</span>}
          options={monthMode
            ? [{ value: 'none', label: 'None' }, { value: 'previous', label: 'Previous month' }, { value: 'lastYear', label: 'Same month last year' }]
            : [{ value: 'none', label: 'None' }, { value: 'previous', label: 'Previous year' }]}
          value={effectiveCompare}
          onChange={value => setCompare(value as ChartCompare)}
        />
      </div>
    </div>

    {view === 'total'
      ? <>
        <BarChart labels={labels} values={current} compare={compared} selected={selectedIndex} zoom={zoom} onClick={clickBar}/>
        <div className="spend-legend">
          <span><i className="current"/>{zoom === 'years' ? measure : year}</span>
          {compared && <span><i className="compare"/>{compareLabel}</span>}
          <small>{zoom === 'years' ? 'Click a year to see its months.' : period === 'month' ? `${monthNames[selectedMonth]} is selected. Click it again for the whole year.` : 'Click a month to focus the page on it.'}</small>
        </div>
      </>
      : <>
        {ranked.length === 0 && <p className="wallet-muted">{reimbursed ? 'No reimbursements here.' : 'No spending here.'}</p>}
        <div className="spend-grid">
          {shownCategories.map(({ id, total, month }) => {
            const category = id === UNCATEGORIZED_KEY ? categoryOf(null) : categoryOf(id)
            const grid = grids.byCategory.get(id)!
            const values = seriesFor(grid, zoom, year, years)
            const before = compareFor(grid, zoom, year, years, seriesCompare)
            const change = effectiveCompare === 'none' ? null : monthMode ? monthChange(grid, year, selectedMonth, effectiveCompare) : yearChange(grid, year, props.lastMonthOfYear)
            return <button type="button" className="spend-card" key={id} title={`See ${category.name} transactions`} onClick={() => props.onShowCategory(id)}>
              <span className="spend-card-top">
                <span className="spend-card-name"><i style={{ backgroundColor: category.color }}/>{category.name}</span>
                <strong>{monthMode ? <><small>{monthNames[selectedMonth]}</small> {usd.format(month)}</> : usd.format(total)}</strong>
              </span>
              <span className={`spend-card-change ${change === null ? '' : change > 0 ? 'up' : 'down'}`}>
                {change === null ? '\u00a0' : `${zoom === 'years' ? `${year}: ` : ''}${change > 0 ? '↑' : '↓'} ${Math.abs(change).toFixed(0)}% vs ${changeLabel}`}
              </span>
              <Sparkline values={values} compare={before} color={category.color} selected={selectedIndex} labels={labels}/>
              <span className="spend-card-axis"><span>{labels[0]}</span>{labels.length > 2 && <span>{labels[Math.floor((labels.length - 1) / 2)]}</span>}<span>{labels[labels.length - 1]}</span></span>
            </button>
          })}
        </div>
        <div className="spend-legend">
          {ranked.length > TOP_CATEGORIES && <button type="button" className="text-button" onClick={() => setShowAll(!showAll)}>{showAll ? `Show top ${TOP_CATEGORIES}` : `Show all ${ranked.length}`}</button>}
          {ranked.length > 0 && <small>Each chart has its own scale{effectiveCompare !== 'none' ? `; the dashed line is ${compareLabel === 'Year before' ? 'the year before' : compareLabel === 'Month before' ? 'the month before' : year - 1}` : ''}. Click one to see its transactions.</small>}
        </div>
      </>}
  </article>
}

function BarChart({ labels, values, compare, selected, zoom, onClick }: {
  labels: string[]
  values: number[]
  compare: number[] | null
  selected: number
  zoom: ChartZoom
  onClick: (index: number) => void
}) {
  const all = [...values, ...(compare ?? [])]
  const maxUp = Math.max(0, ...all)
  const maxDown = Math.max(0, ...all.map(value => -value))
  // One scale for both directions, so a -$200 bar is as long as a $200 bar.
  const scale = 150 / Math.max(1, maxUp + maxDown)
  const labelSpace = 22
  const upZone = maxUp * scale + labelSpace
  const downZone = maxDown > 0 ? maxDown * scale + labelSpace : 0
  const bar = (value: number, className: string, title: string) => <span className={`bar ${className} ${value < 0 ? 'negative' : ''}`} title={title} style={{ height: `${Math.max(2, Math.abs(value) * scale)}px` }}/>
  return <div className={`spend-bars ${zoom} ${compare ? 'paired' : ''}`}>
    {maxDown > 0 && <span className="wallet-zero-axis" style={{ bottom: `${downZone + 26}px` }}/>}
    {values.map((value, index) => {
      const before = compare?.[index]
      const title = `${labels[index]}: ${usd.format(value)}${before !== undefined ? ` (vs ${usd.format(before)})` : ''}`
      return <button type="button" key={labels[index]} className={`spend-column ${index === selected ? 'selected' : ''}`} aria-label={title} aria-pressed={index === selected} onClick={() => onClick(index)}>
        <span className="spend-zone up" style={{ height: `${upZone}px` }}>
          {value >= 0 && <span className="bar-value">{usdCompact.format(value)}</span>}
          <span className="spend-pair">
            {before !== undefined && (before > 0 ? bar(before, 'compare', title) : <span className="bar-spacer"/>)}
            {value >= 0 ? bar(value, 'current', title) : <span className="bar-spacer"/>}
          </span>
        </span>
        {maxDown > 0 && <span className="spend-zone down" style={{ height: `${downZone}px` }}>
          <span className="spend-pair">
            {before !== undefined && (before < 0 ? bar(before, 'compare', title) : <span className="bar-spacer"/>)}
            {value < 0 ? bar(value, 'current', title) : <span className="bar-spacer"/>}
          </span>
          {value < 0 && <span className="bar-value">{usdCompact.format(value)}</span>}
        </span>}
        <span className="spend-label">{labels[index]}</span>
      </button>
    })}
  </div>
}

function Sparkline({ values, compare, color, selected, labels }: { values: number[]; compare: number[] | null; color: string; selected: number; labels: string[] }) {
  const all = [...values, ...(compare ?? [])]
  const max = Math.max(1, ...all)
  const min = Math.min(0, ...all)
  const width = 300
  const height = 80
  const x = (index: number) => 4 + (index * (width - 8)) / Math.max(1, values.length - 1)
  const y = (value: number) => height - 4 - ((value - min) / (max - min)) * (height - 14)
  const path = (series: number[]) => series.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join('')
  return <svg className="spend-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={values.map((value, index) => `${labels[index]} ${usd.format(value)}`).join(', ')}>
    <line x1="0" x2={width} y1={y(0)} y2={y(0)} className="spend-spark-base"/>
    {selected >= 0 && <line x1={x(selected)} x2={x(selected)} y1="0" y2={height} className="spend-spark-selected"/>}
    {compare && <path d={path(compare)} className="spend-spark-compare" vectorEffect="non-scaling-stroke"/>}
    <path d={`${path(values)}L${x(values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={color} opacity=".13"/>
    <path d={path(values)} stroke={color} className="spend-spark-line" vectorEffect="non-scaling-stroke"/>
  </svg>
}
