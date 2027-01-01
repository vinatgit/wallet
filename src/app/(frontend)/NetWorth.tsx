'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AccountData, HoldingData, HoldingSide, HoldingType, TaxReturnData, TransactionData } from '@/lib/wallet-data'
import { createHolding, deleteHolding, saveHoldingValue, setAccountClosed, updateHolding, type ActionResult, type HoldingRef } from './actions'
import Dropdown from './Dropdown'
import SavingsProjection from './SavingsProjection'
import { Icon } from './ui'
import { stripMoney } from '@/lib/money'
import { useMoney } from './money'


export const HOLDING_TYPE_LABELS: Record<HoldingType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  brokerage: 'Brokerage',
  retirement: 'Retirement',
  crypto: 'Crypto',
  property: 'Property',
  vehicle: 'Vehicle',
  'credit-card': 'Credit card',
  mortgage: 'Mortgage',
  'auto-loan': 'Auto loan',
  'student-loan': 'Student loan',
  'personal-loan': 'Personal loan',
  other: 'Other',
}
const TYPES_BY_SIDE: Record<HoldingSide, HoldingType[]> = {
  asset: ['checking', 'savings', 'cash', 'brokerage', 'retirement', 'crypto', 'property', 'vehicle', 'other'],
  liability: ['mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'credit-card', 'other'],
}
const TYPE_ORDER = [...TYPES_BY_SIDE.asset, ...TYPES_BY_SIDE.liability]

type Row = {
  key: string
  ref: HoldingRef
  holding: HoldingData | null
  name: string
  side: HoldingSide
  holdingType: HoldingType
  institution: string
  closed: boolean
  values: Map<number, number>
}

type Draft = { name: string; holdingType: HoldingType; institution: string; value: string; closed: boolean }
type Dialog = { mode: 'add'; side: HoldingSide } | { mode: 'edit'; row: Row } | { mode: 'balance' }
type BalanceDraft = { rowKey: string; year: number; value: string; name: string; holdingType: HoldingType; institution: string }
const NEW_ASSET = 'new:asset'
const NEW_LIABILITY = 'new:liability'
/** How long the "wasn't saved" note stays, like the app's other messages. */
const UNSAVED_NOTE_MS = 6000

const parseMoney = (text: string) => {
  const cleaned = stripMoney(text)
  if (!cleaned) return null
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 ? value : Number.NaN
}

// ---------- Chart ----------

type WorthYear = { year: number; assets: number; liabilities: number; net: number }

/** Hover card for the year-by-year charts, positioned in viewBox units (640 × 270). */
export function ChartTooltip({ x, y, title, rows }: { x: number; y: number; title: string; rows: Array<{ label: string; value: string; tone?: string }> }) {
  return (
    <div className={`chart-tooltip ${x > 420 ? 'left' : ''}`} style={{ left: `${(x / 640) * 100}%`, top: `${(y / 270) * 100}%` }}>
      <strong>{title}</strong>
      {rows.map(row => <div key={row.label}><span>{row.tone && <i style={{ background: row.tone }}/>}{row.label}</span><b>{row.value}</b></div>)}
    </div>
  )
}

function NetWorthChart({ years }: { years: WorthYear[] }) {
  const money = useMoney()
  const [hovered, setHovered] = useState<number | null>(null)
  // One scale for everything, so bar heights compare honestly: assets above the zero line, liabilities below.
  const top = 30
  const bottom = 225
  const above = Math.max(1, ...years.map(item => item.assets), ...years.map(item => item.net))
  const below = Math.max(0, ...years.map(item => item.liabilities), ...years.map(item => -item.net))
  const scale = (bottom - top) / (above + below)
  const zero = top + above * scale
  const step = years.length > 1 ? 500 / (years.length - 1) : 0
  const center = (index: number) => (years.length > 1 ? 87 + index * step : 337)
  const slot = years.length > 1 ? step : 500
  const netY = (net: number) => zero - net * scale
  const line = years.map((item, index) => `${center(index)},${netY(item.net)}`).join(' ')
  const active = hovered !== null ? years[hovered] : null
  return (
    <div className="chart-hover-wrap" onMouseLeave={() => setHovered(null)}>
      <svg viewBox="0 0 640 270" role="img" aria-label="Assets, liabilities, and net worth by year">
        {[top, (top + zero) / 2].map(lineY => <line key={lineY} x1="30" y1={lineY} x2="620" y2={lineY} className="grid-line"/>)}
        {years.map((item, index) => {
          const x = center(index) - 17
          const assetHeight = item.assets * scale
          const liabilityHeight = item.liabilities * scale
          return <g key={item.year} className={`worth-year ${hovered === index ? 'active' : ''}`} onMouseEnter={() => setHovered(index)}>
            <rect x={center(index) - slot / 2} y={0} width={slot} height={270} className="chart-hit"/>
            <rect x={x} y={zero - assetHeight} width="34" height={assetHeight} rx={Math.min(5, assetHeight / 2)} className="asset-bar"/>
            <rect x={x} y={zero} width="34" height={liabilityHeight} rx={Math.min(5, liabilityHeight / 2)} className="liability-bar"/>
            <text x={x + 17} y="258" textAnchor="middle" className="chart-year">{item.year}</text>
          </g>
        })}
        <line x1="30" y1={zero} x2="620" y2={zero} className="zero-line"/>
        {years.length > 1 && <polyline points={line} className="net-worth-line"/>}
        {years.map((item, index) => <circle key={item.year} cx={center(index)} cy={netY(item.net)} r={hovered === index ? 5.5 : 4} className="worth-dot"/>)}
      </svg>
      {active && hovered !== null && <ChartTooltip
        x={center(hovered) + 26}
        y={Math.max(10, zero - active.assets * scale)}
        title={years[hovered].year === new Date().getFullYear() ? `${active.year} · today` : `Dec 31, ${active.year}`}
        rows={[
          { label: 'Assets', value: money.whole.format(active.assets), tone: '#4e7980' },
          { label: 'Liabilities', value: active.liabilities ? `−${money.whole.format(active.liabilities)}` : money.whole.format(0), tone: '#d99163' },
          { label: 'Net worth', value: money.signed(active.net) },
        ]}
      />}
    </div>
  )
}

// ---------- Net worth tab ----------

export default function NetWorth({
  holdings,
  accounts,
  firstYear,
  pending,
  act,
  balanceRequest = 0,
  onBalanceRequestHandled,
  sideChart = null,
  taxReturns = [],
  transactions = [],
}: {
  holdings: HoldingData[]
  accounts: AccountData[]
  /** The earliest year with any data (e.g. the first imported transaction). */
  firstYear: number
  pending: boolean
  act: (action: () => Promise<ActionResult>, onSuccess?: () => void) => void
  /** Bumped by the parent to open the "Add balance" dialog. */
  balanceRequest?: number
  /** Called once the dialog has opened, so the request isn't replayed when the tab is shown again. */
  onBalanceRequestHandled?: () => void
  /** Shown beside the net worth chart (the income & tax chart). */
  sideChart?: ReactNode
  /** With your transactions, what the savings rate and projection are worked out from. */
  taxReturns?: TaxReturnData[]
  transactions?: TransactionData[]
}) {
  const money = useMoney()
  const currentYear = new Date().getFullYear()
  const [overrides, setOverrides] = useState<Record<string, number | null>>({})
  const [editing, setEditing] = useState<{ rowKey: string; year: number; text: string } | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [draft, setDraft] = useState<Draft>({ name: '', holdingType: 'checking', institution: '', value: '', closed: false })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showClosed, setShowClosed] = useState(false)
  // Past years are read-only until unlocked, so a stray click can't rewrite history. Leaving the tab locks them again.
  const [pastUnlocked, setPastUnlocked] = useState(false)
  const isLocked = (year: number) => year < currentYear && !pastUnlocked
  // Set when Enter saves, so the blur that follows doesn't cancel the edit.
  const saving = useRef(false)
  // A past year's change dropped by clicking or tabbing away, offered back for a few seconds.
  const [unsaved, setUnsaved] = useState<{ rowKey: string; year: number; value: number | null } | null>(null)
  const [unsavedHeld, setUnsavedHeld] = useState(false)
  useEffect(() => {
    if (!unsaved || unsavedHeld) return
    const timer = setTimeout(() => setUnsaved(null), UNSAVED_NOTE_MS)
    return () => clearTimeout(timer)
  }, [unsaved, unsavedHeld])
  const pointerDown = useRef(false)
  useEffect(() => {
    const down = () => { pointerDown.current = true }
    const up = () => { pointerDown.current = false }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [])
  const [balance, setBalance] = useState<BalanceDraft>({ rowKey: '', year: currentYear, value: '', name: '', holdingType: 'brokerage', institution: '' })

  // Every holding, plus imported bank and card accounts that don't have one yet.
  const rows = useMemo(() => {
    const tracked = new Set(holdings.map(holding => holding.accountId).filter(id => id !== null))
    const list: Row[] = holdings.map(holding => ({
      key: `holding:${holding.id}`,
      ref: { holdingId: holding.id },
      holding,
      name: holding.name,
      side: holding.side,
      holdingType: holding.holdingType,
      institution: holding.institution,
      closed: holding.closed,
      values: new Map(holding.balances.map(balance => [balance.year, balance.value])),
    }))
    for (const account of accounts) {
      // Cards are paid off in full, so they don't count toward net worth unless added by hand.
      if (tracked.has(account.id) || account.accountType === 'credit-card') continue
      list.push({
        key: `account:${account.id}`,
        ref: { accountId: account.id },
        holding: null,
        name: account.nickname,
        side: 'asset',
        holdingType: account.accountType,
        institution: account.institution,
        closed: account.closed,
        values: new Map(),
      })
    }
    return list.sort((a, b) => TYPE_ORDER.indexOf(a.holdingType) - TYPE_ORDER.indexOf(b.holdingType) || a.name.localeCompare(b.name))
  }, [holdings, accounts])

  const years = useMemo(() => {
    const recorded = holdings.flatMap(holding => holding.balances.map(balance => balance.year))
    const start = Math.min(firstYear, currentYear, ...recorded)
    return Array.from({ length: currentYear - start + 1 }, (_, index) => start + index)
  }, [holdings, firstYear, currentYear])

  // Saved values merged with edits still on their way to the server.
  const effective = useMemo(() => {
    const merged = new Map<string, Map<number, number>>()
    for (const row of rows) {
      const values = new Map(row.values)
      for (const [key, value] of Object.entries(overrides)) {
        const [rowKey, year] = [key.slice(0, key.lastIndexOf('|')), Number(key.slice(key.lastIndexOf('|') + 1))]
        if (rowKey !== row.key) continue
        if (value === null) values.delete(year)
        else values.set(year, value)
      }
      merged.set(row.key, values)
    }
    return merged
  }, [rows, overrides])

  /** The value recorded for a year or, failing that, the latest earlier one carried forward (not past a closed holding's last value). */
  const valueFor = (row: Row, year: number): { value: number | null; carriedFrom: number | null } => {
    const values = effective.get(row.key) ?? new Map<number, number>()
    if (values.has(year)) return { value: values.get(year)!, carriedFrom: null }
    const recorded = [...values.keys()]
    const earlier = recorded.filter(recordedYear => recordedYear < year)
    if (!earlier.length) return { value: null, carriedFrom: null }
    if (row.closed && year > Math.max(...recorded)) return { value: null, carriedFrom: null }
    const from = Math.max(...earlier)
    return { value: values.get(from)!, carriedFrom: from }
  }

  const totals = years.map(year => {
    let assets = 0
    let liabilities = 0
    let known = false
    for (const row of rows) {
      const { value } = valueFor(row, year)
      if (value === null) continue
      known = true
      if (row.side === 'asset') assets += value
      else liabilities += value
    }
    return { year, assets, liabilities, net: assets - liabilities, known }
  })
  // Years before your first balance aren't a net worth of zero: the projection leaves them out.
  const knownKey = totals.filter(total => total.known).map(total => `${total.year}:${total.net}`).join(',')
  const knownWorth = useMemo(() => knownKey.split(',').filter(Boolean).map(item => ({ year: Number(item.split(':')[0]), net: Number(item.split(':')[1]) })), [knownKey])
  const hasAnyValue = [...effective.values()].some(values => values.size > 0)
  // Oldest → newest, opened scrolled to the newest year; older years are a scroll to the left.
  const tableYears = years
  const tableTotals = totals
  const tableWrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tableWrap.current) tableWrap.current.scrollLeft = tableWrap.current.scrollWidth
  }, [years.length])
  const latest = totals[totals.length - 1]
  const previous = totals.length > 1 ? totals[totals.length - 2] : null

  function openBalance(rowKey = rows.find(row => !row.closed)?.key ?? '', year = currentYear) {
    const saved = effective.get(rowKey)?.get(year)
    setBalance({ rowKey: rowKey || NEW_ASSET, year, value: saved === undefined ? '' : String(saved), name: '', holdingType: 'brokerage', institution: '' })
    setDialog({ mode: 'balance' })
  }

  // Opened from the "Add data" menu.
  useEffect(() => {
    if (balanceRequest > 0) {
      openBalance()
      onBalanceRequestHandled?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balanceRequest])

  function chooseBalance(next: Partial<BalanceDraft>) {
    setBalance(current => {
      const merged = { ...current, ...next }
      if (merged.rowKey === current.rowKey && merged.year === current.year) return merged
      if (merged.rowKey !== current.rowKey && merged.rowKey.startsWith('new:')) merged.holdingType = merged.rowKey === NEW_ASSET ? 'brokerage' : 'mortgage'
      const saved = effective.get(merged.rowKey)?.get(merged.year)
      return { ...merged, value: saved === undefined ? '' : String(saved) }
    })
  }

  const balanceIsNew = balance.rowKey.startsWith('new:')
  const balanceSide: HoldingSide = balanceIsNew ? (balance.rowKey === NEW_ASSET ? 'asset' : 'liability') : rows.find(row => row.key === balance.rowKey)?.side ?? 'asset'

  // Saving to a locked year would replace a value already recorded there; filling an empty year is fine.
  const balanceBlocked = isLocked(balance.year) && !balanceIsNew && effective.get(balance.rowKey)?.has(balance.year) === true

  function submitBalance() {
    const value = parseMoney(balance.value)
    if (value === null || Number.isNaN(value) || balanceBlocked) return
    if (balanceIsNew) {
      if (!balance.name.trim()) return
      const input = { name: balance.name, side: balanceSide, holdingType: balance.holdingType, institution: balance.institution, closed: false }
      act(() => createHolding(input, value, balance.year), () => setDialog(null))
      return
    }
    const row = rows.find(item => item.key === balance.rowKey)
    if (!row) return
    setOverrides(current => ({ ...current, [`${row.key}|${balance.year}`]: value }))
    act(() => saveHoldingValue(row.ref, balance.year, value), () => setDialog(null))
  }

  function commit() {
    if (!editing) return
    const { rowKey, year, text } = editing
    setEditing(null)
    const row = rows.find(item => item.key === rowKey)
    if (!row || isLocked(year)) return
    const value = parseMoney(text)
    if (Number.isNaN(value)) return
    saveCell(row, year, value)
  }

  function saveCell(row: Row, year: number, value: number | null) {
    const before = effective.get(row.key)?.get(year) ?? null
    if (value === before) return
    setOverrides(current => ({ ...current, [`${row.key}|${year}`]: value }))
    act(() => saveHoldingValue(row.ref, year, value))
  }

  /** Drops the edit of a past year, and says so if it would have changed anything. */
  function dropEdit() {
    if (!editing) return
    const { rowKey, year, text } = editing
    setEditing(null)
    const value = parseMoney(text)
    if (Number.isNaN(value) || value === (effective.get(rowKey)?.get(year) ?? null)) return
    const show = () => {
      setUnsavedHeld(false)
      setUnsaved({ rowKey, year, value })
    }
    // Wait for the click that ended the edit, so the note can't appear under the pointer and swallow it.
    if (pointerDown.current) window.addEventListener('pointerup', () => setTimeout(show), { once: true })
    else show()
  }

  function openAdd(side: HoldingSide) {
    setDraft({ name: '', holdingType: TYPES_BY_SIDE[side][0], institution: '', value: '', closed: false })
    setConfirmDelete(false)
    setDialog({ mode: 'add', side })
  }

  function openEdit(row: Row) {
    setDraft({ name: row.name, holdingType: row.holdingType, institution: row.institution, value: '', closed: row.closed })
    setConfirmDelete(false)
    setDialog({ mode: 'edit', row })
  }

  function submitDialog() {
    if (!dialog || dialog.mode === 'balance') return
    const side = dialog.mode === 'add' ? dialog.side : dialog.row.side
    const input = { name: draft.name, side, holdingType: draft.holdingType, institution: draft.institution, closed: draft.closed }
    if (dialog.mode === 'add') {
      const value = parseMoney(draft.value)
      if (Number.isNaN(value)) return
      act(() => createHolding(input, value), () => setDialog(null))
    } else if (dialog.row.holding) {
      act(() => updateHolding(dialog.row.holding!.id, input), () => setDialog(null))
    } else if ('accountId' in dialog.row.ref) {
      const accountId = dialog.row.ref.accountId
      act(() => setAccountClosed(accountId, draft.closed), () => setDialog(null))
    }
  }

  const renderRow = (row: Row) => (
        <tr key={row.key} className={row.closed ? 'nw-closed' : ''}>
          <th scope="row" className="nw-name">
            <div className="nw-name-inner">
              <div>
                <strong title={row.name}>{row.name}</strong>
                <span>{HOLDING_TYPE_LABELS[row.holdingType]}{row.institution && row.institution !== row.name ? ` · ${row.institution}` : ''}{row.closed ? ' · Closed' : ''}</span>
              </div>
              {<button type="button" className="nw-row-menu" aria-label={`Edit ${row.name}`} onClick={() => openEdit(row)}>•••</button>}
            </div>
          </th>
          {tableYears.map(year => {
            const isEditing = editing?.rowKey === row.key && editing.year === year
            const { value, carriedFrom } = valueFor(row, year)
            const dropped = unsaved?.rowKey === row.key && unsaved.year === year && !isEditing && !isLocked(year) ? unsaved : null
            return <td key={year} className={`nw-cell ${dropped ? 'unsaved' : ''}`}>
              {dropped && <div
                className="nw-tip above"
                role="status"
                onMouseEnter={() => setUnsavedHeld(true)}
                onMouseLeave={() => setUnsavedHeld(false)}
                onFocus={() => setUnsavedHeld(true)}
                onBlur={() => setUnsavedHeld(false)}
              >
                <span>{dropped.value === null ? 'Clearing this' : money.whole.format(dropped.value)} wasn’t saved</span>
                <button type="button" className="save" onClick={() => { setUnsaved(null); saveCell(row, year, dropped.value) }}>Save it</button>
                <button type="button" onClick={() => setUnsaved(null)}>Dismiss</button>
              </div>}
              {isEditing && year !== currentYear && <div className="nw-tip"><span><kbd>Enter</kbd> to save</span><span><kbd>Esc</kbd> to cancel</span></div>}
              {isEditing
                ? <input
                  autoFocus
                  className="nw-input"
                  inputMode="decimal"
                  value={editing.text}
                  aria-label={`${row.name} value for ${year}`}
                  onChange={event => setEditing({ ...editing, text: event.target.value })}
                  onBlur={() => {
                    // Past years save only on Enter; clicking or tabbing away drops the change, and a note offers it back.
                    if (saving.current || year === currentYear) commit()
                    else dropEdit()
                    saving.current = false
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      saving.current = true
                      event.currentTarget.blur()
                    }
                    if (event.key === 'Escape') setEditing(null)
                  }}
                />
                : isLocked(year)
                ? <span
                  className={`nw-value locked ${carriedFrom !== null ? 'carried' : ''} ${value === null ? 'empty' : ''}`}
                  title={`Dec 31, ${year} is locked. Unlock past years to edit it.`}
                >
                  {value === null ? '—' : row.side === 'liability' && value > 0 ? `−${money.whole.format(value)}` : money.whole.format(value)}
                </span>
                : <button
                  type="button"
                  className={`nw-value ${carriedFrom !== null ? 'carried' : ''} ${value === null ? 'empty' : ''}`}
                  title={carriedFrom !== null ? `Carried from ${carriedFrom}. Click to enter the ${year === currentYear ? 'current' : 'year-end'} value.` : year === currentYear ? 'Click to edit the current value' : `Click to edit the Dec 31, ${year} value, then press Enter to save`}
                  disabled={pending && isEditing}
                  onClick={() => {
                    if (dropped) setUnsaved(null)
                    setEditing({ rowKey: row.key, year, text: carriedFrom === null && value !== null ? String(value) : '' })
                  }}
                >
                  {value === null ? '—' : row.side === 'liability' && value > 0 ? `−${money.whole.format(value)}` : money.whole.format(value)}
                </button>}
            </td>
          })}
        </tr>
  )

  const closedRows = rows.filter(row => row.closed)
  // Any year back 15 years before the table starts; saving one adds its column.
  const balanceYears = Array.from({ length: currentYear - (years[0] - 15) + 1 }, (_, index) => currentYear - index)
  const rowLabel = (row: Row) => (row.institution && row.institution !== row.name ? `${row.name} · ${row.institution}` : row.name)

  const renderSection = (side: HoldingSide) => {
    const sectionRows = rows.filter(row => row.side === side && !row.closed)
    return <>
      <tr className="nw-section">
        <th scope="rowgroup" colSpan={years.length + 1}>
          <div className="nw-sticky">
            <span>{side === 'asset' ? 'Assets' : 'Liabilities'}</span>
            <button type="button" className="text-button" onClick={() => openAdd(side)}>+ Add {side === 'asset' ? 'asset' : 'liability'}</button>
          </div>
        </th>
      </tr>
      {sectionRows.length === 0 && <tr><td colSpan={years.length + 1} className="wallet-muted nw-empty">Nothing here yet.</td></tr>}
      {sectionRows.map(row => renderRow(row))}
      <tr className="nw-subtotal">
        <th scope="row">Total {side === 'asset' ? 'assets' : 'liabilities'}</th>
        {tableTotals.map(total => <td key={total.year}>{side === 'asset' ? money.whole.format(total.assets) : total.liabilities > 0 ? `−${money.whole.format(total.liabilities)}` : money.whole.format(0)}</td>)}
      </tr>
    </>
  }

  return <>
    {hasAnyValue && <section className="worth-hero">
      <div>
        <p>Net worth</p><h2>{money.signed(latest.net)}</h2>
        {previous && <span className="worth-change">{latest.net >= previous.net ? '↑' : '↓'} {money.whole.format(Math.abs(latest.net - previous.net))}{previous.net > 0 ? ` · ${Math.abs(((latest.net - previous.net) / previous.net) * 100).toFixed(1)}%` : ''} since Dec 31, {previous.year}</span>}
      </div>
      <div className="worth-equation"><div><span>Total assets</span><strong>{money.whole.format(latest.assets)}</strong></div><i>−</i><div><span>Total liabilities</span><strong>{money.whole.format(latest.liabilities)}</strong></div></div>
    </section>}

    {((hasAnyValue && totals.length > 1) || sideChart) && <div className={`nw-charts ${hasAnyValue && totals.length > 1 && sideChart ? 'two' : ''}`}>
    {hasAnyValue && totals.length > 1 && <article className="panel worth-chart">
      <div className="panel-heading">
        <div><p className="section-label">YEAR BY YEAR</p><h3>Assets, liabilities & net worth</h3></div>
        <div className="worth-legend"><span className="assets"></span>Assets<span className="liabilities"></span>Liabilities<span className="net"></span>Net worth<small>Hover a year for figures</small></div>
      </div>
      <NetWorthChart years={totals}/>
    </article>}
    {sideChart}
    </div>}

    {hasAnyValue && <SavingsProjection netWorth={knownWorth} taxReturns={taxReturns} transactions={transactions}/>}

    <section className="panel nw-panel">
      <div className="panel-heading">
        <div><p className="section-label">BALANCES</p><h3>What you own and owe</h3></div>
        <div className="nw-heading-actions">
          <button
            type="button"
            className={`text-button nw-lock ${pastUnlocked ? 'unlocked' : ''}`}
            aria-pressed={pastUnlocked}
            title={pastUnlocked ? 'Lock past years again' : 'Allow editing values from past years'}
            onClick={() => {
              setPastUnlocked(open => !open)
              setUnsaved(null)
              if (editing && editing.year < currentYear) setEditing(null)
            }}
          >
            <Icon name={pastUnlocked ? 'unlock' : 'lock'} size={14}/>{pastUnlocked ? 'Lock past years' : 'Unlock past years'}
          </button>
          <button type="button" className="text-button" onClick={() => openBalance(undefined, years[0] - 1)}>+ Earlier year</button>
          <button type="button" className="btn primary" onClick={() => openBalance()}>+ Add balance</button>
        </div>
      </div>
      <p className="wallet-muted nw-hint">Balances as of Dec 31 for past years and as of today for the current year. Values in grey are carried forward from the prior year. Select a value to edit it. {pastUnlocked ? 'Past years are unlocked: press Enter to save a change, or click away to cancel it.' : `Past years are locked; only ${currentYear} can be edited.`}</p>
      <div className="nw-table-wrap" ref={tableWrap}>
        <table className="nw-table">
          <thead>
            <tr><th scope="col">Account</th>{tableYears.map(year => <th scope="col" key={year}>{year === currentYear ? `${year} · today` : `Dec ${year}`}</th>)}</tr>
          </thead>
          <tbody>
            {renderSection('asset')}
            {renderSection('liability')}
            {closedRows.length > 0 && <tr className="nw-closed-toggle">
              <th scope="rowgroup" colSpan={years.length + 1}>
                <div className="nw-sticky">
                  <button type="button" className={showClosed ? 'open' : ''} aria-expanded={showClosed} onClick={() => setShowClosed(open => !open)}>
                    <Icon name="chevron" size={14}/>Closed <span>{closedRows.length}</span>
                  </button>
                  {!showClosed && <small>Sold, paid off or closed. Past values still count in the years they had them.</small>}
                </div>
              </th>
            </tr>}
            {showClosed && closedRows.map(row => renderRow(row))}
            <tr className="nw-total">
              <th scope="row">Net worth</th>
              {tableTotals.map(total => <td key={total.year} className={total.net < 0 ? 'wallet-negative' : ''}>{money.signed(total.net)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    {dialog?.mode === 'balance' && <div className="modal-backdrop" onMouseDown={() => !pending && setDialog(null)}>
      <section className="import-modal" onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setDialog(null)} aria-label="Close"><Icon name="x"/></button>
        <p className="section-label">NET WORTH</p>
        <h2>Add a balance</h2>
        <p>Past years take the Dec 31 balance; {currentYear} takes today&apos;s. Entering a year that already has a value replaces it.</p>
        <div className="liability-form">
          <label className="wide"><span>Account</span>
            <Dropdown
              ariaLabel="Account"
              options={[
                ...rows.filter(row => row.side === 'asset' && !row.closed).map(row => ({ value: row.key, label: rowLabel(row), group: 'Assets' })),
                ...rows.filter(row => row.side === 'liability' && !row.closed).map(row => ({ value: row.key, label: rowLabel(row), group: 'Liabilities' })),
                ...closedRows.map(row => ({ value: row.key, label: rowLabel(row), group: 'Closed' })),
                { value: NEW_ASSET, label: '+ New asset (investment, retirement, property…)', group: 'Add new' },
                { value: NEW_LIABILITY, label: '+ New liability (mortgage, loan…)', group: 'Add new' },
              ]}
              value={balance.rowKey}
              onChange={rowKey => chooseBalance({ rowKey })}
            />
          </label>
          {balanceIsNew && <>
            <label className="wide"><span>Name</span><input autoFocus value={balance.name} onChange={event => setBalance(current => ({ ...current, name: event.target.value }))} placeholder={balanceSide === 'asset' ? 'e.g. Fidelity 401(k)' : 'e.g. Mazda loan'}/></label>
            <label><span>Type</span>
              <Dropdown
                ariaLabel="Type"
                options={TYPES_BY_SIDE[balanceSide].map(type => ({ value: type, label: HOLDING_TYPE_LABELS[type] }))}
                value={balance.holdingType}
                onChange={value => setBalance(current => ({ ...current, holdingType: value as HoldingType }))}
              />
            </label>
            <label><span>Institution</span><input value={balance.institution} onChange={event => setBalance(current => ({ ...current, institution: event.target.value }))} placeholder="Optional"/></label>
          </>}
          <label><span>Year</span>
            <Dropdown
              ariaLabel="Year"
              options={balanceYears.map(year => ({ value: String(year), label: year === currentYear ? `${year} · today` : `Dec 31, ${year}` }))}
              value={String(balance.year)}
              onChange={year => chooseBalance({ year: Number(year) })}
            />
          </label>
          <label><span>{balanceSide === 'liability' ? 'Amount owed' : 'Balance'}</span><div className="money-input"><b>{money.symbol}</b><input autoFocus={!balanceIsNew} inputMode="decimal" value={balance.value} onChange={event => setBalance(current => ({ ...current, value: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter') submitBalance() }} placeholder="0"/></div></label>
        </div>
        {balanceBlocked && <div className="wallet-category-confirm nw-locked-note">
          <span>Dec 31, {balance.year} already has a value and past years are locked.</span>
          <button type="button" className="text-button" onClick={() => setPastUnlocked(true)}>Unlock past years</button>
        </div>}
        <div className="modal-actions">
          <button className="btn secondary" onClick={() => setDialog(null)}>Cancel</button>
          <button className="btn primary" disabled={pending || balanceBlocked || !balance.rowKey || (balanceIsNew && !balance.name.trim()) || parseMoney(balance.value) === null || Number.isNaN(parseMoney(balance.value))} onClick={submitBalance}>{pending ? 'Saving…' : 'Save balance'}</button>
        </div>
      </section>
    </div>}

    {dialog && dialog.mode !== 'balance' && <div className="modal-backdrop" onMouseDown={() => !pending && setDialog(null)}>
      <section className="import-modal" onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={() => setDialog(null)} aria-label="Close"><Icon name="x"/></button>
        <p className="section-label">{dialog.mode === 'add' ? 'NET WORTH' : 'EDIT'}</p>
        <h2>{dialog.mode === 'add' ? `Add ${dialog.side === 'asset' ? 'an asset' : 'a liability'}` : dialog.row.name}</h2>
        <p>{dialog.mode === 'add'
          ? dialog.side === 'asset' ? 'An investment or retirement account, property, a vehicle, or cash.' : 'A mortgage, loan or other debt.'
          : dialog.row.holding ? 'Changes apply to every year. Values are edited in the table.' : 'An imported account. Rename it on the Accounts page; closing it here closes it everywhere.'}</p>
        <div className="liability-form">
          {(dialog.mode === 'add' || dialog.row.holding) && <><label className="wide"><span>Name</span><input value={draft.name} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} placeholder={(dialog.mode === 'add' ? dialog.side : dialog.row.side) === 'asset' ? 'e.g. Robinhood brokerage' : 'e.g. Mazda loan'}/></label>
          <label><span>Type</span>
            <Dropdown
              ariaLabel="Type"
              options={TYPES_BY_SIDE[dialog.mode === 'add' ? dialog.side : dialog.row.side].map(type => ({ value: type, label: HOLDING_TYPE_LABELS[type] }))}
              value={draft.holdingType}
              onChange={value => setDraft(current => ({ ...current, holdingType: value as HoldingType }))}
            />
          </label>
          <label><span>Institution</span><input value={draft.institution} onChange={event => setDraft(current => ({ ...current, institution: event.target.value }))} placeholder="Optional"/></label></>}
          {dialog.mode === 'add' && <label className="wide"><span>Value today</span><div className="money-input"><b>{money.symbol}</b><input inputMode="decimal" value={draft.value} onChange={event => setDraft(current => ({ ...current, value: event.target.value }))} placeholder="Optional"/></div></label>}
          {dialog.mode === 'edit' && <label className="wide nw-checkbox"><input type="checkbox" checked={draft.closed} onChange={event => setDraft(current => ({ ...current, closed: event.target.checked }))}/><span>Closed, sold or paid off (keeps its history, stops carrying its value forward)</span></label>}
        </div>
        {dialog.mode === 'edit' && confirmDelete && <div className="wallet-category-confirm">
          <span>Delete <strong>{dialog.row.name}</strong> and all its values? If you sold or paid it off, marking it closed keeps its history instead.</span>
          <button type="button" className="text-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
          <button type="button" className="text-button wallet-danger-text" disabled={pending} onClick={() => act(() => deleteHolding(dialog.row.holding!.id), () => setDialog(null))}>Delete</button>
        </div>}
        <div className="modal-actions">
          {dialog.mode === 'edit' && dialog.row.holding && !confirmDelete && <button className="btn secondary wallet-danger-text nw-delete" onClick={() => setConfirmDelete(true)}>Delete</button>}
          <button className="btn secondary" onClick={() => setDialog(null)}>Cancel</button>
          <button className="btn primary" disabled={pending || !draft.name.trim() || Number.isNaN(parseMoney(draft.value))} onClick={submitDialog}>{pending ? 'Saving…' : dialog.mode === 'add' ? 'Add' : 'Save'}</button>
        </div>
      </section>
    </div>}
  </>
}
