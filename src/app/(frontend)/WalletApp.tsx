'use client'

import ProfileMenu from './ProfileMenu'
import { EditAccountDialog, ProfileDialog } from './SettingsDialogs'
import { walletDesktop } from '@/lib/desktop-bridge'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { AccountData, StatementData, TransactionData, WalletData } from '@/lib/wallet-data'
import {
  createCategory,
  deleteCategory,
  renameCategory,
  categorizeTransactions,
  moveStatement,
  undoStatement,
  setAccountClosed,
  type ActionResult,
} from './actions'
import Dropdown, { type DropdownOption } from './Dropdown'
import ImportDialog from './ImportDialog'
import PullToRefresh from './PullToRefresh'
import NetWorth from './NetWorth'
import TaxReturns, { TaxChart } from './TaxReturns'
import SimilarTransactionsDialog from './SimilarTransactionsDialog'
import ReimburseDialog from './ReimburseDialog'
import { findSimilar, merchantKey, merchantLabel, type SimilarMatch } from '@/lib/similar'
import { NON_SPENDING_CATEGORIES, applyChoice, canReimburse, choiceOf, isSpendingKind, reimbursedPart, spendValue } from '@/lib/categorize'
import { Icon, KIND_LABELS, formatDay, usdExact } from './ui'


// ---------- Formatting and calculation helpers ----------

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fullMonthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdCompact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })

const UNCATEGORIZED = { id: -1, name: 'Uncategorized', color: '#a9b2b5' }
const ACCOUNT_COLORS = ['#31515d', '#c77c4d', '#6f6684', '#4e7980', '#c5a14d', '#8c76a3']
const ACCOUNT_TYPE_LABELS: Record<AccountData['accountType'], string> = {
  checking: 'Checking account',
  savings: 'Savings account',
  'credit-card': 'Credit card',
  cash: 'Cash',
  brokerage: 'Brokerage',
}

const yearOf = (day: string) => Number(day.slice(0, 4))
const monthOf = (day: string) => Number(day.slice(5, 7)) - 1
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
const emptyMonths = () => new Array<number>(12).fill(0)
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
/** Percent changes against a near-zero base, or above this cap, are noise and aren't shown. */
const MIN_PERCENT_BASE = 1
const MAX_PERCENT_CHANGE = 1000
function percentChange(current: number, previous: number) {
  if (previous < MIN_PERCENT_BASE) return null
  const change = ((current - previous) / previous) * 100
  return Math.abs(change) > MAX_PERCENT_CHANGE ? null : change
}

// ---------- Charts ----------

function LineChart({ current, previous }: { current: number[]; previous: number[] | null }) {
  const all = [...current, ...(previous ?? [])]
  const max = Math.max(1, ...all)
  const min = Math.min(0, ...all)
  const x = (index: number) => 28 + index * 53
  // Months where credits exceed spending are negative and drop below the zero line.
  const y = (value: number) => 188 - ((value - min) / (max - min)) * 140
  const zeroY = y(0)
  const points = (values: number[]) => values.map((value, index) => `${x(index)},${y(value)}`).join(' ')
  const area = `M ${x(0)} ${zeroY} ${current.map((value, index) => `L ${x(index)} ${y(value)}`).join(' ')} L ${x(11)} ${zeroY} Z`
  return (
    <div className="line-chart">
      <svg viewBox="0 0 640 220" role="img" aria-label="Monthly spending trend">
        {[38, 88, 138, 188].map(lineY => <line key={lineY} x1="28" y1={lineY} x2="620" y2={lineY} className="grid-line"/>)}
        <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#496d73" stopOpacity=".22"/><stop offset="100%" stopColor="#496d73" stopOpacity="0"/></linearGradient></defs>
        {min < 0 && <line x1="28" y1={zeroY} x2="620" y2={zeroY} className="zero-line"/>}
        <path d={area} fill="url(#area)"/>
        {previous && <polyline points={points(previous)} className="previous-line"/>}
        <polyline points={points(current)} className="current-line"/>
        {current.map((value, index) => <circle key={index} cx={x(index)} cy={y(value)} r="3.5" className="chart-dot"><title>{`${monthNames[index]}: ${usd.format(value)}`}</title></circle>)}
        {current.map((value, index) => value !== 0 && <text key={`label-${index}`} x={x(index)} y={value < 0 ? y(value) + 17 : y(value) - 10} textAnchor="middle" className="wallet-point-label">{usdCompact.format(value)}</text>)}
      </svg>
      <div className="month-axis">{monthNames.map(month => <span key={month}>{month}</span>)}</div>
    </div>
  )
}

// ---------- App ----------


export default function WalletApp({ data, userName, userEmail }: { data: WalletData; userName: string; userEmail: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)
  const [showProfile, setShowProfile] = useState(false)
  const [editingAccount, setEditingAccount] = useState<AccountData | null>(null)
  // In the Mac app: the sign-in that just worked is saved for Touch ID, if you asked for that.
  useEffect(() => {
    void walletDesktop()?.touchId.commit()
  }, [])

  const categoriesById = useMemo(() => new Map(data.categories.map(category => [category.id, category])), [data.categories])
  const accountsById = useMemo(() => new Map(data.accounts.map(account => [account.id, account])), [data.accounts])
  const openAccounts = useMemo(() => data.accounts.filter(account => !account.closed), [data.accounts])
  const closedAccounts = useMemo(() => data.accounts.filter(account => account.closed), [data.accounts])
  const accountLabel = (account: { nickname: string; lastFour: string }) => (account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname)
  const categoryOf = (id: number | null) => (id === null ? UNCATEGORIZED : categoriesById.get(id) ?? UNCATEGORIZED)
  const categoryOptions: DropdownOption[] = [
    { value: '', label: 'Uncategorized', color: UNCATEGORIZED.color },
    ...data.categories.map(category => ({ value: String(category.id), label: category.name, color: category.color })),
    ...NON_SPENDING_CATEGORIES.map(item => ({ value: item.value, label: item.name, color: item.color, group: 'Not spending' })),
  ]
  /** The category a row shows: Transfer / Income for money that isn't spending, otherwise its spending category. */
  const labelOf = (t: Pick<TransactionData, 'kind' | 'categoryId'>) =>
    NON_SPENDING_CATEGORIES.find(item => item.kind === t.kind) ?? categoryOf(t.categoryId)

  // Transactions arrive newest first.
  const latestTransaction = data.transactions[0]
  const years = useMemo(() => {
    const set = new Set(data.transactions.map(t => yearOf(t.date)))
    if (!set.size) set.add(new Date().getFullYear())
    return [...set].sort((a, b) => a - b)
  }, [data.transactions])

  const [balanceRequest, setBalanceRequest] = useState(0)
  const [activeView, setActiveView] = useState<'overview' | 'transactions' | 'accounts' | 'networth'>('overview')
  const [year, setYear] = useState(() => (latestTransaction ? yearOf(latestTransaction.date) : new Date().getFullYear()))
  const [period, setPeriod] = useState<'year' | 'month'>('year')
  const [selectedMonth, setSelectedMonth] = useState(() => (latestTransaction ? monthOf(latestTransaction.date) : new Date().getMonth()))
  // The selected year was picked from the data at first render. If the data has changed since
  // (e.g. the first import) and that year no longer has transactions, jump to the latest one.
  if (!years.includes(year)) {
    setYear(latestTransaction ? yearOf(latestTransaction.date) : years[years.length - 1])
    if (latestTransaction) setSelectedMonth(monthOf(latestTransaction.date))
  }
  // Empty means "all".
  const [categoryFilter, setCategoryFilter] = useState<string[]>([])
  const [accountFilter, setAccountFilter] = useState<string[]>([])
  const [reimbursedOnly, setReimbursedOnly] = useState(false)
  const [reimbursing, setReimbursing] = useState<TransactionData | null>(null)
  const [search, setSearch] = useState('')
  const [transactionPage, setTransactionPage] = useState(1)
  const [overrides, setOverrides] = useState<Record<number, Pick<TransactionData, 'kind' | 'categoryId'>>>({})
  const [similarPrompt, setSimilarPrompt] = useState<{ source: TransactionData; choice: string; matches: SimilarMatch[] } | null>(null)

  // Import flow
  const [importOpen, setImportOpen] = useState(false)
  const [importAction, setImportAction] = useState<{ statement: StatementData; mode: 'move' | 'undo' } | null>(null)
  const [moveTarget, setMoveTarget] = useState('')

  // Categories
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false)
  const [newCategory, setNewCategory] = useState('')
  const [draftNames, setDraftNames] = useState<Record<number, string>>({})
  const [deletingCategory, setDeletingCategory] = useState<number | null>(null)

  // Income, tax and capital-gain records
  const [addDataOpen, setAddDataOpen] = useState(false)
  const [taxReturnRequest, setTaxReturnRequest] = useState(0)

  function act(action: () => Promise<ActionResult>, onSuccess?: () => void) {
    setNotice(null)
    startTransition(async () => {
      const result = await action()
      if (result.ok) {
        if (result.message) setNotice({ type: 'ok', text: result.message })
        onSuccess?.()
        router.refresh()
      } else {
        setNotice({ type: 'error', text: result.error })
      }
    })
  }

  // ---------- Expenditure calculations ----------

  const transactions = useMemo(
    () => data.transactions.map(t => (t.id in overrides ? { ...t, ...overrides[t.id] } : t)),
    [data.transactions, overrides],
  )
  const hasReimbursed = transactions.some(t => reimbursedPart(t) > 0)
  // Removing the last reimbursement turns its filter off, rather than leaving an empty list.
  if (reimbursedOnly && !hasReimbursed) setReimbursedOnly(false)
  const matchesFilters = (t: TransactionData) =>
    (!reimbursedOnly || reimbursedPart(t) > 0) &&
    (accountFilter.length === 0 || accountFilter.includes(String(t.accountId))) &&
    (categoryFilter.length === 0 || categoryFilter.some(filter => (filter === 'none' ? isSpendingKind(t.kind) && t.categoryId === null : choiceOf(t) === filter)))
  const inPeriod = (t: TransactionData) => yearOf(t.date) === year && (period === 'year' || monthOf(t.date) === selectedMonth)

  // With the Reimbursed filter on, the Overview adds up what was paid back instead of what you spent.
  const valueOf = reimbursedOnly ? reimbursedPart : spendValue
  const measure = reimbursedOnly ? 'reimbursed' : 'expenditure'
  const filteredSpending = transactions.filter(t => valueOf(t) !== 0 && matchesFilters(t))
  const monthlyByYear = new Map<number, number[]>()
  for (const t of filteredSpending) {
    const months = monthlyByYear.get(yearOf(t.date)) ?? emptyMonths()
    months[monthOf(t.date)] += valueOf(t)
    monthlyByYear.set(yearOf(t.date), months)
  }
  const monthlyFor = (y: number) => monthlyByYear.get(y) ?? emptyMonths()
  const yearTotal = (y: number) => sum(monthlyFor(y))
  const yearly = years.slice(-6).map(y => ({ label: String(y), value: yearTotal(y) }))
  const monthly = monthlyFor(year)
  const previousMonthly = monthlyByYear.has(year - 1) ? monthlyFor(year - 1) : null

  const periodSpending = filteredSpending.filter(inPeriod)
  const periodTotal = sum(periodSpending.map(valueOf))
  const priorTotal = period === 'year' ? yearTotal(year - 1) : selectedMonth === 0 ? monthlyFor(year - 1)[11] : monthly[selectedMonth - 1]
  const periodChange = percentChange(periodTotal, priorTotal)
  const monthsWithSpending = monthly.filter(value => value !== 0).length
  const averageValue = period === 'year' ? periodTotal / Math.max(1, monthsWithSpending) : periodTotal / daysInMonth(year, selectedMonth)

  const categoryTotalsFor = (rows: TransactionData[]) => {
    const totals = new Map<number, number>()
    for (const t of rows) totals.set(t.categoryId ?? -1, (totals.get(t.categoryId ?? -1) ?? 0) + valueOf(t))
    return totals
  }
  const periodCategoryTotals = [...categoryTotalsFor(periodSpending).entries()]
    .map(([id, value]) => ({ ...categoryOf(id === -1 ? null : id), value }))
    .filter(item => item.value > 0)
    .sort((a, b) => b.value - a.value)
  // Biggest change: the category whose spending moved the most (in dollars) since the previous
  // period, last year in Year view or last month in Month view. Follows all filters.
  const priorMonth = selectedMonth === 0 ? { year: year - 1, month: 11 } : { year, month: selectedMonth - 1 }
  // A year still in progress is compared with the same months of the previous year.
  const lastMonthOfYear = latestTransaction && yearOf(latestTransaction.date) === year ? monthOf(latestTransaction.date) : 11
  const inPriorPeriod = (t: TransactionData) => period === 'year'
    ? yearOf(t.date) === year - 1 && monthOf(t.date) <= lastMonthOfYear
    : yearOf(t.date) === priorMonth.year && monthOf(t.date) === priorMonth.month
  const priorLabel = period === 'year'
    ? lastMonthOfYear < 11 ? `Jan–${monthNames[lastMonthOfYear]} ${year - 1}` : String(year - 1)
    : `${monthNames[priorMonth.month]}${priorMonth.year !== year ? ` ${priorMonth.year}` : ''}`
  const priorSpending = filteredSpending.filter(inPriorPeriod)
  const biggestChange = (() => {
    if (!priorSpending.length) return null
    const now = categoryTotalsFor(periodSpending)
    const before = categoryTotalsFor(priorSpending)
    let best: { name: string; change: number; now: number; before: number } | null = null
    for (const id of new Set([...now.keys(), ...before.keys()])) {
      const current = now.get(id) ?? 0
      const previous = before.get(id) ?? 0
      const change = current - previous
      if (Math.abs(change) >= 1 && (!best || Math.abs(change) > Math.abs(best.change))) {
        best = { name: categoryOf(id === -1 ? null : id).name, change, now: current, before: previous }
      }
    }
    return best
  })()

  // Most frequent merchant among purchases in the period (follows all filters).
  const topMerchant = (() => {
    const merchants = new Map<string, { label: string; visits: number; total: number }>()
    for (const t of periodSpending) {
      if (t.kind !== 'expense' || t.direction !== 'debit') continue
      const text = t.merchant || t.description
      const key = merchantKey(text)
      if (!key) continue
      const entry = merchants.get(key) ?? { label: merchantLabel(text), visits: 0, total: 0 }
      entry.visits += 1
      entry.total += valueOf(t)
      merchants.set(key, entry)
    }
    let best: { label: string; visits: number; total: number } | null = null
    for (const entry of merchants.values()) {
      if (!best || entry.visits > best.visits || (entry.visits === best.visits && entry.total > best.total)) best = entry
    }
    return best
  })()


  // ---------- Transaction table ----------

  const query = search.trim().toLowerCase()
  const tableRows = transactions.filter(t => {
    if (!inPeriod(t) || !matchesFilters(t)) return false
    if (!query) return true
    const account = t.accountId !== null ? accountsById.get(t.accountId)?.nickname ?? '' : ''
    return `${t.description} ${t.merchant} ${t.notes} ${labelOf(t).name} ${account}`.toLowerCase().includes(query)
  })
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil(tableRows.length / pageSize))
  const currentPage = Math.min(transactionPage, pageCount)
  const displayedTransactions = activeView === 'overview' ? tableRows.slice(0, 10) : tableRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const periodLabel = period === 'year' ? String(year) : `${fullMonthNames[selectedMonth]} ${year}`

  function exportTransactions() {
    const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
    const lines = [['Date', 'Description', 'Kind', 'Category', 'Account', 'Direction', 'Amount', 'Reimbursed'].join(',')]
    for (const t of tableRows) {
      const account = t.accountId !== null ? accountsById.get(t.accountId)?.nickname ?? '' : ''
      lines.push([t.date, t.merchant || t.description, KIND_LABELS[t.kind], labelOf(t).name, account, t.direction, t.amount.toFixed(2), reimbursedPart(t) ? reimbursedPart(t).toFixed(2) : ''].map(escape).join(','))
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `wallet-transactions-${periodLabel.replace(/\s+/g, '-').toLowerCase()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const renderAccountCard = (account: (typeof data.accounts)[number], index: number) => <article className={`account-card ${account.closed ? 'closed' : ''}`} key={account.id}>
    <div className="account-card-top"><span className="account-logo" style={{ backgroundColor: ACCOUNT_COLORS[index % ACCOUNT_COLORS.length] }}><Icon name={account.accountType === 'credit-card' ? 'card' : 'wallet'}/></span><button type="button" className="account-edit" onClick={() => setEditingAccount(account)} aria-label={`Edit ${account.nickname}`}>•••</button></div>
    <p>{account.institution}</p>
    <h3>{account.nickname}</h3>
    <span>{ACCOUNT_TYPE_LABELS[account.accountType]}{account.lastFour ? ` •• ${account.lastFour}` : ''}{account.closed ? ' · Closed' : ''}</span>
    <div className="account-stat"><span>Imported transactions</span><strong>{account.transactionCount.toLocaleString('en-US')}</strong></div>
    <div className="account-actions">
      <button type="button" className="text-button" disabled={!account.transactionCount} onClick={() => showAccountTransactions(account.id)}>View transactions</button>
      <button type="button" className="text-button" disabled={pending} onClick={() => act(() => setAccountClosed(account.id, !account.closed))}>{account.closed ? 'Reopen' : 'Close account'}</button>
    </div>
  </article>

  /** From an account card: open Transactions for that account, in the year of its latest transaction. */
  function showAccountTransactions(accountId: number) {
    const latest = data.transactions.filter(t => t.accountId === accountId).reduce<string>((max, t) => (t.date > max ? t.date : max), '')
    if (latest) {
      setYear(yearOf(latest))
      setSelectedMonth(monthOf(latest))
    }
    setAccountFilter([String(accountId)])
    setCategoryFilter([])
    setSearch('')
    setTransactionPage(1)
    setActiveView('transactions')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** From the Overview breakdown: open Transactions filtered to one category, same period and accounts. */
  function showCategoryTransactions(filter: string) {
    setCategoryFilter([filter])
    setSearch('')
    setTransactionPage(1)
    setActiveView('transactions')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function changeCategory(t: TransactionData, choice: string) {
    setOverrides(current => ({ ...current, [t.id]: applyChoice(t, choice) }))
    act(() => categorizeTransactions([t.id], choice))
    // Offer to categorize look-alike transactions the same way.
    if (choice) {
      const matches = findSimilar(t, transactions, choice)
      if (matches.length) setSimilarPrompt({ source: t, choice, matches })
    }
  }

  function applySimilar(ids: number[]) {
    if (!similarPrompt) return
    const { choice } = similarPrompt
    const byId = new Map(transactions.map(t => [t.id, t]))
    setOverrides(current => {
      const next = { ...current }
      for (const id of ids) {
        const t = byId.get(id)
        if (t) next[id] = applyChoice(t, choice)
      }
      return next
    })
    setSimilarPrompt(null)
    act(() => categorizeTransactions(ids, choice))
  }

  // ---------- Net worth and tax ----------



  // ---------- Modals ----------

  const rowsPerStatement = useMemo(() => {
    const counts = new Map<number, number>()
    for (const t of data.transactions) if (t.statementId !== null) counts.set(t.statementId, (counts.get(t.statementId) ?? 0) + 1)
    return counts
  }, [data.transactions])

  function openImportAction(statement: StatementData, mode: 'move' | 'undo') {
    setMoveTarget(String(openAccounts.find(account => account.id !== statement.accountId)?.id ?? ''))
    setImportAction({ statement, mode })
  }

  function confirmImportAction() {
    if (!importAction) return
    const { statement, mode } = importAction
    if (mode === 'move') {
      if (!moveTarget) return
      act(() => moveStatement(statement.id, Number(moveTarget)), () => setImportAction(null))
    } else {
      act(() => undoStatement(statement.id), () => setImportAction(null))
    }
  }

  function openImport() {
    setImportOpen(true)
  }


  function chooseDataFlow(type: 'statement' | 'networth' | 'tax') {
    setAddDataOpen(false)
    if (type === 'statement') openImport()
    else if (type === 'networth') {
      setActiveView('networth')
      setBalanceRequest(count => count + 1)
    }
    else {
      setActiveView('networth')
      setTaxReturnRequest(count => count + 1)
    }
  }

  function saveCategoryName(id: number, original: string) {
    const name = draftNames[id]
    if (name === undefined || name.trim() === original) return
    act(() => renameCategory(id, name), () => setDraftNames(names => {
      const next = { ...names }
      delete next[id]
      return next
    }))
  }

  const hasTransactions = data.transactions.length > 0
  const viewTitles = {
    overview: ['Expenditure history', 'A clear view of where your money goes.'],
    transactions: ['All transactions', 'Review and categorize your complete spending history.'],
    accounts: ['Your accounts', 'The bank and card accounts included in your household view.'],
    networth: ['Net worth', 'Track what you own, what you owe, and how your position changes.'],
  } as const

  return (
    <div className="app-shell">
      <PullToRefresh/>
      <aside className="sidebar">
        <div className="brand"><img className="brand-mark" src="/icon.svg" alt="" width={34} height={34}/><span>Wallet</span></div>
        <nav>
          <button className={`nav-item ${activeView === 'overview' ? 'active' : ''}`} onClick={() => { setActiveView('overview'); setSearch('') }}><Icon name="trend"/>Overview</button>
          <button className={`nav-item ${activeView === 'transactions' ? 'active' : ''}`} onClick={() => { setActiveView('transactions'); setTransactionPage(1) }}><Icon name="receipt"/>Transactions</button>
          <button className={`nav-item ${activeView === 'accounts' ? 'active' : ''}`} onClick={() => setActiveView('accounts')}><Icon name="wallet"/>Accounts</button>
          <button className={`nav-item ${activeView === 'networth' ? 'active' : ''}`} onClick={() => setActiveView('networth')}><Icon name="trend"/>Net worth</button>
        </nav>
        <div className="sidebar-bottom">
          <ProfileMenu name={userName} email={userEmail} onProfile={() => setShowProfile(true)}/>
          <div className="sidebar-who"><strong title={userEmail}>{userName || userEmail || 'Signed in'}</strong>{userName && userEmail && <span>{userEmail}</span>}</div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <p className="eyebrow">HOUSEHOLD FINANCES</p>
            <h1>{viewTitles[activeView][0]}</h1>
            <p className="subtitle">{viewTitles[activeView][1]}</p>
          </div>
          <div className="header-actions">
            {(activeView === 'overview' || activeView === 'transactions') && <button className="btn secondary" onClick={exportTransactions} disabled={!tableRows.length}><Icon name="download"/>Export</button>}
            {/* Accounts and Net worth have their own buttons (Import a statement; Add balance and Add tax return). */}
            {(activeView === 'overview' || activeView === 'transactions') && <button className="btn primary" onClick={() => setAddDataOpen(true)}><span className="plus">+</span>Add data</button>}
          </div>
        </header>

        {notice && <div className={`wallet-notice ${notice.type}`} role="status">
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss"><Icon name="x" size={16}/></button>
        </div>}

        {(activeView === 'overview' || activeView === 'transactions') && hasTransactions && <section className="filterbar">
          <div className="period-toggle" aria-label="Reporting period">
            <button className={period === 'year' ? 'active' : ''} onClick={() => setPeriod('year')}>Year</button>
            <button className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>Month</button>
          </div>
          <Dropdown
            ariaLabel="Year"
            icon={<Icon name="calendar"/>}
            options={[...years].reverse().map(y => ({ value: String(y), label: String(y) }))}
            value={String(year)}
            onChange={value => { setYear(Number(value)); setTransactionPage(1) }}
          />
          {period === 'month' && <Dropdown
            ariaLabel="Month"
            options={fullMonthNames.map((month, index) => ({ value: String(index), label: month }))}
            value={String(selectedMonth)}
            onChange={value => { setSelectedMonth(Number(value)); setTransactionPage(1) }}
          />}
          <Dropdown
            multiple
            ariaLabel="Filter by category"
            allLabel="All categories"
            noun="categories"
            options={categoryOptions.map(option => (option.value === '' ? { ...option, value: 'none' } : option))}
            value={categoryFilter}
            onChange={value => { setCategoryFilter(value); setTransactionPage(1) }}
          />
          <Dropdown
            multiple
            ariaLabel="Filter by account"
            allLabel="All accounts"
            noun="accounts"
            options={[
              ...openAccounts.map(account => ({ value: String(account.id), label: accountLabel(account) })),
              ...closedAccounts.map(account => ({ value: String(account.id), label: accountLabel(account), group: 'Closed' })),
            ]}
            value={accountFilter}
            onChange={value => { setAccountFilter(value); setTransactionPage(1) }}
          />
          {hasReimbursed && <button
            type="button"
            className={`wallet-dropdown-trigger filter reimbursed-filter ${reimbursedOnly ? 'has-value' : ''}`}
            aria-pressed={reimbursedOnly}
            title={reimbursedOnly ? 'Show all transactions' : 'Show only reimbursed expenses'}
            onClick={() => { setReimbursedOnly(!reimbursedOnly); setTransactionPage(1) }}
          ><Icon name="receipt" size={14}/>Reimbursed</button>}
          {latestTransaction && <div className="updated"><span></span>Latest transaction {formatDay(latestTransaction.date)}</div>}
        </section>}

        {(activeView === 'overview' || activeView === 'transactions') && !hasTransactions && <section className="panel wallet-empty">
          <div className="import-icon"><Icon name="upload" size={24}/></div>
          <h3>No transactions yet</h3>
          <p>Import a CSV export from your bank or credit card to see where your money goes. Chase, American Express and simple Date/Description/Amount files are supported.</p>
          <button className="btn primary" onClick={openImport}><Icon name="upload"/>Import a statement</button>
        </section>}

        {activeView === 'overview' && hasTransactions && <>
        <section className="metric-grid">
          <article className="metric-card featured">
            <div className="metric-icon"><Icon name="wallet"/></div>
            <p>{period === 'year' ? `${year} ${measure}` : `${monthNames[selectedMonth]} ${year} ${measure}`}</p><h2>{usd.format(periodTotal)}</h2>
            <div className={`delta ${periodChange === null ? 'neutral' : periodChange > 0 ? 'up' : 'down'}`}>
              {periodChange === null ? <>No prior {period} data</> : <>{periodChange > 0 ? '↑' : '↓'} {Math.abs(periodChange).toFixed(1)}% <span>vs. prior {period}</span></>}
            </div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="calendar"/></div>
            <p>{period === 'year' ? 'Monthly average' : 'Daily average'}</p><h2>{usd.format(averageValue)}</h2>
            <div className="delta neutral">{period === 'year' ? <>{monthsWithSpending} <span>month{monthsWithSpending === 1 ? '' : 's'} with {reimbursedOnly ? 'reimbursements' : 'spending'}</span></> : <>{daysInMonth(year, selectedMonth)} <span>days</span></>}</div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="trend"/></div>
            <p>Biggest change vs. {priorLabel}</p>
            <h2 className="wallet-metric-name" title={biggestChange?.name}>{biggestChange?.name ?? '—'}</h2>
            <div className={`delta ${biggestChange && biggestChange.change < 0 ? 'wallet-delta-down' : biggestChange ? '' : 'neutral'}`}>{biggestChange
              ? <>{biggestChange.change > 0 ? '↑' : '↓'} {usd.format(Math.abs(biggestChange.change))} <span>{usd.format(biggestChange.before)} → {usd.format(biggestChange.now)}</span></>
              : <>No {period === 'year' ? 'prior year' : 'prior month'} data</>}</div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="receipt"/></div>
            <p>Most frequent merchant</p><h2 className="wallet-metric-name" title={topMerchant?.label}>{topMerchant?.label ?? '—'}</h2>
            <div className="delta neutral">{topMerchant
              ? <>{topMerchant.visits} visit{topMerchant.visits === 1 ? '' : 's'} <span>{usd.format(topMerchant.total)}</span></>
              : 'No purchases'}</div>
          </article>
        </section>

        <section className="dashboard-grid">
          <article className="panel annual-panel">
            <div className="panel-heading">
              <div><p className="section-label">{period === 'year' ? 'LONG-TERM VIEW' : `${year} OVERVIEW`}</p><h3>{period === 'year' ? `Annual ${measure}` : `Monthly ${measure}`}</h3></div>
              <span className="insight">{period === 'year'
                ? yearly.length > 1 ? `${yearly[yearly.length - 1].value >= yearly[0].value ? '+' : '−'}${usdCompact.format(Math.abs(yearly[yearly.length - 1].value - yearly[0].value))} since ${yearly[0].label}` : '1 year of data'
                : `${monthNames[selectedMonth]} selected`}</span>
            </div>
            {(() => {
              const bars = period === 'year' ? yearly : monthly.map((value, index) => ({ label: monthNames[index], value }))
              const maxUp = Math.max(0, ...bars.map(bar => bar.value))
              const maxDown = Math.max(0, ...bars.map(bar => -bar.value))
              // One scale for both directions, so a -$200 bar is as long as a $200 bar.
              const scale = (period === 'year' ? 130 : 110) / Math.max(1, maxUp + maxDown)
              const labelSpace = 22
              const upZone = maxUp * scale + labelSpace
              const downZone = maxDown > 0 ? maxDown * scale + labelSpace : 0
              return <div className={`annual-chart ${period === 'month' ? 'monthly-bars' : ''} ${maxDown > 0 ? 'has-negative' : ''}`}>
                {maxDown > 0 && <span className="wallet-zero-axis" style={{ bottom: `${downZone}px` }}/>}
                {bars.map((item, index) => (
                  <button className={`bar-column ${(period === 'year' ? item.label === String(year) : index === selectedMonth) ? 'selected' : ''}`} key={item.label} onClick={() => period === 'year' ? setYear(Number(item.label)) : setSelectedMonth(index)}>
                    <span className="wallet-bar-zone up" style={{ height: `${upZone}px` }}>
                      {item.value >= 0 && <>
                        <span className="bar-value">{usdCompact.format(item.value)}</span>
                        <span className="bar" style={{ height: `${Math.max(2, item.value * scale)}px` }}></span>
                      </>}
                    </span>
                    {maxDown > 0 && <span className="wallet-bar-zone down" style={{ height: `${downZone}px` }}>
                      {item.value < 0 && <>
                        <span className="bar negative" style={{ height: `${Math.max(2, -item.value * scale)}px` }}></span>
                        <span className="bar-value">{usdCompact.format(item.value)}</span>
                      </>}
                    </span>}
                    <span className="bar-year">{item.label}</span>
                  </button>
                ))}
              </div>
            })()}
          </article>

          <article className="panel monthly-panel">
            <div className="panel-heading">
              <div><p className="section-label">WITHIN {year}</p><h3>{reimbursedOnly ? 'Monthly reimbursements' : 'Monthly spending'}</h3></div>
              <div className="legend"><span className="current"></span>{year}{previousMonthly && <><span className="previous"></span>{year - 1}</>}</div>
            </div>
            <LineChart current={monthly} previous={previousMonthly}/>
          </article>

          <article className="panel category-panel">
            <div className="panel-heading"><div><p className="section-label">BREAKDOWN · {periodLabel.toUpperCase()}</p><h3>By category</h3></div><button className="text-button" onClick={() => setCategoryManagerOpen(true)}>Manage</button></div>
            <div className="category-list">
              {periodCategoryTotals.length === 0 && <p className="wallet-muted">{reimbursedOnly ? 'No reimbursements in this period.' : 'No spending in this period.'}</p>}
              {periodCategoryTotals.map(c => <button
                type="button"
                className="category-row wallet-category-link"
                key={c.id}
                title={`See ${c.name} transactions`}
                onClick={() => showCategoryTransactions(c.id === -1 ? 'none' : String(c.id))}
              >
                <div className="category-meta"><span>{c.name}</span><strong>{usd.format(c.value)}</strong></div>
                <div className="category-track"><span style={{ width: `${periodTotal > 0 ? Math.min(100, (c.value / periodTotal) * 100) : 0}%`, backgroundColor: c.color }}></span></div>
                <small>{periodTotal > 0 ? Math.round((c.value / periodTotal) * 100) : 0}%</small>
              </button>)}
            </div>
          </article>
        </section>
        </>}

        {(activeView === 'overview' || activeView === 'transactions') && hasTransactions && <section className="panel transaction-panel" id="transactions">
          <div className="transaction-header">
            <div><p className="section-label">{activeView === 'overview' ? `RECENT ACTIVITY · ${periodLabel.toUpperCase()}` : periodLabel.toUpperCase()}</p><h3>{activeView === 'overview' ? 'Recent transactions' : 'Transactions'}</h3></div>
            {activeView === 'transactions' && <label className="search"><Icon name="search"/><input value={search} onChange={e => { setSearch(e.target.value); setTransactionPage(1) }} placeholder="Search transactions"/></label>}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Account</th><th className="amount">Amount</th></tr></thead>
              <tbody>
                {displayedTransactions.length === 0 && <tr><td colSpan={5} className="wallet-muted">No transactions match these filters.</td></tr>}
                {displayedTransactions.map(t => {
                  const category = labelOf(t)
                  const account = t.accountId !== null ? accountsById.get(t.accountId) : undefined
                  return <tr key={t.id}>
                    <td>{formatDay(t.date)}</td>
                    <td><strong>{t.merchant || t.description}</strong><span>{t.notes || (t.merchant ? t.description : KIND_LABELS[t.kind])}</span></td>
                    <td>
                      <Dropdown
                        variant="pill"
                        color={category.color}
                        ariaLabel={`Category for ${t.merchant || t.description}`}
                        options={categoryOptions}
                        value={choiceOf(t)}
                        onChange={value => changeCategory(t, value)}
                      />
                    </td>
                    <td><strong>{account?.nickname ?? '—'}</strong><span>{account ? `${ACCOUNT_TYPE_LABELS[account.accountType]}${account.lastFour ? ` •• ${account.lastFour}` : ''}` : ''}</span></td>
                    <td className={`amount ${t.direction === 'credit' ? 'wallet-credit' : ''}`}>
                      {(() => {
                        const reimbursed = reimbursedPart(t)
                        const amount = <div className="amount-figures">
                          <div className="amount-line">
                            {reimbursed > 0 && <s className="amount-original">{usdExact.format(t.amount)}</s>}
                            <strong>{t.direction === 'credit' ? '+' : ''}{usdExact.format(t.amount - reimbursed)}</strong>
                          </div>
                          {reimbursed > 0 && <span className="reimbursed-tag">Reimbursed {usdExact.format(reimbursed)}</span>}
                        </div>
                        if (!canReimburse(t)) return amount
                        return <div className="amount-cell">
                          {amount}
                          <button
                            type="button"
                            className={`row-more ${reimbursed > 0 ? 'on' : ''}`}
                            onClick={() => setReimbursing(t)}
                            aria-label={`${reimbursed > 0 ? 'Edit reimbursement for' : 'Mark as reimbursed:'} ${t.merchant || t.description}`}
                            title={reimbursed > 0 ? 'Edit reimbursement' : 'Mark reimbursed'}
                          >•••</button>
                        </div>
                      })()}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
          <div className="table-footer">
            <span>{reimbursedOnly && <><strong className="reimbursed-total">{usdExact.format(sum(tableRows.map(reimbursedPart)))} reimbursed</strong> · </>}{activeView === 'overview'
              ? `Showing the latest ${displayedTransactions.length} of ${tableRows.length} transactions`
              : tableRows.length ? `Showing ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, tableRows.length)} of ${tableRows.length} transactions` : 'No transactions'}</span>
            {activeView === 'overview'
              ? <button className="text-button" onClick={() => { setActiveView('transactions'); setTransactionPage(1); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>View all transactions →</button>
              : <div className="pagination">
                <button disabled={currentPage === 1} onClick={() => setTransactionPage(currentPage - 1)}>Previous</button>
                <button className="active" disabled>{currentPage} / {pageCount}</button>
                <button disabled={currentPage === pageCount} onClick={() => setTransactionPage(currentPage + 1)}>Next</button>
              </div>}
          </div>
        </section>}

        {activeView === 'accounts' && <section className="accounts-view">
          <div className="accounts-summary">
            <article className="account-total"><p className="section-label">ACCOUNTS</p><h2>{openAccounts.length} open account{openAccounts.length === 1 ? '' : 's'}</h2><span>{data.statements[0] ? `Last import ${formatDay(data.statements[0].createdAt.slice(0, 10))}` : 'Accounts are created when you import a statement'}{closedAccounts.length ? ` · ${closedAccounts.length} closed` : ''}</span></article>
            <button className="btn primary" onClick={openImport}><Icon name="upload"/>Import a statement</button>
          </div>
          {data.accounts.length === 0
            ? <p className="wallet-muted">No accounts yet. Import a statement and you can create the account as part of the import.</p>
            : <>
              {openAccounts.length === 0 && <p className="wallet-muted">All your accounts are closed.</p>}
              {[
                { title: 'Bank accounts', items: openAccounts.filter(account => account.accountType !== 'credit-card') },
                { title: 'Credit cards', items: openAccounts.filter(account => account.accountType === 'credit-card') },
              ].filter(group => group.items.length > 0).map((group, groupIndex) => <section className="account-group" key={group.title}>
                <h4 className="section-label">{group.title} <span>{group.items.length}</span></h4>
                <div className="account-grid">
                  {group.items.map((account, index) => renderAccountCard(account, groupIndex * 3 + index))}
                </div>
              </section>)}
              {closedAccounts.length > 0 && <details className="closed-group">
                <summary><Icon name="chevron" size={14}/>Closed accounts <span>{closedAccounts.length}</span></summary>
                <p className="wallet-muted">Hidden from filters and imports. Their transactions still count in your history.</p>
                <div className="account-grid">
                  {closedAccounts.map((account, index) => renderAccountCard(account, openAccounts.length + index))}
                </div>
              </details>}
            </>}
          <section className="panel import-history">
            <div className="panel-heading"><div><p className="section-label">DATA SOURCES</p><h3>Recent imports</h3></div></div>
            {data.statements.length === 0 && <p className="wallet-muted">No statements imported yet.</p>}
            {data.statements.map(statement => {
              const account = statement.accountId !== null ? accountsById.get(statement.accountId) : undefined
              return <div className="import-row" key={statement.id}>
                <span className="file-badge">CSV</span>
                <div><strong>{statement.displayName}</strong><span>{account?.nickname ?? 'Unknown account'} · {formatDay(statement.periodStart)} – {formatDay(statement.periodEnd)}</span></div>
                <span className={statement.status === 'imported' ? 'import-success' : 'import-error'}>
                  {statement.status === 'imported' ? `${rowsPerStatement.get(statement.id) ?? 0} transactions` : statement.status === 'failed' ? `Failed after ${statement.importedCount}` : 'Incomplete'}
                </span>
                <div className="wallet-import-actions">
                  {openAccounts.some(item => item.id !== statement.accountId) && <button className="text-button" onClick={() => openImportAction(statement, 'move')}>Move</button>}
                  <button className="text-button wallet-danger-text" onClick={() => openImportAction(statement, 'undo')}>Undo</button>
                </div>
              </div>
            })}
          </section>
        </section>}

        {activeView === 'networth' && <section className="networth-view">
          <NetWorth
            holdings={data.holdings}
            accounts={data.accounts}
            firstYear={years[0]}
            pending={pending}
            act={act}
            balanceRequest={balanceRequest}
            onBalanceRequestHandled={() => setBalanceRequest(0)}
            sideChart={data.taxReturns.length ? <TaxChart taxReturns={data.taxReturns}/> : null}
          />
          <TaxReturns taxReturns={data.taxReturns} pending={pending} act={act} request={taxReturnRequest} onRequestHandled={() => setTaxReturnRequest(0)}/>
        </section>}
      </main>

      {addDataOpen && <div className="modal-backdrop" onMouseDown={() => setAddDataOpen(false)}>
        <section className="import-modal add-data-modal" onMouseDown={event => event.stopPropagation()}>
          <button className="modal-close" onClick={() => setAddDataOpen(false)} aria-label="Close"><Icon name="x"/></button>
          <p className="section-label">WALLET DATA</p>
          <h2>What would you like to add?</h2>
          <p>Choose a source. Each record will be attached to the relevant reporting period.</p>
          <div className="data-flow-grid">
            <button onClick={() => chooseDataFlow('statement')}><span><Icon name="upload"/></span><div><strong>Bank statement</strong><small>Import bank or credit-card transactions</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('networth')}><span><Icon name="wallet"/></span><div><strong>Account balances</strong><small>Bank, investment and loan balances for net worth</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('tax')}><span><Icon name="receipt"/></span><div><strong>Tax return details</strong><small>A year&apos;s wages, interest, capital gains and tax paid</small></div><b>→</b></button>
          </div>
        </section>
      </div>}

      {reimbursing && <ReimburseDialog transaction={reimbursing} onClose={() => setReimbursing(null)} act={act} pending={pending}/>}
      {similarPrompt && <SimilarTransactionsDialog
        source={similarPrompt.source}
        category={labelOf(applyChoice(similarPrompt.source, similarPrompt.choice))}
        matches={similarPrompt.matches}
        labelOf={labelOf}
        accountsById={accountsById}
        onApply={applySimilar}
        onClose={() => setSimilarPrompt(null)}
      />}

      {importAction && (() => {
        const { statement, mode } = importAction
        const count = rowsPerStatement.get(statement.id) ?? 0
        const from = statement.accountId !== null ? accountsById.get(statement.accountId)?.nickname : undefined
        return <div className="modal-backdrop" onMouseDown={() => !pending && setImportAction(null)}>
          <section className="import-modal" onMouseDown={event => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setImportAction(null)} aria-label="Close" disabled={pending}><Icon name="x"/></button>
            <p className="section-label">{mode === 'move' ? 'MOVE IMPORT' : 'UNDO IMPORT'}</p>
            <h2>{mode === 'move' ? 'Move to another account' : 'Undo this import?'}</h2>
            <p>
              <strong>{statement.displayName}</strong> · {formatDay(statement.periodStart)} – {formatDay(statement.periodEnd)} · {count} transaction{count === 1 ? '' : 's'}{from ? ` in ${from}` : ''}
            </p>
            {mode === 'move' ? <>
              <div className="liability-form">
                <label className="wide"><span>Move to</span>
                  <Dropdown
                    ariaLabel="Account to move to"
                    options={openAccounts.filter(account => account.id !== statement.accountId).map(account => ({ value: String(account.id), label: account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname }))}
                    value={moveTarget}
                    onChange={setMoveTarget}
                  />
                </label>
              </div>
              <p className="wallet-import-footnote">Categories you&apos;ve set are kept. Any of these rows already in the other account are merged instead of duplicated.</p>
            </> : <p className="wallet-import-footnote">This permanently deletes the {count} transaction{count === 1 ? '' : 's'} from this file, including any categories you set on them, and removes the saved CSV from your uploads folder. The account itself and your categories stay. You can import the file again afterwards.</p>}
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setImportAction(null)} disabled={pending}>Cancel</button>
              <button className={`btn ${mode === 'undo' ? 'wallet-danger' : 'primary'}`} disabled={pending || (mode === 'move' && !moveTarget)} onClick={confirmImportAction}>
                {pending ? (mode === 'move' ? 'Moving…' : 'Removing…') : mode === 'move' ? `Move ${count} transaction${count === 1 ? '' : 's'}` : `Delete ${count} transaction${count === 1 ? '' : 's'}`}
              </button>
            </div>
          </section>
        </div>
      })()}

      {importOpen && <ImportDialog
        accounts={openAccounts}
        categories={data.categories}
        transactions={data.transactions}
        holderName={userName}
        onClose={() => setImportOpen(false)}
        onFinished={message => setNotice({ type: 'ok', text: message })}
      />}

      {categoryManagerOpen && <div className="modal-backdrop" onMouseDown={() => setCategoryManagerOpen(false)}>
        <section className="import-modal category-modal" onMouseDown={e => e.stopPropagation()}>
          <button className="modal-close" onClick={() => setCategoryManagerOpen(false)} aria-label="Close"><Icon name="x"/></button>
          <p className="section-label">HOUSEHOLD SETTINGS</p>
          <h2>Manage categories</h2>
          <p>Rename a category (changes save when you leave the field) or add one for categorizing transactions.</p>
          <div className="editable-categories">
            {data.categories.length === 0 && <p className="wallet-muted">No categories yet. Add the ones you want here; imports only use categories that exist.</p>}
            {data.categories.map(category => {
              const used = data.transactions.filter(t => t.categoryId === category.id).length
              return <div key={category.id}>
                <label>
                  <span style={{ backgroundColor: category.color }}></span>
                  <input
                    value={draftNames[category.id] ?? category.name}
                    aria-label={`Rename ${category.name}`}
                    onChange={event => setDraftNames(names => ({ ...names, [category.id]: event.target.value }))}
                    onBlur={() => saveCategoryName(category.id, category.name)}
                    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  />
                  <button type="button" className="wallet-category-delete" aria-label={`Delete ${category.name}`} title="Delete category" disabled={pending} onClick={() => setDeletingCategory(deletingCategory === category.id ? null : category.id)}><Icon name="x" size={14}/></button>
                </label>
                {deletingCategory === category.id && <div className="wallet-category-confirm">
                  <span>Delete <strong>{category.name}</strong>?{used ? ` ${used} transaction${used === 1 ? '' : 's'} will become Uncategorized.` : ' No transactions use it.'}</span>
                  <button type="button" className="text-button" onClick={() => setDeletingCategory(null)}>Cancel</button>
                  <button type="button" className="text-button wallet-danger-text" disabled={pending} onClick={() => act(() => deleteCategory(category.id), () => setDeletingCategory(null))}>Delete</button>
                </div>}
              </div>
            })}
          </div>
          <div className="add-category">
            <input value={newCategory} onChange={event => setNewCategory(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newCategory.trim()) act(() => createCategory(newCategory), () => setNewCategory('')) }} placeholder="New category name"/>
            <button className="btn primary" disabled={pending || !newCategory.trim()} onClick={() => act(() => createCategory(newCategory), () => setNewCategory(''))}>Add category</button>
          </div>
          <button className="btn secondary full" onClick={() => setCategoryManagerOpen(false)}>Done</button>
        </section>
      </div>}


      {showProfile && <ProfileDialog name={userName} email={userEmail} notice={notice} onClose={() => { setShowProfile(false); setNotice(null) }} act={act} pending={pending}/>}
      {editingAccount && <EditAccountDialog account={editingAccount} onClose={() => setEditingAccount(null)} act={act} pending={pending}/>}
    </div>
  )
}
