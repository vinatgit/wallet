'use client'

import { useMemo, useState } from 'react'
import { analyzeCreditCardCSV, type StatementPreview } from '@/lib/statement-import'

type IconName = 'upload' | 'download' | 'calendar' | 'chevron' | 'search' | 'wallet' | 'card' | 'trend' | 'receipt' | 'x'

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    upload: <><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M5 14v5h14v-5"/></>,
    download: <><path d="M12 4v12m0 0l4.5-4.5M12 16l-4.5-4.5"/><path d="M5 20h14"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    chevron: <path d="m8 10 4 4 4-4"/>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    wallet: <><path d="M4 6h14a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6a3 3 0 0 1 3-3h11"/><path d="M16 11h5v5h-5a2.5 2.5 0 0 1 0-5Z"/></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/></>,
    trend: <><path d="M4 18 10 12l4 4 6-8"/><path d="M15 8h5v5"/></>,
    receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/></>,
    x: <path d="m6 6 12 12M18 6 6 18"/>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

const yearly = [
  { year: '2021', value: 54800 },
  { year: '2022', value: 61300 },
  { year: '2023', value: 58400 },
  { year: '2024', value: 67700 },
  { year: '2025', value: 72450 },
]

const monthly = [5200, 4800, 6100, 5300, 5900, 6800, 6200, 5700, 6550, 6100, 5800, 8000]
const previousMonthly = [4700, 4500, 5800, 4900, 5600, 6100, 5700, 5400, 5900, 5500, 5300, 7300]
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const initialCategories = [
  { name: 'Housing', value: 24600, color: '#314b5c' },
  { name: 'Groceries', value: 11840, color: '#4e7980' },
  { name: 'Transport', value: 9140, color: '#d88d5b' },
  { name: 'Utilities', value: 7420, color: '#8c76a3' },
  { name: 'Dining out', value: 6230, color: '#c5a14d' },
  { name: 'Other', value: 3220, color: '#a9b2b5' },
]

const initialTransactions = [
  { date: 'Dec 28, 2025', merchant: 'Oakridge Property', note: 'Monthly rent', category: 'Housing', account: 'Household Checking', accountDetail: 'Checking •• 4821', amount: 2050 },
  { date: 'Dec 26, 2025', merchant: 'Fresh Market', note: 'Weekly groceries', category: 'Groceries', account: 'Everyday Visa', accountDetail: 'Visa •• 7734', amount: 184.32 },
  { date: 'Dec 22, 2025', merchant: 'Metro Energy', note: 'Electricity bill', category: 'Utilities', account: 'Household Checking', accountDetail: 'Checking •• 4821', amount: 142.80 },
  { date: 'Dec 19, 2025', merchant: 'Northside Auto', note: 'Annual service', category: 'Transport', account: 'Everyday Visa', accountDetail: 'Visa •• 7734', amount: 684.50 },
  { date: 'Dec 17, 2025', merchant: 'Juniper Kitchen', note: 'Dinner', category: 'Dining out', account: 'Rewards Amex', accountDetail: 'Amex •• 1042', amount: 86.40 },
  { date: 'Dec 14, 2025', merchant: 'City Water', note: 'Water bill', category: 'Utilities', account: 'Household Checking', accountDetail: 'Checking •• 4821', amount: 78.20 },
  { date: 'Dec 11, 2025', merchant: 'Corner Pharmacy', note: 'Prescription', category: 'Other', account: 'Everyday Visa', accountDetail: 'Visa •• 7734', amount: 42.15 },
  { date: 'Dec 8, 2025', merchant: 'Fresh Market', note: 'Weekly groceries', category: 'Groceries', account: 'Everyday Visa', accountDetail: 'Visa •• 7734', amount: 156.78 },
  { date: 'Dec 5, 2025', merchant: 'Metro Transit', note: 'Monthly pass', category: 'Transport', account: 'Rewards Amex', accountDetail: 'Amex •• 1042', amount: 95 },
  { date: 'Dec 2, 2025', merchant: 'HomeNet', note: 'Internet service', category: 'Utilities', account: 'Household Checking', accountDetail: 'Checking •• 4821', amount: 79.99 },
]

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const usdExact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

function LineChart() {
  const points = (values: number[]) => values.map((v, i) => `${28 + i * 53},${188 - ((v - 4000) / 4500) * 145}`).join(' ')
  const area = `M ${points(monthly).replaceAll(',', ' ').replaceAll(' ', ' L ')} L 611 200 L 28 200 Z`
  return (
    <div className="line-chart">
      <svg viewBox="0 0 640 220" role="img" aria-label="Monthly spending trend">
        {[44, 92, 140, 188].map(y => <line key={y} x1="28" y1={y} x2="620" y2={y} className="grid-line"/>)}
        <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#496d73" stopOpacity=".22"/><stop offset="100%" stopColor="#496d73" stopOpacity="0"/></linearGradient></defs>
        <path d={area} fill="url(#area)"/>
        <polyline points={points(previousMonthly)} className="previous-line"/>
        <polyline points={points(monthly)} className="current-line"/>
        {monthly.map((v, i) => <circle key={i} cx={28 + i * 53} cy={188 - ((v - 4000) / 4500) * 145} r="3.5" className="chart-dot"/>)}
      </svg>
      <div className="month-axis">{monthNames.map(m => <span key={m}>{m}</span>)}</div>
    </div>
  )
}

function App({ categories: databaseCategories = [] }: { categories?: Array<{ name: string; color: string }> }) {
  const [activeView, setActiveView] = useState<'overview' | 'transactions' | 'accounts' | 'networth'>('overview')
  const [year, setYear] = useState('2025')
  const [period, setPeriod] = useState<'year' | 'month'>('year')
  const [selectedMonth, setSelectedMonth] = useState(11)
  const [importOpen, setImportOpen] = useState(false)
  const [importPreview, setImportPreview] = useState<StatementPreview | null>(null)
  const [importError, setImportError] = useState('')
  const [importReview, setImportReview] = useState(false)
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [transactionPage, setTransactionPage] = useState(1)
  const [categoryItems, setCategoryItems] = useState(() => {
    const source: Array<{ name: string; color: string; value?: number }> = databaseCategories.length > 0 ? databaseCategories : initialCategories
    return source.map(category => ({
      ...category,
      value: initialCategories.find(item => item.name === category.name)?.value ?? category.value ?? 0,
    }))
  })
  const [transactionItems, setTransactionItems] = useState(initialTransactions)
  const [newCategory, setNewCategory] = useState('')
  const [liabilityModalOpen, setLiabilityModalOpen] = useState(false)
  const [addDataOpen, setAddDataOpen] = useState(false)
  const [dataEntryType, setDataEntryType] = useState<'asset' | 'income' | 'investment' | null>(null)
  const [editingLiability, setEditingLiability] = useState<number | null>(null)
  const [liabilityForm, setLiabilityForm] = useState({ nickname: '', type: 'Mortgage', lender: '', balance: '', asOf: '2025-12-31', rate: '', payment: '' })
  const [liabilities, setLiabilities] = useState([
    { nickname: 'Home Mortgage', type: 'Mortgage', lender: 'Oak Valley Bank', balance: 186250, asOf: '2025-12-31', rate: '4.25', payment: '1,640', status: 'Active' },
    { nickname: 'Family Car Loan', type: 'Auto loan', lender: 'Union Auto Finance', balance: 13880, asOf: '2025-12-31', rate: '5.10', payment: '468', status: 'Active' },
  ])
  const visibleTransactions = useMemo(() => transactionItems.filter(t => `${t.merchant} ${t.category} ${t.note}`.toLowerCase().includes(search.toLowerCase())), [search, transactionItems])
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil(visibleTransactions.length / pageSize))
  const displayedTransactions = activeView === 'overview'
    ? transactionItems.slice(0, 20)
    : visibleTransactions.slice((transactionPage - 1) * pageSize, transactionPage * pageSize)

  function addCategory() {
    const name = newCategory.trim()
    if (!name || categoryItems.some(category => category.name.toLowerCase() === name.toLowerCase())) return
    setCategoryItems(items => [...items, { name, value: 0, color: '#80969b' }])
    setNewCategory('')
  }

  function renameCategory(index: number, name: string) {
    const previousName = categoryItems[index].name
    setCategoryItems(items => items.map((item, itemIndex) => itemIndex === index ? { ...item, name } : item))
    setTransactionItems(items => items.map(item => item.category === previousName ? { ...item, category: name } : item))
  }

  function updateTransactionCategory(date: string, merchant: string, category: string) {
    setTransactionItems(items => items.map(item => item.date === date && item.merchant === merchant ? { ...item, category } : item))
  }

  function openLiability(index?: number) {
    if (index !== undefined) {
      const item = liabilities[index]
      setEditingLiability(index)
      setLiabilityForm({ nickname: item.nickname, type: item.type, lender: item.lender, balance: String(item.balance), asOf: item.asOf, rate: item.rate, payment: item.payment })
    } else {
      setEditingLiability(null)
      setLiabilityForm({ nickname: '', type: 'Mortgage', lender: '', balance: '', asOf: '2025-12-31', rate: '', payment: '' })
    }
    setLiabilityModalOpen(true)
  }

  function saveLiability() {
    if (!liabilityForm.nickname.trim() || !liabilityForm.balance) return
    const item = { ...liabilityForm, balance: Number(liabilityForm.balance), status: 'Active' }
    setLiabilities(items => editingLiability === null ? [...items, item] : items.map((existing, index) => index === editingLiability ? item : existing))
    setLiabilityModalOpen(false)
  }

  function chooseDataFlow(type: 'statement' | 'asset' | 'liability' | 'income' | 'investment') {
    setAddDataOpen(false)
    if (type === 'statement') setImportOpen(true)
    else if (type === 'liability') openLiability()
    else setDataEntryType(type)
  }

  async function previewStatement(file?: File) {
    if (!file) return
    setImportError('')
    setImportPreview(null)
    setImportReview(false)
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setImportError('Please choose a CSV file.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setImportError('The CSV must be smaller than 10 MB.')
      return
    }
    try {
      setImportPreview(analyzeCreditCardCSV(await file.text(), file.name))
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'The statement could not be read.')
    }
  }
  const periodTotal = period === 'year' ? 72450 : monthly[selectedMonth]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">W</span><span>Wallet</span></div>
        <nav>
          <button className={`nav-item ${activeView === 'overview' ? 'active' : ''}`} onClick={() => { setActiveView('overview'); setSearch('') }}><Icon name="trend"/>Overview</button>
          <button className={`nav-item ${activeView === 'transactions' ? 'active' : ''}`} onClick={() => { setActiveView('transactions'); setTransactionPage(1) }}><Icon name="receipt"/>Transactions</button>
          <button className={`nav-item ${activeView === 'accounts' ? 'active' : ''}`} onClick={() => setActiveView('accounts')}><Icon name="wallet"/>Accounts</button>
          <button className={`nav-item ${activeView === 'networth' ? 'active' : ''}`} onClick={() => setActiveView('networth')}><Icon name="trend"/>Net worth</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-avatar">V</div>
          <div><strong>Vinayak</strong><span>Household account</span></div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <p className="eyebrow">HOUSEHOLD FINANCES</p>
            <h1>{activeView === 'overview' ? 'Expenditure history' : activeView === 'transactions' ? 'All transactions' : activeView === 'accounts' ? 'Your accounts' : 'Net worth'}</h1>
            <p className="subtitle">{activeView === 'overview' ? 'A clear view of where your money goes.' : activeView === 'transactions' ? 'Review and categorize your complete spending history.' : activeView === 'accounts' ? 'The bank and card accounts included in your household view.' : 'Track what you own, what you owe, and how your position changes.'}</p>
          </div>
          <div className="header-actions">
            <button className="btn secondary"><Icon name="download"/>Export</button>
            <button className="btn primary" onClick={() => setAddDataOpen(true)}><span className="plus">+</span>Add data</button>
          </div>
        </header>

        {(activeView === 'overview' || activeView === 'transactions') && <section className="filterbar">
          <div className="period-toggle" aria-label="Reporting period">
            <button className={period === 'year' ? 'active' : ''} onClick={() => setPeriod('year')}>Year</button>
            <button className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>Month</button>
          </div>
          <label className="select-wrap"><Icon name="calendar"/><select value={year} onChange={e => setYear(e.target.value)}>{yearly.map(y => <option key={y.year}>{y.year}</option>)}</select><Icon name="chevron" size={15}/></label>
          {period === 'month' && <label className="select-wrap month-select"><select value={selectedMonth} onChange={e => setSelectedMonth(Number(e.target.value))}>{monthNames.map((month, index) => <option value={index} key={month}>{month}</option>)}</select><Icon name="chevron" size={15}/></label>}
          <button className="filter-button">All categories <Icon name="chevron" size={15}/></button>
          <button className="filter-button">All accounts <Icon name="chevron" size={15}/></button>
          <div className="updated"><span></span>Updated Dec 31, 2025</div>
        </section>}

        {activeView === 'overview' && <>
        <section className="metric-grid">
          <article className="metric-card featured">
            <div className="metric-icon"><Icon name="wallet"/></div>
            <p>{period === 'year' ? 'Total expenditure' : `${monthNames[selectedMonth]} expenditure`}</p><h2>{usd.format(periodTotal)}</h2>
            <div className="delta up">↑ {period === 'year' ? '7.0%' : '9.6%'} <span>vs. prior {period}</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="calendar"/></div>
            <p>{period === 'year' ? 'Monthly average' : 'Daily average'}</p><h2>{period === 'year' ? '$6,038' : usd.format(periodTotal / 31)}</h2>
            <div className="delta neutral">{period === 'year' ? '+$396' : '+$23'} <span>vs. prior {period}</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="card"/></div>
            <p>Top category</p><h2>Housing</h2>
            <div className="delta neutral">$24,600 <span>34% of total</span></div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="receipt"/></div>
            <p>Largest purchase</p><h2>$2,050</h2>
            <div className="delta neutral">Oakridge Property <span>Dec 28</span></div>
          </article>
        </section>

        <section className="dashboard-grid">
          <article className="panel annual-panel">
            <div className="panel-heading">
              <div><p className="section-label">{period === 'year' ? 'LONG-TERM VIEW' : `${year} OVERVIEW`}</p><h3>{period === 'year' ? 'Annual expenditure' : 'Monthly expenditure'}</h3></div>
              <span className="insight">{period === 'year' ? '+$17.7K over 5 years' : `${monthNames[selectedMonth]} selected`}</span>
            </div>
            <div className={`annual-chart ${period === 'month' ? 'monthly-bars' : ''}`}>
              {(period === 'year' ? yearly : monthly.map((value, index) => ({ year: monthNames[index], value }))).map((item, index) => (
                <button className={`bar-column ${(period === 'year' ? item.year === year : index === selectedMonth) ? 'selected' : ''}`} key={item.year} onClick={() => period === 'year' ? setYear(item.year) : setSelectedMonth(index)}>
                  <span className="bar-value">{period === 'year' ? `${usd.format(item.value / 1000)}K` : `${Math.round(item.value / 100) / 10}K`}</span>
                  <span className="bar" style={{ height: `${period === 'year' ? item.value / 850 : item.value / 100}px` }}></span>
                  <span className="bar-year">{item.year}</span>
                </button>
              ))}
            </div>
          </article>

          <article className="panel year-summary">
            <div className="panel-heading"><div><p className="section-label">YEAR SUMMARY</p><h3>{year} at a glance</h3></div></div>
            <div className="summary-list">
              <div><span>Total transactions</span><strong>846</strong></div>
              <div><span>Most expensive month</span><strong>December</strong></div>
              <div><span>Lowest month</span><strong>February</strong></div>
              <div><span>Daily average</span><strong>$198.49</strong></div>
            </div>
            <div className="summary-note"><Icon name="trend"/><span>Spending rose most in <strong>Transport</strong>, up 18% year over year.</span></div>
          </article>

          <article className="panel monthly-panel">
            <div className="panel-heading">
              <div><p className="section-label">WITHIN {year}</p><h3>Monthly spending</h3></div>
              <div className="legend"><span className="current"></span>{year}<span className="previous"></span>2024</div>
            </div>
            <LineChart/>
          </article>

          <article className="panel category-panel">
            <div className="panel-heading"><div><p className="section-label">BREAKDOWN</p><h3>By category</h3></div><button className="text-button" onClick={() => setCategoryManagerOpen(true)}>Manage</button></div>
            <div className="category-list">
              {categoryItems.filter(category => category.value > 0).map(c => <div className="category-row" key={c.name}>
                <div className="category-meta"><span>{c.name}</span><strong>{usd.format(c.value)}</strong></div>
                <div className="category-track"><span style={{ width: `${(c.value / categoryItems[0].value) * 100}%`, backgroundColor: c.color }}></span></div>
                <small>{Math.round((c.value / 72450) * 100)}%</small>
              </div>)}
            </div>
          </article>
        </section>
        </>}

        {(activeView === 'overview' || activeView === 'transactions') && <section className="panel transaction-panel" id="transactions">
          <div className="transaction-header">
            <div><p className="section-label">{activeView === 'overview' ? 'RECENT ACTIVITY' : 'COMPLETE HISTORY'}</p><h3>{activeView === 'overview' ? 'Recent transactions' : 'Transactions'}</h3></div>
            {activeView === 'transactions' && <label className="search"><Icon name="search"/><input value={search} onChange={e => { setSearch(e.target.value); setTransactionPage(1) }} placeholder="Search transactions"/></label>}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Account</th><th className="amount">Amount</th></tr></thead>
              <tbody>{displayedTransactions.map(t => <tr key={`${t.date}${t.merchant}`}>
                <td>{t.date}</td>
                <td><strong>{t.merchant}</strong><span>{t.note}</span></td>
                <td>
                  <select
                    className="category-select"
                    value={t.category}
                    onChange={event => updateTransactionCategory(t.date, t.merchant, event.target.value)}
                    aria-label={`Category for ${t.merchant}`}
                    style={{
                      backgroundColor: `${categoryItems.find(category => category.name === t.category)?.color ?? '#80969b'}18`,
                      borderColor: `${categoryItems.find(category => category.name === t.category)?.color ?? '#80969b'}45`,
                      color: categoryItems.find(category => category.name === t.category)?.color ?? '#587774',
                    }}
                  >
                    {categoryItems.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}
                  </select>
                </td>
                <td><strong>{t.account}</strong><span>{t.accountDetail}</span></td>
                <td className="amount"><strong>{usdExact.format(t.amount)}</strong></td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="table-footer">
            <span>{activeView === 'overview' ? `Showing the latest ${displayedTransactions.length} transactions` : `Showing ${(transactionPage - 1) * pageSize + 1}–${Math.min(transactionPage * pageSize, visibleTransactions.length)} of ${visibleTransactions.length} transactions`}</span>
            {activeView === 'overview'
              ? <button className="text-button" onClick={() => { setActiveView('transactions'); setTransactionPage(1); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>View all transactions →</button>
              : <div className="pagination">
              <button disabled={transactionPage === 1} onClick={() => setTransactionPage(page => page - 1)}>Previous</button>
              {Array.from({ length: pageCount }, (_, index) => index + 1).map(page => <button key={page} className={page === transactionPage ? 'active' : ''} onClick={() => setTransactionPage(page)}>{page}</button>)}
              <button disabled={transactionPage === pageCount} onClick={() => setTransactionPage(page => page + 1)}>Next</button>
            </div>}
          </div>
        </section>}

        {activeView === 'accounts' && <section className="accounts-view">
          <div className="accounts-summary">
            <article className="account-total"><p className="section-label">CONNECTED ACCOUNTS</p><h2>3 accounts</h2><span>All statement sources are up to date</span></article>
            <button className="btn primary" onClick={() => setImportOpen(true)}><Icon name="upload"/>Import a statement</button>
          </div>
          <div className="account-grid">
            {[
              { nickname: 'Household Checking', type: 'Checking account', mask: '•• 4821', bank: 'Oak Valley Bank', count: 412, color: '#31515d' },
              { nickname: 'Everyday Visa', type: 'Credit card', mask: '•• 7734', bank: 'Union Credit', count: 298, color: '#c77c4d' },
              { nickname: 'Rewards Amex', type: 'Credit card', mask: '•• 1042', bank: 'American Express', count: 136, color: '#6f6684' },
            ].map(account => <article className="account-card" key={account.nickname}>
              <div className="account-card-top"><span className="account-logo" style={{ backgroundColor: account.color }}><Icon name={account.type === 'Checking account' ? 'wallet' : 'card'}/></span><button aria-label={`Options for ${account.nickname}`}>•••</button></div>
              <p>{account.bank}</p>
              <h3>{account.nickname}</h3>
              <span>{account.type} {account.mask}</span>
              <div className="account-stat"><span>Imported transactions</span><strong>{account.count}</strong></div>
            </article>)}
          </div>
          <section className="liability-section">
            <div className="liability-heading">
              <div><p className="section-label">ACTIVE LIABILITIES</p><h2>Loans & balances</h2><span>Balances are saved as dated snapshots for annual net worth.</span></div>
              <button className="btn secondary" onClick={() => openLiability()}><span className="plus">+</span>Add liability</button>
            </div>
            <div className="liability-grid">
              {liabilities.map((item, index) => <article className="liability-card" key={item.nickname}>
                <div className="liability-card-head"><span>{item.type}</span><i>{item.status}</i></div>
                <p>{item.lender}</p><h3>{item.nickname}</h3>
                <div className="liability-balance"><span>Remaining balance</span><strong>{usdExact.format(item.balance)}</strong><small>As of {new Date(`${item.asOf}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</small></div>
                <div className="loan-details"><span>{item.rate}% APR</span><span>${item.payment}/month</span></div>
                <button className="text-button" onClick={() => openLiability(index)}>Update year-end balance →</button>
              </article>)}
            </div>
          </section>
          <section className="panel import-history">
            <div className="panel-heading"><div><p className="section-label">DATA SOURCES</p><h3>Recent imports</h3></div></div>
            <div className="import-row"><span className="file-badge">CSV</span><div><strong>visa-december-2025.csv</strong><span>Everyday Visa · Dec 2025</span></div><span className="import-success">Imported 42 transactions</span></div>
            <div className="import-row"><span className="file-badge">CSV</span><div><strong>checking-2025.csv</strong><span>Household Checking · Jan–Dec 2025</span></div><span className="import-success">Imported 386 transactions</span></div>
          </section>
        </section>}

        {activeView === 'networth' && <section className="networth-view">
          <div className="networth-grid">
            <article className="panel worth-chart">
              <div className="panel-heading">
                <div><p className="section-label">5-YEAR VIEW</p><h3>Assets, liabilities & net worth</h3></div>
                <div className="worth-legend"><span className="assets"></span>Assets<span className="liabilities"></span>Liabilities<span className="net"></span>Net worth</div>
              </div>
              <svg viewBox="0 0 640 270" role="img" aria-label="Assets, liabilities, and net worth by year from 2021 to 2025">
                <defs><linearGradient id="netWorthArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#d68753" stopOpacity=".28"/><stop offset="100%" stopColor="#d68753" stopOpacity=".02"/></linearGradient></defs>
                {[35, 85, 135].map(y => <line key={y} x1="30" y1={y} x2="620" y2={y} className="grid-line"/>)}
                <line x1="30" y1="170" x2="620" y2="170" className="zero-line"/>
                <path d="M87 107.8 L212 100.8 L337 92.2 L462 81 L587 72.6 L587 170 L87 170 Z" className="net-worth-area"/>
                {[
                  { year: '2021', assets: 475, liabilities: 164, net: 311 },
                  { year: '2022', assets: 518, liabilities: 172, net: 346 },
                  { year: '2023', assets: 574, liabilities: 185, net: 389 },
                  { year: '2024', assets: 638, liabilities: 193, net: 445 },
                  { year: '2025', assets: 692, liabilities: 205, net: 487 },
                ].map((item, index) => {
                  const x = 70 + index * 125
                  const assetHeight = item.assets * .18
                  const liabilityHeight = item.liabilities * .25
                  const netY = 170 - item.net * .2
                  return <g key={item.year} className="worth-year">
                    <rect x={x} y={170 - assetHeight} width="34" height={assetHeight} rx="5" className="asset-bar"/>
                    <rect x={x} y="170" width="34" height={liabilityHeight} rx="5" className="liability-bar"/>
                    <text x={x + 17} y={netY - 9} textAnchor="middle" className="net-label">${item.net}K</text>
                    <text x={x + 17} y="255" textAnchor="middle">{item.year}</text>
                  </g>
                })}
                <polyline points="87,107.8 212,100.8 337,92.2 462,81 587,72.6" className="net-worth-line"/>
                {[[87,107.8],[212,100.8],[337,92.2],[462,81],[587,72.6]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="4" className="worth-dot"/>)}
              </svg>
            </article>
            <article className="panel allocation-panel">
              <div className="panel-heading"><div><p className="section-label">COMPOSITION</p><h3>Assets & liabilities</h3></div></div>
              <div className="allocation-list">
                {[
                  ['Home', '$410,000', 59, '#31515d'],
                  ['Retirement', '$156,400', 23, '#4e7980'],
                  ['Cash', '$76,050', 11, '#d88d5b'],
                  ['Investments', '$50,000', 7, '#8c76a3'],
                ].map(([name,value,width,color]) => <div key={name as string}><span>{name}<strong>{value}</strong></span><i><b style={{ width: `${width}%`, backgroundColor: color as string }}></b></i></div>)}
              </div>
              <div className="liability-total"><span>Mortgage & credit cards</span><strong>−$205,130</strong></div>
            </article>
          </div>
          <div className="snapshot-bar">
            <div><p className="section-label">CURRENT SNAPSHOT</p><span>As of December 31, 2025</span></div>
            <label className="select-wrap"><Icon name="calendar"/><select><option>Dec 31, 2025</option><option>Nov 30, 2025</option><option>Oct 31, 2025</option></select><Icon name="chevron" size={15}/></label>
          </div>
          <section className="worth-hero">
            <div><p>Household net worth</p><h2>$487,320</h2><span className="worth-change">↑ $42,180 · 9.5% this year</span></div>
            <div className="worth-equation"><div><span>Total assets</span><strong>$692,450</strong></div><i>−</i><div><span>Total liabilities</span><strong>$205,130</strong></div></div>
          </section>
          <section className="panel tax-panel">
            <div className="panel-heading"><div><p className="section-label">2025 CASH FLOW & TAX</p><h3>Income and taxes</h3></div></div>
            <div className="tax-metrics">
              <div><span>Gross income</span><strong>$148,500</strong><small>Salary, interest & dividends</small></div>
              <div><span>Taxes paid</span><strong>$34,820</strong><small>Withholding & estimated payments</small></div>
              <div><span>Realized capital gains</span><strong>$12,640</strong><small>Requires brokerage cost basis</small></div>
              <div><span>Estimated gains tax</span><strong>$2,528</strong><small>Planning estimate only</small></div>
            </div>
            <div className="data-note"><Icon name="receipt"/><span>Bank statements can identify deposits and tax payments. Realized gains and their tax treatment require brokerage statements with purchase price, sale price, and holding period.</span></div>
          </section>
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
            <button onClick={() => chooseDataFlow('asset')}><span><Icon name="wallet"/></span><div><strong>Asset balance</strong><small>Cash, property, retirement, or investments</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('liability')}><span><Icon name="card"/></span><div><strong>Liability account</strong><small>Mortgage, auto loan, card, or other debt</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('income')}><span><Icon name="receipt"/></span><div><strong>Income or tax</strong><small>Income, withholding, or estimated payment</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('investment')}><span><Icon name="trend"/></span><div><strong>Capital gain</strong><small>Sale proceeds, cost basis, and holding period</small></div><b>→</b></button>
          </div>
        </section>
      </div>}

      {importOpen && <div className="modal-backdrop" onMouseDown={() => setImportOpen(false)}>
        <section className="import-modal" onMouseDown={e => e.stopPropagation()}>
          <button className="modal-close" onClick={() => setImportOpen(false)} aria-label="Close"><Icon name="x"/></button>
          <div className="import-icon"><Icon name="upload" size={24}/></div>
          <p className="section-label">ADD NEW DATA</p>
          <h2>Import a statement</h2>
          <p>Upload a CSV export from your bank or credit card. We’ll help you review the transactions before adding them.</p>
          <div className={`upload-zone ${importPreview ? 'has-file' : ''}`}>
            <Icon name="upload" size={28}/>
            <strong>{importPreview ? importPreview.fileName : 'Drop your statement here'}</strong>
            <span>{importPreview ? `${importPreview.validRows} valid rows detected` : 'or click to browse · CSV up to 10 MB'}</span>
            <input id="statement-file" type="file" accept=".csv,text/csv" aria-label="Upload CSV statement" onChange={event => previewStatement(event.target.files?.[0])}/>
          </div>
          {importError && <div className="import-error">{importError}</div>}
          {importPreview && <div className="import-preview">
            <div className="preview-heading"><div><span>{importPreview.format} · {importPreview.accountType}</span><strong>{importPreview.dateStart} – {importPreview.dateEnd}</strong></div><b>{importPreview.validRows} transactions</b></div>
            <div className="preview-stats">
              <div><strong>{importPreview.expenses}</strong><span>Purchases</span></div>
              <div><strong>{importPreview.transfers}</strong><span>Transfers</span></div>
              <div><strong>{importPreview.income}</strong><span>Income</span></div>
              <div><strong>{importPreview.refunds}</strong><span>Credits</span></div>
              <div><strong>{importPreview.fees}</strong><span>Fees</span></div>
            </div>
            <div className="transfer-callout"><Icon name="card"/><span><strong>Payments will be transfers</strong>They will not be counted as household expenses.</span></div>
            {importPreview.skippedRows > 0 && <p className="skipped-note">{importPreview.skippedRows} incomplete rows will be skipped during review.</p>}
          </div>}
          <div className="secure-note"><span>CSV</span><p><strong>Private by design</strong>Your statement is only used to populate this dashboard.</p></div>
          <label className="btn primary full file-button" htmlFor="statement-file">{importPreview ? 'Choose a different file' : 'Choose a CSV file'}</label>
          {importPreview && !importReview && <button className="btn secondary full review-button" onClick={() => setImportReview(true)}>Continue to review</button>}
          {importPreview && importReview && <div className="review-confirmation">
            <div><Icon name="receipt"/><span><strong>Review ready</strong>{usdExact.format(importPreview.totalExpenses)} in purchases and fees will be added. {importPreview.transfers} card payments will remain transfers.</span></div>
            <p>No records have been written to your database yet.</p>
            <button className="btn primary full" disabled>Import {importPreview.validRows} transactions</button>
          </div>}
        </section>
      </div>}

      {categoryManagerOpen && <div className="modal-backdrop" onMouseDown={() => setCategoryManagerOpen(false)}>
        <section className="import-modal category-modal" onMouseDown={e => e.stopPropagation()}>
          <button className="modal-close" onClick={() => setCategoryManagerOpen(false)} aria-label="Close"><Icon name="x"/></button>
          <p className="section-label">HOUSEHOLD SETTINGS</p>
          <h2>Manage categories</h2>
          <p>Rename existing categories or add one for future statement imports.</p>
          <div className="editable-categories">
            {categoryItems.map((category, index) => <label key={`${index}-${category.color}`}>
              <span style={{ backgroundColor: category.color }}></span>
              <input value={category.name} aria-label={`Rename ${category.name}`} onChange={event => renameCategory(index, event.target.value)}/>
            </label>)}
          </div>
          <div className="add-category">
            <input value={newCategory} onChange={event => setNewCategory(event.target.value)} onKeyDown={event => event.key === 'Enter' && addCategory()} placeholder="New category name"/>
            <button className="btn primary" onClick={addCategory}>Add category</button>
          </div>
          <button className="btn secondary full" onClick={() => setCategoryManagerOpen(false)}>Done</button>
        </section>
      </div>}

      {liabilityModalOpen && <div className="modal-backdrop" onMouseDown={() => setLiabilityModalOpen(false)}>
        <section className="import-modal liability-modal" onMouseDown={event => event.stopPropagation()}>
          <button className="modal-close" onClick={() => setLiabilityModalOpen(false)} aria-label="Close"><Icon name="x"/></button>
          <p className="section-label">{editingLiability === null ? 'NEW LIABILITY ACCOUNT' : 'YEAR-END SNAPSHOT'}</p>
          <h2>{editingLiability === null ? 'Add a liability' : `Update ${liabilityForm.nickname}`}</h2>
          <p>Use the remaining principal from your lender statement—not the sum of future payments.</p>
          <div className="liability-form">
            <label><span>Account nickname</span><input value={liabilityForm.nickname} onChange={event => setLiabilityForm(form => ({ ...form, nickname: event.target.value }))} placeholder="e.g. Family Car Loan"/></label>
            <label><span>Liability type</span><select value={liabilityForm.type} onChange={event => setLiabilityForm(form => ({ ...form, type: event.target.value }))}><option>Mortgage</option><option>Auto loan</option><option>Student loan</option><option>Credit card</option><option>Other loan</option></select></label>
            <label className="wide"><span>Lender</span><input value={liabilityForm.lender} onChange={event => setLiabilityForm(form => ({ ...form, lender: event.target.value }))} placeholder="Lender name"/></label>
            <label><span>Remaining balance</span><div className="money-input"><b>$</b><input type="number" value={liabilityForm.balance} onChange={event => setLiabilityForm(form => ({ ...form, balance: event.target.value }))} placeholder="0.00"/></div></label>
            <label><span>Balance date</span><input type="date" value={liabilityForm.asOf} onChange={event => setLiabilityForm(form => ({ ...form, asOf: event.target.value }))}/></label>
            <label><span>Interest rate</span><div className="suffix-input"><input type="number" step="0.01" value={liabilityForm.rate} onChange={event => setLiabilityForm(form => ({ ...form, rate: event.target.value }))} placeholder="0.00"/><b>%</b></div></label>
            <label><span>Monthly payment</span><div className="money-input"><b>$</b><input value={liabilityForm.payment} onChange={event => setLiabilityForm(form => ({ ...form, payment: event.target.value }))} placeholder="0"/></div></label>
          </div>
          <div className="modal-actions"><button className="btn secondary" onClick={() => setLiabilityModalOpen(false)}>Cancel</button><button className="btn primary" onClick={saveLiability}>{editingLiability === null ? 'Add liability' : 'Save snapshot'}</button></div>
        </section>
      </div>}

      {dataEntryType && <div className="modal-backdrop" onMouseDown={() => setDataEntryType(null)}>
        <section className="import-modal data-entry-modal" onMouseDown={event => event.stopPropagation()}>
          <button className="modal-close" onClick={() => setDataEntryType(null)} aria-label="Close"><Icon name="x"/></button>
          <p className="section-label">NEW {dataEntryType.toUpperCase()} RECORD</p>
          <h2>{dataEntryType === 'asset' ? 'Add an asset balance' : dataEntryType === 'income' ? 'Add income or tax' : 'Add a realized gain'}</h2>
          <p>{dataEntryType === 'investment' ? 'Use your brokerage statement so cost basis and holding period are accurate.' : 'Enter the amount and effective date for this financial record.'}</p>
          <div className="liability-form">
            <label className="wide"><span>{dataEntryType === 'asset' ? 'Asset nickname' : dataEntryType === 'income' ? 'Source or description' : 'Security or asset sold'}</span><input placeholder={dataEntryType === 'asset' ? 'e.g. Primary Home' : dataEntryType === 'income' ? 'e.g. Employer salary' : 'e.g. VTI shares'}/></label>
            <label><span>Type</span><select>{dataEntryType === 'asset' ? <><option>Cash</option><option>Property</option><option>Retirement</option><option>Investment</option><option>Other asset</option></> : dataEntryType === 'income' ? <><option>Employment income</option><option>Interest</option><option>Dividend</option><option>Tax withholding</option><option>Estimated tax payment</option></> : <><option>Short-term gain</option><option>Long-term gain</option><option>Capital loss</option></>}</select></label>
            <label><span>{dataEntryType === 'investment' ? 'Sale proceeds' : 'Amount'}</span><div className="money-input"><b>$</b><input type="number" placeholder="0.00"/></div></label>
            {dataEntryType === 'investment' && <label><span>Cost basis</span><div className="money-input"><b>$</b><input type="number" placeholder="0.00"/></div></label>}
            {dataEntryType === 'income' && <label><span>Tax withheld</span><div className="money-input"><b>$</b><input type="number" placeholder="0.00"/></div></label>}
            <label><span>Effective date</span><input type="date" defaultValue="2025-12-31"/></label>
            <label className="wide"><span>Notes</span><input placeholder="Optional notes"/></label>
          </div>
          <div className="modal-actions"><button className="btn secondary" onClick={() => setDataEntryType(null)}>Cancel</button><button className="btn primary" onClick={() => setDataEntryType(null)}>Save record</button></div>
        </section>
      </div>}
    </div>
  )
}

export default App
