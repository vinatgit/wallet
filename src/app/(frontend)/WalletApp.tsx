'use client'

import ProfileMenu from './ProfileMenu'
import { EditAccountDialog, ProfileDialog } from './SettingsDialogs'
import CategoryRules from './CategoryRules'
import AccountCheck, { behindAccounts } from './AccountCheck'
import { BankDialog, ConnectedBanks, DuplicatesDialog, bankChecks, type BankTask } from './BankSync'
import { useBankSync } from './useBankSync'
import { accountFreshness, localToday } from '@/lib/account-freshness'
import CardValues from './CardValues'
import { MerchantPanel, TopMerchants } from './Merchants'
import MerchantGroups from './MerchantGroups'
import { merchantGrouping } from '@/lib/merchant-groups'
import { walletDesktop } from '@/lib/desktop-bridge'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { AccountData, StatementData, TransactionData, WalletData } from '@/lib/wallet-data'
import {
  createCategory,
  deleteCategory,
  renameCategory,
  categorizeTransactions,
  setReimbursed,
  moveOrSplit,
  moveStatement,
  undoStatement,
  setAccountClosed,
  type ActionResult,
} from './actions'
import Dropdown, { NO_CHOICE, type DropdownOption } from './Dropdown'
import ImportDialog from './ImportDialog'
import RecheckDialog from './RecheckDialog'
import PullToRefresh from './PullToRefresh'
import NetWorth from './NetWorth'
import TaxReturns, { TaxChart } from './TaxReturns'
import SimilarTransactionsDialog from './SimilarTransactionsDialog'
import ReimburseDialog from './ReimburseDialog'
import SplitDialog from './SplitDialog'
import RowMenu from './RowMenu'
import SpendingOverTime from './SpendingOverTime'
import { buildGrids, fastestGrowing } from '@/lib/spending-chart'
import { billsByYear, priceChanges, summarizeMerchants, topDriver, type MerchantFns } from '@/lib/merchants'
import { cardValues, cardVerdict } from '@/lib/card-value'
import { findSimilar, merchantKey, merchantLabel, type SimilarMatch } from '@/lib/similar'
import { countedRows, sharesOf, splitLabel, type MonthShare, type ShareRow } from '@/lib/month-split'
import { NON_SPENDING_CATEGORIES, applyChoice, canReimburse, choiceOf, isSpendingKind, reimbursedPart, spendValue } from '@/lib/categorize'
import { Icon, KIND_LABELS, formatDay } from './ui'
import { useMoney } from './money'
import { taxFormsFor } from '@/lib/tax-forms'

// ---------- Formatting and calculation helpers ----------

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fullMonthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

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

// ---------- App ----------

/** How long a confirmation (e.g. "Marked … as having no new activity.") stays before it goes away. */
const NOTICE_DISMISS_MS = 6000

export default function WalletApp({ data, userName, userEmail, version = null }: { data: WalletData; userName: string; userEmail: string; version?: string | null }) {
  const money = useMoney()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)
  const [showProfile, setShowProfile] = useState(false)
  const [showCategoryRules, setShowCategoryRules] = useState(false)
  const [editingAccount, setEditingAccount] = useState<AccountData | null>(null)
  // In the Mac app: the sign-in that just worked is saved for Touch ID, if you asked for that.
  useEffect(() => {
    void walletDesktop()?.touchId.commit()
  }, [])

  const categoriesById = useMemo(() => new Map(data.categories.map(category => [category.id, category])), [data.categories])
  const accountsById = useMemo(() => new Map(data.accounts.map(account => [account.id, account])), [data.accounts])
  const openAccounts = useMemo(() => data.accounts.filter(account => !account.closed), [data.accounts])
  const closedAccounts = useMemo(() => data.accounts.filter(account => account.closed), [data.accounts])
  /** Which accounts are out of date, or look unused (see src/lib/account-freshness.ts). */
  const today = localToday()
  const freshness = useMemo(() => accountFreshness(data.accounts, data.transactions, today), [data.accounts, data.transactions, today])
  /** Shown as a badge on the Accounts tab, so accounts that need a look aren't missed. */
  const accountsToCheck = behindAccounts(data.accounts, freshness).length + bankChecks(data.banks)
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
    // Years with transactions, and years a charge was moved or split into.
    const set = new Set([...data.transactions, ...countedRows(data.transactions, today.slice(0, 7))].map(t => yearOf(t.date)))
    if (!set.size) set.add(new Date().getFullYear())
    return [...set].sort((a, b) => a - b)
  }, [data.transactions, today])

  const [balanceRequest, setBalanceRequest] = useState(0)
  const [activeView, setActiveView] = useState<'overview' | 'transactions' | 'accounts' | 'networth'>('overview')
  const [year, setYear] = useState(() => (latestTransaction ? yearOf(latestTransaction.date) : new Date().getFullYear()))
  const [period, setPeriod] = useState<'all' | 'year' | 'month'>('year')
  const [selectedMonth, setSelectedMonth] = useState(() => (latestTransaction ? monthOf(latestTransaction.date) : new Date().getMonth()))
  // The selected year was picked from the data at first render. If the data has changed since
  // (e.g. the first import) and that year no longer has transactions, jump to the latest one.
  if (!years.includes(year)) {
    setYear(latestTransaction ? yearOf(latestTransaction.date) : years[years.length - 1])
    if (latestTransaction) setSelectedMonth(monthOf(latestTransaction.date))
  }
  // Empty means "all".
  const [categoryFilter, setCategoryFilter] = useState<string[]>([])
  // True when categoryFilter lists categories to leave out ("All except …") rather than the ones to show.
  const [categoryExcluded, setCategoryExcluded] = useState(false)
  const [accountFilter, setAccountFilter] = useState<string[]>([])
  // Merchant keys (see merchantKey). Empty means "all".
  const [merchantFilter, setMerchantFilter] = useState<string[]>([])
  const [merchantExcluded, setMerchantExcluded] = useState(false)
  const [reimbursedOnly, setReimbursedOnly] = useState(false)
  const [reimbursing, setReimbursing] = useState<TransactionData | null>(null)
  const [splitting, setSplitting] = useState<TransactionData | null>(null)
  const [search, setSearch] = useState('')
  const [transactionPage, setTransactionPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [bulkUndo, setBulkUndo] = useState<{ count: number; label: string; before: { id: number; choice: string; manual: boolean; reimbursed: number; countedIn: MonthShare[] }[] } | null>(null)
  const [overrides, setOverrides] = useState<Record<number, Pick<TransactionData, 'kind' | 'categoryId'>>>({})
  const [similarPrompt, setSimilarPrompt] = useState<{ source: TransactionData; choice: string; matches: SimilarMatch[] } | null>(null)

  // Import flow
  const [importOpen, setImportOpen] = useState(false)
  // Reading imported files again: all of them (statement null) or one.
  const [recheck, setRecheck] = useState<{ statement: StatementData | null } | null>(null)
  // Status messages don't linger: a confirmation fades after a few seconds (unless the pointer is on it),
  // and any message, errors included, goes away when you move to another page. The countdown waits
  // while the import dialog is open over the message (its last step can be a review of recurring charges).
  const [noticeHovered, setNoticeHovered] = useState(false)
  useEffect(() => {
    if (notice?.type !== 'ok' || noticeHovered || importOpen) return
    const timer = setTimeout(() => setNotice(null), NOTICE_DISMISS_MS)
    return () => clearTimeout(timer)
  }, [notice, noticeHovered, importOpen])
  // A new message (or none) starts unhovered, even if the old one vanished under the pointer.
  useEffect(() => setNoticeHovered(false), [notice])
  useEffect(() => setNotice(null), [activeView])

  /** The account to import into, when the import starts from an account that's behind. */
  const [importAccount, setImportAccount] = useState<number | null>(null)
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

  // Bank sync: only for dollars, as Plaid doesn't cover India.
  const canConnect = money.currency === 'USD'
  const [bankTask, setBankTask] = useState<BankTask | null>(null)
  const [duplicatesOpen, setDuplicatesOpen] = useState(false)
  const { syncing, syncNow } = useBankSync(data.banks, setNotice)
  const lastSync = data.banks.list.reduce((latest, bank) => (bank.syncedAt > latest ? bank.syncedAt : latest), '')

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
  // Merchants are filtered and added up by group (see src/lib/merchant-groups.ts): a group's id, or the merchant's own key.
  const grouping = useMemo(() => merchantGrouping(data.merchantGroups), [data.merchantGroups])
  const bankMerchantOf = (t: TransactionData) => merchantKey(t.merchant || t.description)
  const merchantOf = (t: TransactionData) => grouping.keyOf(bankMerchantOf(t))
  const merchantNameOf = (t: TransactionData) => grouping.nameOf(bankMerchantOf(t)) ?? merchantLabel(t.merchant || t.description)
  const matchesFilters = (t: TransactionData) =>
    (merchantFilter.length === 0 || merchantFilter.includes(merchantOf(t)) !== merchantExcluded) &&
    (!reimbursedOnly || reimbursedPart(t) > 0) &&
    (accountFilter.length === 0 || accountFilter.includes(String(t.accountId))) &&
    (categoryFilter.length === 0 || categoryFilter.some(filter => (filter === 'none' ? isSpendingKind(t.kind) && t.categoryId === null : choiceOf(t) === filter)) !== categoryExcluded)
  const inPeriod = (t: TransactionData) => period === 'all' || (yearOf(t.date) === year && (period === 'year' || monthOf(t.date) === selectedMonth))

  // With the Reimbursed filter on, the Overview adds up what was paid back instead of what you spent.
  const valueOf = reimbursedOnly ? reimbursedPart : spendValue
  const measure = reimbursedOnly ? 'reimbursed' : 'expenditure'
  // A moved or split charge counts in its chosen months, up to the current one.
  const counted = useMemo(() => countedRows(transactions, today.slice(0, 7)), [transactions, today])
  const filteredSpending = counted.filter(t => valueOf(t) !== 0 && matchesFilters(t))
  const chartRows = filteredSpending.map(t => ({ date: t.date, categoryId: t.categoryId, value: valueOf(t) }))
  const monthlyByYear = new Map<number, number[]>()
  for (const t of filteredSpending) {
    const months = monthlyByYear.get(yearOf(t.date)) ?? emptyMonths()
    months[monthOf(t.date)] += valueOf(t)
    monthlyByYear.set(yearOf(t.date), months)
  }
  const monthlyFor = (y: number) => monthlyByYear.get(y) ?? emptyMonths()
  const yearTotal = (y: number) => sum(monthlyFor(y))
  const monthly = monthlyFor(year)

  const periodSpending = filteredSpending.filter(inPeriod)
  const periodTotal = sum(periodSpending.map(valueOf))
  const priorTotal = period === 'year' ? yearTotal(year - 1) : selectedMonth === 0 ? monthlyFor(year - 1)[11] : monthly[selectedMonth - 1]
  // All time has nothing before it to compare with.
  const periodChange = period === 'all' ? null : percentChange(periodTotal, priorTotal)
  const monthsWithSpending = monthly.filter(value => value !== 0).length
  const monthsWithSpendingIn = (y: number) => monthlyFor(y).filter(value => value !== 0).length
  const allMonthsWithSpending = sum([...monthlyByYear.keys()].map(monthsWithSpendingIn))
  const firstSpending = filteredSpending.reduce<string>((min, t) => (!min || t.date < min ? t.date : min), '')
  // The latest year with transactions; a charge can also be split into a year that has none yet.
  const latestYear = latestTransaction ? yearOf(latestTransaction.date) : years[years.length - 1]
  // All time averages per year, over full calendar years only: a partial first or current year
  // would drag it down. The calendar year we're in is never full. With no full year yet, it estimates from the monthly average.
  const latestMonth = latestTransaction ? monthOf(latestTransaction.date) : 11
  const fullYears = firstSpending ? years.filter(y =>
    (y > yearOf(firstSpending) || monthOf(firstSpending) === 0) && (y < latestYear || (y === latestYear && latestMonth === 11)) && y < new Date().getFullYear()) : []
  const yearlyEstimated = fullYears.length === 0
  const yearlyAverage = yearlyEstimated ? (periodTotal / Math.max(1, allMonthsWithSpending)) * 12
    : sum(fullYears.map(yearTotal)) / fullYears.length
  const yearsLabel = fullYears.length === 0 ? 'estimated' : `based on ${fullYears.length === 1 ? fullYears[0]
    : `${fullYears[0]}–${fullYears[fullYears.length - 1]}`}`
  // The latest year against the same months of the year before.
  const latestSoFar = sum(monthlyFor(latestYear).slice(0, latestMonth + 1))
  const previousSameMonths = sum(monthlyFor(latestYear - 1).slice(0, latestMonth + 1))
  const sameMonthsLabel = latestMonth === 11 ? '' : latestMonth === 0 ? ', January' : `, Jan–${monthNames[latestMonth].slice(0, 3)}`
  const averageValue = period === 'all' ? yearlyAverage
    : period === 'year' ? periodTotal / Math.max(1, monthsWithSpending) : periodTotal / daysInMonth(year, selectedMonth)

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
  const changeYear = period === 'all' ? latestYear : year
  // A year still in progress is compared with the same months of the previous year.
  const lastMonthOf = (y: number) => {
    if (!latestTransaction || y < latestYear) return 11
    if (y === latestYear) return latestMonth
    // Only charges moved or split into this year so far.
    return Math.max(0, ...counted.filter(t => yearOf(t.date) === y).map(t => monthOf(t.date)))
  }
  const lastMonthOfYear = lastMonthOf(year)
  const lastMonthOfChangeYear = lastMonthOf(changeYear)
  const inPriorPeriod = (t: TransactionData) => period !== 'month'
    ? yearOf(t.date) === changeYear - 1 && monthOf(t.date) <= lastMonthOfChangeYear
    : yearOf(t.date) === priorMonth.year && monthOf(t.date) === priorMonth.month
  const priorLabel = period !== 'month'
    ? lastMonthOfChangeYear < 11 ? `Jan–${monthNames[lastMonthOfChangeYear]} ${changeYear - 1}` : String(changeYear - 1)
    : `${monthNames[priorMonth.month]}${priorMonth.year !== year ? ` ${priorMonth.year}` : ''}`
  const priorSpending = filteredSpending.filter(inPriorPeriod)
  const changeSpending = period === 'all' ? filteredSpending.filter(t => yearOf(t.date) === changeYear) : periodSpending
  const biggestChange = (() => {
    if (!priorSpending.length) return null
    const now = categoryTotalsFor(changeSpending)
    const before = categoryTotalsFor(priorSpending)
    let best: { id: number; name: string; change: number; now: number; before: number } | null = null
    for (const id of new Set([...now.keys(), ...before.keys()])) {
      const current = now.get(id) ?? 0
      const previous = before.get(id) ?? 0
      const change = current - previous
      if (Math.abs(change) >= 1 && (!best || Math.abs(change) > Math.abs(best.change))) {
        best = { id, name: categoryOf(id === -1 ? null : id).name, change, now: current, before: previous }
      }
    }
    return best
  })()

  // In All time: the category growing fastest per year (see fastestGrowing). Follows all filters.
  const growth = period === 'all' ? fastestGrowing(buildGrids(chartRows)) : null

  // Most frequent merchant among purchases in the period (follows all filters).
  const topMerchant = (() => {
    const merchants = new Map<string, { label: string; visits: number; total: number }>()
    for (const t of periodSpending) {
      if (t.kind !== 'expense' || t.direction !== 'debit') continue
      const key = merchantOf(t)
      if (!key) continue
      const entry = merchants.get(key) ?? { label: merchantNameOf(t), visits: 0, total: 0 }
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

  // ---------- Merchants ----------

  const merchantFns: MerchantFns<TransactionData> = { keyOf: merchantOf, nameOf: merchantNameOf, valueOf }
  // Every merchant you've spent with, biggest first, for the Merchant filter.
  const merchantOptions = useMemo(() => {
    const totals = new Map<string, { label: string; total: number }>()
    for (const t of transactions) {
      const value = spendValue(t)
      const key = merchantOf(t)
      if (value <= 0 || !key) continue
      const entry = totals.get(key) ?? { label: merchantNameOf(t), total: 0 }
      entry.total += value
      totals.set(key, entry)
    }
    return [...totals.entries()].sort((a, b) => b[1].total - a[1].total).map(([value, entry]) => ({ value, label: entry.label }))
  }, [transactions, grouping])
  // A merchant filtered out of existence (e.g. after undoing an import) drops out of the filter.
  const knownMerchants = new Set(merchantOptions.map(option => option.value))
  if (merchantFilter.some(key => !knownMerchants.has(key))) setMerchantFilter(merchantFilter.filter(key => knownMerchants.has(key)))
  // Spent, visits and average bill in the period; the change column compares the same periods as "Biggest change".
  const merchantSummaries = (() => {
    const current = summarizeMerchants(periodSpending, [], merchantFns)
    const change = new Map(summarizeMerchants(changeSpending, priorSpending, merchantFns).map(row => [row.key, row]))
    const rows = current.map(row => ({ ...row, now: change.get(row.key)?.total ?? 0, prior: change.get(row.key)?.prior ?? 0 }))
    // Merchants that disappeared still explain a drop.
    for (const row of change.values()) if (!current.some(item => item.key === row.key)) rows.push({ ...row, total: 0, visits: 0, now: row.total })
    return rows
  })()
  // One real category picked (not a kind like Transfers): Top merchants explains its change.
  const singleCategory = categoryFilter.length === 1 && !categoryExcluded && /^(\d+|none)$/.test(categoryFilter[0]) ? categoryFilter[0] : null
  // The merchant behind the biggest category change, e.g. "Mostly DoorDash +$900".
  const biggestDriver = biggestChange ? topDriver(changeSpending, priorSpending, biggestChange.id === -1 ? null : biggestChange.id, merchantFns) : null
  // One merchant picked: its own panel instead of the category breakdown.
  const oneMerchant = merchantFilter.length === 1 && !merchantExcluded ? (() => {
    const rows = filteredSpending.filter(t => valueOf(t) > 0).sort((a, b) => a.date.localeCompare(b.date))
    if (!rows.length) return null
    const charges = rows.map(t => ({ date: t.date, amount: valueOf(t) }))
    const inPeriodRows = rows.filter(inPeriod)
    const priorRows = rows.filter(inPriorPeriod)
    const average = (list: TransactionData[]) => (list.length ? sum(list.map(valueOf)) / list.length : 0)
    const cards = new Map<number, number>()
    for (const t of inPeriodRows) if (t.accountId !== null) cards.set(t.accountId, (cards.get(t.accountId) ?? 0) + valueOf(t))
    const usual = summarizeMerchants(rows, [], merchantFns)[0]
    return {
      label: merchantNameOf(rows[0]),
      // The bank names in a group, each with its own category: "Costco Whse · Groceries", "Costco Gas · Transport".
      names: (() => {
        const names = new Map<string, { key: string; label: string; value: number; category: { name: string; color: string } }>()
        for (const t of rows.filter(inPeriod)) {
          const key = bankMerchantOf(t)
          const entry = names.get(key) ?? { key, label: merchantLabel(t.merchant || t.description), value: 0, category: categoryOf(t.categoryId) }
          entry.value += valueOf(t)
          names.set(key, entry)
        }
        return [...names.values()].sort((a, b) => b.value - a.value)
      })(),
      bankKeys: [...new Set(rows.map(bankMerchantOf))],
      category: categoryOf(usual?.categoryId ?? null),
      // When it was paid, for a charge that was moved or split.
      first: rows.map(t => (t.original ?? t).date).sort()[0],
      last: rows.map(t => (t.original ?? t).date).sort()[rows.length - 1],
      visits: inPeriodRows.length,
      average: average(inPeriodRows),
      // Same months as the change comparison.
      changeVisits: (period === 'all' ? rows.filter(t => yearOf(t.date) === changeYear) : inPeriodRows).length,
      priorVisits: priorRows.length,
      priorAverage: average(priorRows),
      years: billsByYear(charges),
      priceChanges: priceChanges(charges),
      cards: [...cards.entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => {
        const account = accountsById.get(id)
        return { label: account ? accountLabel(account) : 'Unknown account', value }
      }),
    }
  })() : null

  // Merchant groups panel: closed (undefined), open (null), or open on one merchant's bank names.
  const [merchantGroupsFor, setMerchantGroupsFor] = useState<{ keys: string[]; name: string } | null | undefined>(undefined)

  /** From Top merchants: show one merchant, keeping the period and the other filters. */
  function showMerchant(key: string) {
    setMerchantFilter([key])
    setMerchantExcluded(false)
    setTransactionPage(1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // ---------- Transaction table ----------

  const query = search.trim().toLowerCase()
  const matchesSearch = (t: TransactionData) => {
    if (!query) return true
    const account = t.accountId !== null ? accountsById.get(t.accountId)?.nickname ?? '' : ''
    return `${t.description} ${t.merchant} ${t.notes} ${labelOf(t).name} ${account}`.toLowerCase().includes(query)
  }
  // A month lists its shares of moved and split charges. A year lists only the shares of charges
  // paid in another year: for the rest, the charge itself is there.
  const shareRows = counted.filter(t => t.original && (period === 'month' || !inPeriod(t.original)))
  const tableRows: ShareRow<TransactionData>[] = (shareRows.length ? [...transactions, ...shareRows].sort((a, b) => b.date.localeCompare(a.date)) : transactions)
    .filter(t => inPeriod(t) && matchesFilters(t) && matchesSearch(t))
  const tableReimbursed = reimbursedOnly ? sum(counted.filter(t => inPeriod(t) && matchesFilters(t) && matchesSearch(t)).map(reimbursedPart)) : 0
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil(tableRows.length / pageSize))
  const currentPage = Math.min(transactionPage, pageCount)
  const displayedTransactions = activeView === 'overview' ? tableRows.slice(0, 10) : tableRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const selecting = activeView === 'transactions'
  // A share follows its charge, so only charges can be selected.
  const selectableRows = displayedTransactions.filter(t => !t.original)
  const selectedRows = selecting ? selectableRows.filter(t => selectedIds.has(t.id)) : []
  const allSelected = selectedRows.length > 0 && selectedRows.length === selectableRows.length
  const pageKey = `${activeView}:${currentPage}`
  // Moving to another page or view starts a fresh selection.
  useEffect(() => { setSelectedIds(new Set()); setBulkUndo(null) }, [pageKey])
  const toggleSelected = (id: number) => setSelectedIds(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  /** Under a share's name: "$100 of $1,200 · paid Jan 15", or "Paid Dec 30, 2026" when all of it moved here. */
  const shareNote = (share: TransactionData, original: TransactionData) => {
    const otherYear = yearOf(share.date) !== yearOf(original.date)
    const paid = formatDay(original.date, otherYear ? undefined : { month: 'short', day: 'numeric' })
    const short = (amount: number) => (Number.isInteger(amount) ? money.whole : money.exact).format(amount)
    return share.amount === original.amount ? `Paid ${paid}` : `${short(share.amount)} of ${short(original.amount)} · paid ${paid}`
  }
  const periodLabel = period === 'all' ? 'All time' : period === 'year' ? String(year) : `${fullMonthNames[selectedMonth]} ${year}`

  function exportTransactions() {
    const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
    const lines = [['Date', 'Description', 'Kind', 'Category', 'Account', 'Direction', 'Amount', 'Reimbursed', 'Move/split'].join(',')]
    for (const t of tableRows) {
      const account = t.accountId !== null ? accountsById.get(t.accountId)?.nickname ?? '' : ''
      lines.push([t.date, t.merchant || t.description, KIND_LABELS[t.kind], labelOf(t).name, account, t.direction, t.amount.toFixed(2), reimbursedPart(t) ? reimbursedPart(t).toFixed(2) : '',
        t.original ? `Share of ${t.original.amount.toFixed(2)} paid ${t.original.date}` : sharesOf(t).length ? splitLabel(sharesOf(t), t.date) : ''].map(escape).join(','))
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `wallet-transactions-${periodLabel.replace(/\s+/g, '-').toLowerCase()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  // Does each card pay for itself? (src/lib/card-value.ts)
  const cards = useMemo(() => cardValues(data.accounts, data.transactions, data.categories, data.cardBenefits), [data.accounts, data.transactions, data.categories, data.cardBenefits])
  const cardsById = useMemo(() => new Map(cards.map(card => [card.accountId, card])), [cards])

  const renderAccountCard = (account: (typeof data.accounts)[number], index: number) => <article className={`account-card ${account.closed ? 'closed' : ''}`} key={account.id}>
    <div className="account-card-top"><span className="account-logo" style={{ backgroundColor: ACCOUNT_COLORS[index % ACCOUNT_COLORS.length] }}><Icon name={account.accountType === 'credit-card' ? 'card' : 'wallet'}/></span><button type="button" className="account-edit" onClick={() => setEditingAccount(account)} aria-label={`Edit ${account.nickname}`}>•••</button></div>
    <p>{account.institution}</p>
    <h3>{account.nickname}</h3>
    <span>{ACCOUNT_TYPE_LABELS[account.accountType]}{account.lastFour ? ` •• ${account.lastFour}` : ''}{account.closed ? ' · Closed' : ''}</span>
    {!account.closed && account.sync !== 'stopped' && freshness.byAccount.get(account.id)?.behind && <span className="account-flag behind">Behind</span>}
    {!account.closed && account.sync && <span className={`account-flag ${account.sync === 'on' ? 'synced' : 'broken'}`}>{account.sync === 'on' ? 'Synced by Plaid' : 'Sync stopped'}</span>}
    {!account.closed && freshness.byAccount.get(account.id)?.unused && <span className="account-flag unused">Unused</span>}
    <div className="account-stat"><span>{account.sync ? 'Transactions' : 'Imported transactions'}</span><strong>{account.transactionCount.toLocaleString('en-US')}</strong></div>
    {freshness.byAccount.get(account.id)?.coveredThrough && <div className="account-stat"><span>Data through</span><strong>{formatDay(freshness.byAccount.get(account.id)!.coveredThrough)}</strong></div>}
    {cardsById.has(account.id) && (() => {
      const verdict = cardVerdict(cardsById.get(account.id)!, amount => money.whole.format(amount))
      return <div className="account-stat card-stat"><span>Latest 12 months</span><strong className={`card-verdict-text ${verdict.tone}`}>{verdict.label}</strong></div>
    })()}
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
    setCategoryExcluded(false)
    setMerchantFilter([])
    setMerchantExcluded(false)
    setSearch('')
    setTransactionPage(1)
    setActiveView('transactions')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** From the Overview breakdown: open Transactions filtered to one category, same period and accounts. */
  function showCategoryTransactions(filter: string) {
    setCategoryFilter([filter])
    setCategoryExcluded(false)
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

  // ---------- Selecting rows to categorize together ----------
  // Selection is limited to the page on screen, so you can check every row before changing it.

  function setSelectedCategory(choice: string) {
    const rows = selectedRows
    if (!rows.length) return
    const before = rows.map(t => ({ id: t.id, choice: choiceOf(t), manual: t.manual, reimbursed: reimbursedPart(t), countedIn: sharesOf(t) }))
    setOverrides(current => {
      const next = { ...current }
      for (const t of rows) next[t.id] = applyChoice(t, choice)
      return next
    })
    setSelectedIds(new Set())
    setBulkUndo({ count: rows.length, label: labelOf(applyChoice(rows[0], choice)).name, before })
    act(async () => {
      const result = await categorizeTransactions(rows.map(t => t.id), choice)
      return result.ok ? { ok: true } : result
    })
  }

  function undoBulkCategory() {
    if (!bulkUndo) return
    const { before } = bulkUndo
    const byId = new Map(transactions.map(t => [t.id, t]))
    setOverrides(current => {
      const next = { ...current }
      for (const row of before) {
        const t = byId.get(row.id)
        if (t) next[row.id] = applyChoice(t, row.choice)
      }
      return next
    })
    setBulkUndo(null)
    // Rows go back as they were, including whether their category was your own choice.
    const groups = new Map<string, { choice: string; manual: boolean; ids: number[] }>()
    for (const row of before) {
      const key = `${row.choice}|${row.manual}`
      const group = groups.get(key) ?? { choice: row.choice, manual: row.manual, ids: [] }
      group.ids.push(row.id)
      groups.set(key, group)
    }
    act(async () => {
      for (const { choice, manual, ids } of groups.values()) {
        const result = await categorizeTransactions(ids, choice, manual)
        if (!result.ok) return result
      }
      // Making a row a transfer or income drops its reimbursement and its move/split, so put them back.
      for (const row of before.filter(row => row.reimbursed > 0)) {
        const result = await setReimbursed(row.id, row.reimbursed)
        if (!result.ok) return result
      }
      for (const row of before.filter(row => row.countedIn.length > 0)) {
        const result = await moveOrSplit(row.id, row.countedIn)
        if (!result.ok) return result
      }
      return { ok: true }
    })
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
    setMoveTarget(String(openAccounts.find(account => account.id !== statement.accountId && account.sync !== 'on')?.id ?? ''))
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

  function openImport(accountId?: number) {
    setImportAccount(accountId ?? null)
    setImportOpen(true)
  }

  function chooseDataFlow(type: 'statement' | 'bank' | 'networth' | 'tax') {
    setAddDataOpen(false)
    if (type === 'bank') {
      setActiveView('accounts')
      return setBankTask({ type: 'connect' })
    }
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
          <button className={`nav-item ${activeView === 'accounts' ? 'active' : ''}`} onClick={() => setActiveView('accounts')} title={accountsToCheck ? `${accountsToCheck} ${bankChecks(data.banks) ? 'thing' : 'account'}${accountsToCheck === 1 ? '' : 's'} to check` : undefined}><span className="nav-icon"><Icon name="wallet"/>{accountsToCheck > 0 && <span className="nav-badge" aria-hidden="true">{accountsToCheck}</span>}</span>Accounts</button>
          <button className={`nav-item ${activeView === 'networth' ? 'active' : ''}`} onClick={() => setActiveView('networth')}><Icon name="trend"/>Net worth</button>
        </nav>
        <div className="sidebar-bottom">
          <ProfileMenu name={userName} email={userEmail} onProfile={() => setShowProfile(true)} onCategoryRules={() => setShowCategoryRules(true)} onMerchantGroups={() => setMerchantGroupsFor(null)} version={version}/>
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

        {notice && <div key={notice.text} className={`wallet-notice ${notice.type}`} role="status" onMouseEnter={() => setNoticeHovered(true)} onMouseLeave={() => setNoticeHovered(false)}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss"><Icon name="x" size={16}/></button>
        </div>}

        {(activeView === 'overview' || activeView === 'transactions') && hasTransactions && <section className="filterbar">
          <div className="period-toggle" aria-label="Reporting period">
            <button className={period === 'all' ? 'active' : ''} onClick={() => { setPeriod('all'); setTransactionPage(1) }}>All</button>
            <button className={period === 'year' ? 'active' : ''} onClick={() => setPeriod('year')}>Year</button>
            <button className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>Month</button>
          </div>
          {period !== 'all' && <Dropdown
            ariaLabel="Year"
            icon={<Icon name="calendar"/>}
            options={[...years].reverse().map(y => ({ value: String(y), label: String(y) }))}
            value={String(year)}
            onChange={value => { setYear(Number(value)); setTransactionPage(1) }}
          />}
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
            excluded={categoryExcluded}
            onExcludedChange={setCategoryExcluded}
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
          <Dropdown
            multiple
            searchable
            ariaLabel="Filter by merchant"
            allLabel="All merchants"
            noun="merchants"
            options={merchantOptions}
            value={merchantFilter}
            onChange={value => { setMerchantFilter(value); setTransactionPage(1) }}
            excluded={merchantExcluded}
            onExcludedChange={setMerchantExcluded}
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
          <button className="btn primary" onClick={() => openImport()}><Icon name="upload"/>Import a statement</button>
        </section>}

        {activeView === 'overview' && hasTransactions && <>
        <section className="metric-grid">
          <article className="metric-card featured">
            <div className="metric-icon"><Icon name="wallet"/></div>
            <p>{period === 'all' ? `All-time ${measure}` : period === 'year' ? `${year} ${measure}` : `${monthNames[selectedMonth]} ${year} ${measure}`}</p><h2>{money.whole.format(periodTotal)}</h2>
            <div className={`delta ${periodChange === null ? 'neutral' : periodChange > 0 ? 'up' : 'down'}`}>
              {period === 'all' ? <>{firstSpending ? <>{monthNames[monthOf(firstSpending)]} {yearOf(firstSpending)} <span>first transaction</span></> : 'Nothing yet'}</>
                : periodChange === null ? <>No prior {period} data</> : <>{periodChange > 0 ? '↑' : '↓'} {Math.abs(periodChange).toFixed(1)}% <span>vs. prior {period}</span></>}
            </div>
          </article>
          <article className="metric-card">
            <div className="metric-icon"><Icon name="calendar"/></div>
            <p>{period === 'all' ? `Yearly average · ${yearsLabel}` : period === 'month' ? 'Daily average' : 'Monthly average'}</p><h2>{money.whole.format(averageValue)}</h2>
            <div className="delta neutral">{period === 'all' ? (years.length > 1
              ? <>{money.whole.format(latestSoFar)} <span>in {latestYear} vs {money.whole.format(previousSameMonths)} in {latestYear - 1}{sameMonthsLabel}</span></>
              : <>{allMonthsWithSpending} <span>month{allMonthsWithSpending === 1 ? '' : 's'} with {reimbursedOnly ? 'reimbursements' : 'spending'}</span></>)
              : period === 'year' ? <>{monthsWithSpending} <span>month{monthsWithSpending === 1 ? '' : 's'} with {reimbursedOnly ? 'reimbursements' : 'spending'}</span></> : <>{daysInMonth(year, selectedMonth)} <span>days</span></>}</div>
          </article>
          {oneMerchant ? <article className="metric-card">
            <div className="metric-icon"><Icon name="calendar"/></div>
            <p>Visits</p><h2>{oneMerchant.visits}</h2>
            <div className="delta neutral">{period === 'all'
              ? <>{oneMerchant.changeVisits} <span>in {changeYear} vs {oneMerchant.priorVisits} in {priorLabel}</span></>
              : <>{oneMerchant.priorVisits} <span>in {priorLabel}</span></>}</div>
          </article> : period === 'all' ? <article className="metric-card">
            <div className="metric-icon"><Icon name="trend"/></div>
            <p>Fastest-growing category</p>
            <h2 className="wallet-metric-name" title={growth ? categoryOf(growth.id === -1 ? null : growth.id).name : undefined}>{growth ? categoryOf(growth.id === -1 ? null : growth.id).name : '—'}</h2>
            <div className={`delta ${growth ? '' : 'neutral'}`}>{growth
              ? <>↑ {growth.growth.toFixed(0)}%/yr <span>{growth.from}–{growth.to}</span></>
              : years.length > 1 ? <>No category grew</> : <>Needs two years of data</>}</div>
          </article> : <article className="metric-card">
            <div className="metric-icon"><Icon name="trend"/></div>
            <p>Biggest change vs. {priorLabel}</p>
            <h2 className="wallet-metric-name" title={biggestChange?.name}>{biggestChange?.name ?? '—'}</h2>
            <div className={`delta ${biggestChange && biggestChange.change < 0 ? 'wallet-delta-down' : biggestChange ? '' : 'neutral'}`}>{biggestChange
              ? <>{biggestChange.change > 0 ? '↑' : '↓'} {money.whole.format(Math.abs(biggestChange.change))} <span>{money.whole.format(biggestChange.before)} → {money.whole.format(biggestChange.now)}</span></>
              : <>No {period === 'month' ? 'prior month' : 'prior year'} data</>}</div>
            {biggestChange && biggestDriver && Math.sign(biggestDriver.total - biggestDriver.prior) === Math.sign(biggestChange.change) && <div className="wallet-metric-driver">
              Mostly <strong>{biggestDriver.label}</strong> {biggestDriver.total > biggestDriver.prior ? '+' : '−'}{money.whole.format(Math.abs(biggestDriver.total - biggestDriver.prior))}
            </div>}
          </article>}
          {oneMerchant ? <article className="metric-card">
            <div className="metric-icon"><Icon name="receipt"/></div>
            <p>Average bill</p><h2>{money.exact.format(oneMerchant.average)}</h2>
            <div className={`delta ${period === 'all' || !oneMerchant.priorAverage ? 'neutral' : oneMerchant.average > oneMerchant.priorAverage ? '' : 'wallet-delta-down'}`}>{period === 'all' || !oneMerchant.priorAverage
              ? <>{oneMerchant.years.slice(-3).map(year => money.whole.format(year.average)).join(' → ')} <span>{oneMerchant.years.length > 1 ? 'by year' : `${oneMerchant.visits} visit${oneMerchant.visits === 1 ? '' : 's'}`}</span></>
              : <>{oneMerchant.average > oneMerchant.priorAverage ? '↑' : '↓'} {Math.abs(percentChange(oneMerchant.average, oneMerchant.priorAverage) ?? 0).toFixed(0)}% <span>vs {money.exact.format(oneMerchant.priorAverage)} in {priorLabel}</span></>}</div>
          </article> : <article className="metric-card">
            <div className="metric-icon"><Icon name="receipt"/></div>
            <p>Most frequent merchant</p><h2 className="wallet-metric-name" title={topMerchant?.label}>{topMerchant?.label ?? '—'}</h2>
            <div className="delta neutral">{topMerchant
              ? <>{topMerchant.visits} visit{topMerchant.visits === 1 ? '' : 's'} <span>{money.whole.format(topMerchant.total)}</span></>
              : 'No purchases'}</div>
          </article>}
        </section>

        <section className="dashboard-grid">
          <SpendingOverTime
            rows={chartRows}
            years={years}
            year={year}
            selectedMonth={selectedMonth}
            period={period}
            lastMonthOfYear={lastMonthOfYear}
            reimbursed={reimbursedOnly}
            categoryOf={categoryOf}
            latestDate={latestTransaction?.date ?? ''}
            onOpenYear={y => { setYear(y); setPeriod('year'); setTransactionPage(1) }}
            onOpenMonth={month => { setSelectedMonth(month); setPeriod('month'); setTransactionPage(1) }}
            onShowCategory={id => showCategoryTransactions(id === -1 ? 'none' : String(id))}
          />

          {oneMerchant ? <MerchantPanel merchant={oneMerchant} periodLabel={periodLabel} onEditGroup={() => setMerchantGroupsFor({ keys: oneMerchant.bankKeys, name: oneMerchant.label })}/> : <article className="panel category-panel">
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
                <div className="category-meta"><span>{c.name}</span><strong>{money.whole.format(c.value)}</strong></div>
                <div className="category-track"><span style={{ width: `${periodTotal > 0 ? Math.min(100, (c.value / periodTotal) * 100) : 0}%`, backgroundColor: c.color }}></span></div>
                <small>{periodTotal > 0 ? Math.round((c.value / periodTotal) * 100) : 0}%</small>
              </button>)}
            </div>
          </article>}
        </section>

        {!oneMerchant && <TopMerchants
          key={singleCategory ?? 'all'}
          rows={merchantSummaries}
          title={periodLabel}
          compareLabel={period === 'all' ? `${changeYear} vs ${priorLabel}` : `vs ${priorLabel}`}
          canCompare={priorSpending.length > 0}
          category={singleCategory === null ? null : categoryOf(singleCategory === 'none' ? null : Number(singleCategory))}
          reimbursed={reimbursedOnly}
          categoryOf={categoryOf}
          onShow={showMerchant}
        />}
        </>}

        {(activeView === 'overview' || activeView === 'transactions') && hasTransactions && <section className="panel transaction-panel" id="transactions">
          <div className="transaction-header">
            <div><p className="section-label">{activeView === 'overview' ? `RECENT ACTIVITY · ${periodLabel.toUpperCase()}` : periodLabel.toUpperCase()}</p><h3>{activeView === 'overview' ? 'Recent transactions' : 'Transactions'}</h3></div>
            {activeView === 'transactions' && <label className="search"><Icon name="search"/><input value={search} onChange={e => { setSearch(e.target.value); setTransactionPage(1) }} placeholder="Search transactions"/></label>}
          </div>
          {selecting && (selectedRows.length > 0 || bulkUndo) && <div className="bulk-bar" role="region" aria-label="Selected transactions">
            {selectedRows.length > 0 ? <>
              <strong>{selectedRows.length} selected</strong>
              <Dropdown
                ariaLabel="Set category for selected"
                options={categoryOptions}
                placeholder="Set category"
                value={NO_CHOICE}
                onChange={setSelectedCategory}
              />
              <button type="button" className="text-button" onClick={() => setSelectedIds(new Set())}>Clear</button>
            </> : bulkUndo && <>
              <span>Set {bulkUndo.count} transaction{bulkUndo.count === 1 ? '' : 's'} to <strong>{bulkUndo.label}</strong>.</span>
              <button type="button" className="text-button" onClick={undoBulkCategory} disabled={pending}>Undo</button>
              <button type="button" className="bulk-dismiss" onClick={() => setBulkUndo(null)} aria-label="Dismiss"><Icon name="x" size={14}/></button>
            </>}
          </div>}
          <div className="table-wrap">
            <table>
              <thead><tr>{selecting && <th className="select-cell"><input
                type="checkbox"
                aria-label="Select all on this page"
                checked={allSelected}
                ref={el => { if (el) el.indeterminate = selectedRows.length > 0 && !allSelected }}
                onChange={() => setSelectedIds(allSelected ? new Set() : new Set(selectableRows.map(t => t.id)))}
                disabled={selectableRows.length === 0}
              /></th>}<th>Date</th><th>Description</th><th>Category</th><th>Account</th><th className="amount">Amount</th></tr></thead>
              <tbody>
                {displayedTransactions.length === 0 && <tr><td colSpan={selecting ? 6 : 5} className="wallet-muted">No transactions match these filters.</td></tr>}
                {displayedTransactions.map(t => {
                  const category = labelOf(t)
                  const account = t.accountId !== null ? accountsById.get(t.accountId) : undefined
                  return <tr key={t.original ? `${t.id}-${t.date}` : t.id} className={selectedIds.has(t.id) && selecting && !t.original ? 'selected' : undefined}>
                    {selecting && <td className="select-cell">{!t.original && <input
                      type="checkbox"
                      aria-label={`Select ${t.merchant || t.description} on ${formatDay(t.date)}`}
                      checked={selectedIds.has(t.id)}
                      onChange={() => toggleSelected(t.id)}
                    />}</td>}
                    <td>{formatDay(t.date)}</td>
                    <td><strong>{t.merchant || t.description}</strong><span>{t.original ? shareNote(t, t.original) : t.notes || (t.merchant ? t.description : KIND_LABELS[t.kind])}</span></td>
                    <td>
                      <Dropdown
                        variant="pill"
                        color={category.color}
                        ariaLabel={`Category for ${t.merchant || t.description}`}
                        options={categoryOptions}
                        value={choiceOf(t)}
                        onChange={value => changeCategory(t.original ?? t, value)}
                      />
                    </td>
                    <td><strong>{account?.nickname ?? '—'}</strong><span>{account ? `${ACCOUNT_TYPE_LABELS[account.accountType]}${account.lastFour ? ` •• ${account.lastFour}` : ''}` : ''}</span></td>
                    <td className={`amount ${t.direction === 'credit' ? 'wallet-credit' : ''}`}>
                      {(() => {
                        const reimbursed = reimbursedPart(t)
                        const shares = sharesOf(t)
                        const amount = <div className="amount-figures">
                          <div className="amount-line">
                            {reimbursed > 0 && <s className="amount-original">{money.exact.format(t.amount)}</s>}
                            <strong className={shares.length ? 'amount-elsewhere' : undefined}>{t.direction === 'credit' ? '+' : ''}{money.exact.format(t.amount - reimbursed)}</strong>
                          </div>
                          {reimbursed > 0 && <span className="reimbursed-tag">Reimbursed {money.exact.format(reimbursed)}</span>}
                          {shares.length > 0 && <span className="reimbursed-tag split-tag" title="Counts in these months instead of the month it was paid">{splitLabel(shares, t.date)}</span>}
                        </div>
                        // Rows without the ••• button keep its space, so every amount lines up.
                        if (!canReimburse(t)) return <div className="amount-cell">{amount}<span className="row-more-space" aria-hidden="true"/></div>
                        return <div className="amount-cell">
                          {amount}
                          <RowMenu
                            label={`More for ${t.merchant || t.description}`}
                            active={reimbursed > 0 || shares.length > 0 || Boolean(t.original)}
                            items={[
                              { label: reimbursedPart(t.original ?? t) > 0 ? 'Edit reimbursement' : 'Mark as reimbursed', onSelect: () => setReimbursing(t.original ?? t) },
                              { label: 'Move/split charge', onSelect: () => setSplitting(t.original ?? t) },
                            ]}
                          />
                        </div>
                      })()}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
          <div className="table-footer">
            <span>{reimbursedOnly && <><strong className="reimbursed-total">{money.exact.format(tableReimbursed)} reimbursed</strong> · </>}{activeView === 'overview'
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
            <article className="account-total"><p className="section-label">ACCOUNTS</p><h2>{openAccounts.length} open account{openAccounts.length === 1 ? '' : 's'}</h2><span>{[lastSync && `Last sync ${formatDay(localToday(new Date(lastSync)))}`, data.statements[0] && `Last import ${formatDay(data.statements[0].createdAt.slice(0, 10))}`].filter(Boolean).join(' · ') || `Accounts are created when you import a statement${canConnect ? ' or connect a bank' : ''}`}{closedAccounts.length ? ` · ${closedAccounts.length} closed` : ''}</span></article>
            <div className="accounts-summary-actions">
              <button className={`btn ${canConnect ? 'secondary' : 'primary'}`} onClick={() => openImport()}><Icon name="upload"/>Import a statement</button>
              {canConnect && <button className="btn primary" onClick={() => setBankTask({ type: 'connect' })}><Icon name="link"/>Connect a bank</button>}
            </div>
          </div>
          <AccountCheck accounts={data.accounts} report={freshness} banks={data.banks} act={act} pending={pending} onImport={openImport} onTask={setBankTask} onSync={syncNow} onReview={() => setDuplicatesOpen(true)}/>
          <ConnectedBanks banks={data.banks} accounts={data.accounts} syncing={syncing} onSync={syncNow} onTask={setBankTask} act={act} pending={pending}/>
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
          {data.accounts.length > 0 && <CardValues values={cards} accounts={data.accounts} categories={data.categories} act={act} pending={pending}/>}
          <section className="panel import-history">
            <div className="panel-heading"><div><p className="section-label">DATA SOURCES</p><h3>Recent imports</h3></div>{data.statements.some(statement => statement.status === 'imported') && <button className="text-button" onClick={() => setRecheck({ statement: null })}>Re-check past imports</button>}</div>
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
                  {statement.status === 'imported' && <button className="text-button" onClick={() => setRecheck({ statement })}>Re-check</button>}
                  {openAccounts.some(item => item.id !== statement.accountId && item.sync !== 'on') && <button className="text-button" onClick={() => openImportAction(statement, 'move')}>Move</button>}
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
            firstYear={data.transactions.length ? yearOf(data.transactions[data.transactions.length - 1].date) : years[0]}
            pending={pending}
            act={act}
            balanceRequest={balanceRequest}
            onBalanceRequestHandled={() => setBalanceRequest(0)}
            sideChart={data.taxReturns.length ? <TaxChart taxReturns={data.taxReturns}/> : null}
            taxReturns={data.taxReturns}
            transactions={data.transactions}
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
            {canConnect && <button onClick={() => chooseDataFlow('bank')}><span><Icon name="link"/></span><div><strong>Connect a bank</strong><small>New transactions come in by themselves, through your own Plaid account</small></div><b>→</b></button>}
            <button onClick={() => chooseDataFlow('networth')}><span><Icon name="wallet"/></span><div><strong>Account balances</strong><small>Bank, investment and loan balances for net worth</small></div><b>→</b></button>
            <button onClick={() => chooseDataFlow('tax')}><span><Icon name="receipt"/></span><div><strong>Tax return details</strong><small>{taxFormsFor(money.currency).cardSummary}</small></div><b>→</b></button>
          </div>
        </section>
      </div>}

      {reimbursing && <ReimburseDialog transaction={reimbursing} onClose={() => setReimbursing(null)} act={act} pending={pending}/>}
      {splitting && <SplitDialog transaction={splitting} onClose={() => setSplitting(null)} act={act} pending={pending}/>}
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
                    options={openAccounts.filter(account => account.id !== statement.accountId && account.sync !== 'on').map(account => ({ value: String(account.id), label: account.lastFour ? `${account.nickname} •• ${account.lastFour}` : account.nickname }))}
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

      {recheck && <RecheckDialog
        statement={recheck.statement}
        accounts={data.accounts}
        categories={data.categories}
        platformLimit={data.settings.platformLimit}
        onClose={() => setRecheck(null)}
        onFinished={message => setNotice({ type: 'ok', text: message })}
      />}

      {bankTask && <BankDialog task={bankTask} banks={data.banks} accounts={data.accounts} transactions={data.transactions} onClose={() => setBankTask(null)} onSync={syncNow}/>}
      {duplicatesOpen && data.banks.held.length > 0 && <DuplicatesDialog held={data.banks.held} accounts={data.accounts} act={act} pending={pending} onClose={() => setDuplicatesOpen(false)}/>}

      {importOpen && <ImportDialog
        accounts={openAccounts}
        initialAccountId={importAccount}
        categories={data.categories}
        transactions={data.transactions}
        platformLimit={data.settings.platformLimit}
        ruleEdits={data.ruleEdits}
        statusLabels={data.statusLabels}
        leftOutRows={data.leftOutRows}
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
      {merchantGroupsFor !== undefined && <MerchantGroups
        transactions={transactions}
        edits={data.merchantGroups}
        keptSeparate={data.keptSeparate}
        focus={merchantGroupsFor}
        notice={notice}
        act={act}
        pending={pending}
        onClose={() => { setMerchantGroupsFor(undefined); setNotice(null) }}
      />}
      {showCategoryRules && <CategoryRules platformLimit={data.settings.platformLimit} ruleEdits={data.ruleEdits} statusLabels={data.statusLabels} transactions={data.transactions} categories={data.categories} accounts={data.accounts} notice={notice} act={act} pending={pending} onClose={() => { setShowCategoryRules(false); setNotice(null) }}/>}
      {editingAccount && <EditAccountDialog account={editingAccount} onClose={() => setEditingAccount(null)} act={act} pending={pending}/>}
    </div>
  )
}
