'use client'

import { Fragment, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { holderNamesFromText, parseStatementCSV, rowKey, type ParsedTransaction, type SkippedRow, type StatementPreview } from '@/lib/statement-import'
import { likelyAccounts } from '@/lib/account-match'
import { NON_SPENDING_CATEGORIES, applyChoice, choiceOf, isSpendingKind } from '@/lib/categorize'
import { editsByKey, learnFromHistory, resolveImportRow, type LearnedSource, type RuleEdit } from '@/lib/learning'
import type { AccountData, CategoryData, TransactionData } from '@/lib/wallet-data'
import { pairDuplicates } from '@/lib/duplicates'
import { merchantKey } from '@/lib/similar'
import type { RecurringReview } from '@/lib/recurring'
import { countGroups, explainSkipped, statusEvidence, type NotImported } from '@/lib/import-reasons'
import { isLoneReversal } from '@/lib/reversed'
import { labelsByKey, skipReason, statusKey, statusName, statusSource, type StatusLabel, type StatusLabelData } from '@/lib/status-labels'
import { importStatement, saveStatusLabel } from './actions'
import ChargeReview from './ChargeReview'
import Dropdown, { NO_CHOICE, type DropdownOption } from './Dropdown'
import { Icon, KIND_LABELS, formatDay } from './ui'
import { useMoney } from './money'

type RowFilter = 'all' | ParsedTransaction['kind'] | 'uncategorized' | 'status' | 'not-importing' | 'duplicate'

const MAX_SIZE = 10 * 1024 * 1024

export const UNCATEGORIZED_COLOR = '#a9b2b5'

/** Why a row has the category it has, shown beside it. The first three were filled in from your past choices. */
export const hintFor = (source: LearnedSource, limit: string): { label: string; title: string; filled: boolean } => ({
  pinned: { label: '↺ your rule', title: 'A rule you set in Category rules', filled: true },
  off: { label: 'rule turned off', title: 'You turned this rule off in Category rules, so it is left for you', filled: false },
  amount: { label: '↺ same amount', title: 'You chose this for the same merchant and amount before', filled: true },
  merchant: { label: '↺ your choice', title: 'You usually choose this category for this merchant', filled: true },
  account: { label: '↺ usual for this account', title: 'Nearly all your choices for this account are this category, and nothing more specific applies', filled: true },
  bank: { label: '↺ bank label', title: "You usually move rows with this bank category into this category", filled: true },
  mixed: { label: 'mixed past choices', title: 'Your past choices for this differ, so it is left for you', filled: false },
  large: { label: `over ${limit}`, title: `Payments through apps like Venmo above ${limit} are left for you. You can change the amount under Category rules.`, filled: false },
}[source])

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
const accountLabel = (account: AccountData) => `${account.nickname}${account.lastFour ? ` •• ${account.lastFour}` : ''}`

export default function ImportDialog({
  accounts,
  initialAccountId = null,
  categories,
  transactions,
  platformLimit,
  ruleEdits,
  statusLabels,
  leftOutRows,
  holderName,
  onClose,
  onFinished,
}: {
  accounts: AccountData[]
  /** The account you asked to import into. Without it, you choose one here. */
  initialAccountId?: number | null
  categories: CategoryData[]
  transactions: TransactionData[]
  /** Venmo-style payments above this amount are left uncategorized. */
  platformLimit: number
  /** The category rules you set yourself. */
  ruleEdits: RuleEdit[]
  /** What you said banks' unfamiliar statuses mean. */
  statusLabels: StatusLabelData[]
  /** Rows you left out of earlier imports ("<account id>|<rowKey>"); they start left out here too. */
  leftOutRows: string[]
  /** The signed-in user's name, to recognize Zelle transfers to yourself. */
  holderName: string
  onClose: () => void
  onFinished: (message: string) => void
}) {
  const money = useMoney()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<StatementPreview | null>(null)
  const [rows, setRows] = useState<ParsedTransaction[]>([])
  const [skipped, setSkipped] = useState<SkippedRow[]>([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<RowFilter>('all')
  // Categories you pick here, by the row's position in the file. They are saved as your own choices.
  const [picked, setPicked] = useState<Record<number, string>>({})
  // Rows you left out or put back, by position in the file.
  const [leftOut, setLeftOut] = useState<Record<number, boolean>>({})
  // Statuses you labelled just now, on top of the saved ones (null: taken back).
  const [newLabels, setNewLabels] = useState<Record<string, StatusLabel | null>>({})
  // Rows ticked to categorize together, and the last change, so it can be undone. Both by position in the file.
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [undo, setUndo] = useState<{ count: number; label: string; before: { picked: Record<number, string>; leftOut: Record<number, boolean> } } | null>(null)
  // Never guessed: '' until you choose. With no accounts yet, a new one is the only choice.
  const startAccount = accounts.some(item => item.id === initialAccountId && item.sync !== 'on') ? String(initialAccountId) : accounts.length ? '' : 'new'
  const [account, setAccount] = useState(startAccount)
  // After the import: recurring charges to look at, shown in place of the form.
  const [review, setReview] = useState<RecurringReview | null>(null)
  const [newAccount, setNewAccount] = useState({ nickname: '', institution: '', accountType: 'credit-card', lastFour: '' })

  async function chooseFile(chosen?: File) {
    if (!chosen) return
    setError('')
    setFile(null)
    setPreview(null)
    setRows([])
    setSkipped([])
    setFilter('all')
    setPicked({})
    setLeftOut({})
    setSelected(new Set())
    setUndo(null)
    // Another file may be for another account.
    setAccount(startAccount)
    if (!chosen.name.toLowerCase().endsWith('.csv')) {
      setError('Please choose a CSV file.')
      return
    }
    if (chosen.size > MAX_SIZE) {
      setError('The CSV must be smaller than 10 MB.')
      return
    }
    try {
      // Same names the server uses, so the preview matches what will be saved.
      const holderNames = [holderName, ...holderNamesFromText(transactions.map(t => t.description))].filter(Boolean)
      const parsed = parseStatementCSV(await chosen.text(), chosen.name, { holderNames })
      setFile(chosen)
      setPreview(parsed.preview)
      setRows(parsed.transactions)
      setSkipped(parsed.skipped)
      setNewAccount(current => ({ ...current, accountType: parsed.preview.accountType === 'Bank account' ? 'checking' : 'credit-card' }))
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'The statement could not be read.')
    }
  }

  // The same rules the server applies on import, so the preview shows what will actually be saved.
  const rules = useMemo(() => learnFromHistory(transactions), [transactions])
  const edits = useMemo(() => editsByKey(ruleEdits), [ruleEdits])
  const categoryIds = useMemo(() => new Map(categories.map(category => [category.name.trim().toLowerCase(), category.id])), [categories])
  const categoryOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'Uncategorized', color: UNCATEGORIZED_COLOR },
    ...categories.map(category => ({ value: String(category.id), label: category.name, color: category.color })),
    ...NON_SPENDING_CATEGORIES.map(item => ({ value: item.value, label: item.name, color: item.color, group: 'Not spending' })),
  ], [categories])
  const colorOf = (choice: string) => categoryOptions.find(option => option.value === choice)?.color ?? UNCATEGORIZED_COLOR

  const source = preview ? statusSource(preview) : ''
  const labels = useMemo(() => {
    const merged = labelsByKey(statusLabels)
    for (const [key, label] of Object.entries(newLabels)) {
      if (label) merged.set(key, label)
      else merged.delete(key)
    }
    return merged
  }, [statusLabels, newLabels])

  // Mirrors the server's duplicate check: same account, date, direction, amount and description,
  // numbered so repeated identical rows (two coffees on one day) are counted individually.
  const annotated = useMemo(() => {
    const existing = new Map<string, number>()
    if (account && account !== 'new') {
      for (const t of transactions) {
        if (String(t.accountId) !== account) continue
        const key = rowKey(t)
        existing.set(key, (existing.get(key) ?? 0) + 1)
      }
    }
    // Rows a bank sync already brought in, worded differently (see src/lib/duplicates.ts). They start left out.
    const numbered = new Map<string, number>()
    const fresh = rows.flatMap((row, index) => {
      const key = rowKey(row)
      const occurrence = (numbered.get(key) ?? 0) + 1
      numbered.set(key, occurrence)
      return occurrence > (existing.get(key) ?? 0) ? [index] : []
    })
    const unmatched = new Map(numbered)
    const synced = transactions.filter(t => {
      if (!t.fromPlaid || String(t.accountId) !== account) return false
      const left = unmatched.get(rowKey(t)) ?? 0
      if (left > 0) unmatched.set(rowKey(t), left - 1)
      return left <= 0
    })
    const pairs = pairDuplicates(fresh.map(index => ({ ...rows[index], dates: [rows[index].date] })), synced.map(t => ({ ...t, dates: [t.date] })))
    const syncedMatch = new Map([...pairs].map(([position, match]) => [fresh[position], synced[match.index]]))
    const seen = new Map<string, number>()
    const earlier = new Set(leftOutRows)
    return rows.map((row, index) => {
      const key = rowKey(row)
      const label = row.unknownStatus ? labels.get(statusKey(source, row.unknownStatus)) : undefined
      const statusSkipped = label === 'skip'
      const occurrence = (seen.get(key) ?? 0) + 1
      const duplicate = !statusSkipped && occurrence <= (existing.get(key) ?? 0)
      const out = !statusSkipped && !duplicate && (leftOut[index] ?? (isLoneReversal(row) || syncedMatch.has(index) || earlier.has(`${account}|${key}`)))
      // Rows that won't be imported don't count towards repeats, as on the server.
      if (!statusSkipped && !out) seen.set(key, occurrence)
      const suggested = resolveImportRow({ ...row, accountId: account && account !== 'new' ? Number(account) : null }, rules, { categoryIds, platformLimit, edits })
      // A category you pick here replaces whatever the app would have filled in.
      const choice = picked[index]
      const resolved = choice === undefined ? suggested : { ...applyChoice(row, choice), source: null, bankLabel: suggested.bankLabel }
      return { row, index, duplicate, syncedMatch: syncedMatch.get(index), statusSkipped, out, adding: !duplicate && !statusSkipped && !out, unlabelled: Boolean(row.unknownStatus) && !label, resolved, choice: choiceOf(resolved), hint: resolved.source ? hintFor(resolved.source, money.whole.format(platformLimit)) : null }
    })
  }, [rows, account, transactions, rules, categoryIds, platformLimit, edits, picked, money, leftOut, leftOutRows, labels, source])

  const summary = useMemo(() => {
    const byKind = { expense: 0, refund: 0, fee: 0, transfer: 0, income: 0 }
    let spending = 0
    let duplicateCount = 0
    let learnedCount = 0
    let uncategorizedCount = 0
    let statusCount = 0
    let newCount = 0
    for (const { row, duplicate, adding, unlabelled, resolved, choice, hint } of annotated) {
      if (duplicate) duplicateCount += 1
      if (!adding) continue
      newCount += 1
      byKind[resolved.kind] += 1
      if (hint?.filled) learnedCount += 1
      if (choice === '') uncategorizedCount += 1
      if (unlabelled) statusCount += 1
      if (isSpendingKind(resolved.kind)) spending += row.direction === 'debit' ? row.amount : -row.amount
    }
    return { byKind, spending, duplicateCount, learnedCount, uncategorizedCount, statusCount, newCount }
  }, [annotated])

  const visibleRows = useMemo(() => {
    if (filter === 'all') return annotated
    if (filter === 'not-importing') return []
    if (filter === 'duplicate') return annotated.filter(item => item.duplicate)
    if (filter === 'status') return annotated.filter(item => item.adding && item.unlabelled)
    if (filter !== 'uncategorized') return annotated.filter(item => item.adding && item.resolved.kind === filter)
    // A merchant's rows sit together, so they can be ticked in one go.
    return annotated
      .filter(item => item.adding && item.choice === '')
      .map(item => ({ item, merchant: merchantKey(item.row.description) }))
      .sort((a, b) => a.merchant.localeCompare(b.merchant) || a.item.row.date.localeCompare(b.item.row.date))
      .map(({ item }) => item)
  }, [annotated, filter])
  // Only rows on screen that will be imported can be changed.
  const selectable = visibleRows.filter(item => !item.duplicate && !item.statusSkipped).map(item => item.index)
  const selectedRows = selectable.filter(index => selected.has(index))
  // The file's unfamiliar statuses, with how many rows have each and what you said about it.
  const statuses = useMemo(() => {
    const found = new Map<string, { status: string; count: number }>()
    for (const { row, duplicate } of annotated) {
      if (!row.unknownStatus || duplicate) continue
      const key = statusKey(source, row.unknownStatus)
      found.set(key, { status: row.unknownStatus, count: (found.get(key)?.count ?? 0) + 1 })
    }
    return [...found].map(([key, item]) => ({ key, ...item, label: labels.get(key) }))
  }, [annotated, labels, source])
  /** Why a row Wallet could read isn't imported. */
  function whyNot({ row, index, statusSkipped, syncedMatch }: Pick<(typeof annotated)[number], 'row' | 'index' | 'statusSkipped' | 'syncedMatch'>): NotImported {
    if (statusSkipped) return { group: `marked “${statusName(row.unknownStatus!)}”`, reason: skipReason(row.unknownStatus!), detail: 'You can change this under Category rules.' }
    if (isLoneReversal(row)) return { group: 'reversed', reason: 'Reversed', detail: row.direction === 'debit' ? 'The bank says this charge was undone, so the money came back.' : 'The bank says this credit was undone, so it was taken back.' }
    if (syncedMatch && leftOut[index] === undefined) return { group: `possible duplicate${annotated.filter(item => item.out && item.syncedMatch && leftOut[item.index] === undefined).length === 1 ? '' : 's'}`, reason: 'Possible duplicate', detail: `Plaid brought in “${syncedMatch.description}” for the same amount on ${formatDay(syncedMatch.date)}. Include it if it’s a separate transaction.` }
    return { group: 'you chose not to import', reason: leftOut[index] ? 'You chose not to import this' : 'You chose not to import this last time', detail: 'If another statement has it too, it won’t be imported from there either, unless you include it.' }
  }
  // Every row that won't be imported, with the reason. Rows already in Wallet have their own list.
  const notImporting: Array<NotImported & { key: string; row?: SkippedRow['row']; raw?: string; index?: number }> = [
    ...skipped.map(item => ({ ...explainSkipped(item), key: `line-${item.line}`, row: item.row, raw: `Line ${item.line}: ${item.values.filter(Boolean).join(' · ') || '(empty)'}` })),
    ...annotated.filter(item => item.statusSkipped || item.out).map(item => ({ ...whyNot(item), key: `row-${item.index}`, row: item.row, ...(item.out ? { index: item.index } : {}) })),
  ].sort((a, b) => (a.row?.date ?? '').localeCompare(b.row?.date ?? ''))

  /** What else the file shows about a row with an unfamiliar status. */
  function evidenceFor(row: ParsedTransaction) {
    const evidence = statusEvidence(row, rows)
    if (evidence?.type === 'opposite') return `The same amount ${row.direction === 'debit' ? 'came back' : 'was charged'} on ${formatDay(evidence.date)}, so importing both cancels out.`
    if (evidence) return `The same ${row.direction === 'debit' ? 'charge' : 'credit'} is also in this file on ${formatDay(evidence.date)}, so this may be a failed attempt.`
    return 'No refund or repeat of it in this file, so it looks real.'
  }
  // Under All, the rows Wallet couldn't or didn't import are shown where they are in the file.
  const skippedAt = (position: number) => (filter === 'all' ? skipped.filter(item => (item.position ?? rows.length) === position) : [])
  const skippedRow = (item: SkippedRow) => {
    const { reason, detail } = explainSkipped(item)
    return <tr key={`line-${item.line}`} className="row-left-out">
      <td className="select-cell"/>
      <td>{item.row ? formatDay(item.row.date) : '—'}</td>
      <td>{item.row?.description ?? <span className="wallet-raw-row">Line {item.line}: {item.values.filter(Boolean).join(' · ') || '(empty)'}</span>}<small className="wallet-row-status" title={detail}>Not importing: {lowerFirst(reason)}</small></td>
      <td/>
      <td/>
      <td className={`amount ${item.row?.direction === 'credit' ? 'wallet-credit' : ''}`}>{item.row && <strong>{item.row.direction === 'credit' ? '+' : '−'}{money.exact.format(item.row.amount)}</strong>}</td>
      <td/>
    </tr>
  }
  const allSelected = selectedRows.length > 0 && selectedRows.length === selectable.length

  function showRows(next: RowFilter) {
    setFilter(next)
    setSelected(new Set())
    setUndo(null)
  }

  const toggleSelected = (index: number) => setSelected(current => {
    const next = new Set(current)
    if (!next.delete(index)) next.add(index)
    return next
  })

  function setCategory(indexes: number[], choice: string) {
    setUndo({ count: indexes.length, label: categoryOptions.find(option => option.value === choice)?.label ?? '', before: { picked, leftOut } })
    setPicked(current => ({ ...current, ...Object.fromEntries(indexes.map(index => [index, choice])) }))
    // Categorizing a row you left out puts it back.
    setLeftOut(current => ({ ...current, ...Object.fromEntries(indexes.filter(index => annotated[index].out).map(index => [index, false])) }))
    setSelected(current => new Set([...current].filter(index => !indexes.includes(index))))
  }

  function leaveOut(indexes: number[], out: boolean) {
    setUndo(null)
    setLeftOut(current => ({ ...current, ...Object.fromEntries(indexes.map(index => [index, out])) }))
    setSelected(new Set())
  }

  /** Saved right away: it's about the bank's word, not this import. */
  function labelStatus(status: string, label: StatusLabel | null) {
    startTransition(async () => {
      const result = await saveStatusLabel(source, status, label)
      if (!result.ok) return setError(result.error)
      setNewLabels(current => ({ ...current, [statusKey(source, status)]: label }))
      router.refresh()
    })
  }

  /** One row's own menu. Among the uncategorized the row leaves the list, so that can be undone. */
  function setRowCategory(index: number, choice: string) {
    if (filter === 'uncategorized' || annotated[index].out) return setCategory([index], choice)
    setUndo(null)
    setPicked(current => ({ ...current, [index]: choice }))
  }

  function undoCategory() {
    if (!undo) return
    setPicked(undo.before.picked)
    setLeftOut(undo.before.leftOut)
    setUndo(null)
  }

  const suggestions = useMemo(() => (preview ? likelyAccounts(preview, accounts.filter(item => item.sync !== 'on')) : []), [preview, accounts])
  // The file fits other accounts of yours, but not the chosen one.
  const otherBank = account && account !== 'new' && suggestions.length > 0 && !suggestions.some(item => String(item.id) === account)
  const missingAccountDetails = account === 'new' && (!newAccount.nickname.trim() || !newAccount.institution.trim())

  function submit() {
    if (!file || !account) return
    const form = new FormData()
    form.set('file', file)
    form.set('choices', JSON.stringify(picked))
    form.set('leftOut', JSON.stringify(annotated.filter(item => item.out).map(item => item.index)))
    form.set('synced', JSON.stringify(annotated.filter(item => item.out && item.syncedMatch && leftOut[item.index] === undefined).map(item => item.index)))
    if (account === 'new') {
      form.set('accountNickname', newAccount.nickname)
      form.set('accountInstitution', newAccount.institution)
      form.set('accountType', newAccount.accountType)
      form.set('accountLastFour', newAccount.lastFour)
    } else {
      form.set('accountId', account)
    }
    startTransition(async () => {
      const result = await importStatement(form)
      if (result.ok) {
        router.refresh()
        onFinished(result.message)
        if (result.review.items.length) setReview(result.review)
        else onClose()
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
      <section className={`import-modal ${preview ? 'wallet-import-wide' : ''}`} onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={pending}><Icon name="x"/></button>
        {review ? <ChargeReview review={review} accounts={accounts} onDone={onClose}/> : <>
        <div className="import-icon"><Icon name="upload" size={24}/></div>
        <p className="section-label">ADD NEW DATA</p>
        <h2>Import a statement</h2>
        <p>Upload a CSV export from your bank or credit card. Review every row here, and change any category, before anything is saved.</p>
        <div className={`upload-zone ${preview ? 'has-file' : ''}`}>
          <Icon name="upload" size={28}/>
          <strong>{preview ? preview.fileName : 'Drop your statement here'}</strong>
          <span>{preview ? `${preview.format} · ${preview.dateStart} – ${preview.dateEnd}` : 'or click to browse · CSV up to 10 MB'}</span>
          <input id="statement-file" type="file" accept=".csv,text/csv" aria-label="Upload CSV statement" disabled={pending} onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }}/>
        </div>
        {error && <div className="import-error">{error}</div>}

        {preview && <div className={`wallet-account-picker ${account && !otherBank ? 'chosen' : ''}`}>
          <label htmlFor="import-account">{account ? 'Importing into' : 'Which account is this statement for?'}</label>
          <select id="import-account" value={account} onChange={e => setAccount(e.target.value)}>
            <option value="" disabled>Choose an account</option>
            {accounts.map(option => <option key={option.id} value={option.id} disabled={option.sync === 'on'}>{accountLabel(option)}{option.sync === 'on' ? ' (synced by Plaid)' : option.sync === 'stopped' ? ' (Plaid sync stopped, import allowed)' : ''}</option>)}
            <option value="new">+ New account</option>
          </select>
          {otherBank && <p>This looks like a {preview.institution} {preview.accountType.toLowerCase()} statement. Check that the account is right.</p>}
          {(!account || otherBank) && suggestions.length > 0 && <div className="wallet-account-suggestions">
            <span>{otherBank ? 'Switch to' : `Looks like ${preview.institution}`}:</span>
            {suggestions.map(option => <button key={option.id} type="button" onClick={() => setAccount(String(option.id))}>{accountLabel(option)}</button>)}
          </div>}
          {account === 'new' && <div className="liability-form">
            <label><span>Nickname</span><input value={newAccount.nickname} onChange={e => setNewAccount(a => ({ ...a, nickname: e.target.value }))} placeholder="e.g. Everyday Visa"/></label>
            <label><span>Institution</span><input value={newAccount.institution} onChange={e => setNewAccount(a => ({ ...a, institution: e.target.value }))} placeholder="e.g. Chase"/></label>
            <label><span>Type</span><select value={newAccount.accountType} onChange={e => setNewAccount(a => ({ ...a, accountType: e.target.value }))}>
              <option value="credit-card">Credit card</option><option value="checking">Checking</option><option value="savings">Savings</option><option value="cash">Cash</option><option value="brokerage">Brokerage</option>
            </select></label>
            <label><span>Last 4 digits</span><input value={newAccount.lastFour} maxLength={4} inputMode="numeric" onChange={e => setNewAccount(a => ({ ...a, lastFour: e.target.value.replace(/\D/g, '') }))} placeholder="Optional"/></label>
          </div>}
        </div>}

        {preview && <div className="import-preview">
          <div className="preview-heading">
            <div><span>{account ? 'What will be added' : 'In this file'}</span><strong>{summary.newCount} {account ? 'new ' : ''}transaction{summary.newCount === 1 ? '' : 's'}</strong></div>
            <b>{money.exact.format(summary.spending)} spending</b>
          </div>
          <div className="wallet-filter-chips" role="tablist" aria-label="Filter rows">
            {([
              ['all', 'All', rows.length + skipped.length],
              ['uncategorized', 'Uncategorized', summary.uncategorizedCount],
              ['status', 'Check status', summary.statusCount],
              ['expense', 'Purchases', summary.byKind.expense],
              ['refund', 'Credits', summary.byKind.refund],
              ['fee', 'Fees', summary.byKind.fee],
              ['transfer', 'Transfers', summary.byKind.transfer],
              ['income', 'Income', summary.byKind.income],
              ['not-importing', 'Not importing', notImporting.length],
              ['duplicate', 'Already imported', summary.duplicateCount],
            ] as const).filter(([key, , count]) => key === 'all' || key === filter || count > 0).map(([key, label, count]) => (
              <button key={key} role="tab" aria-selected={filter === key} className={`${(key === 'uncategorized' || key === 'status') && count > 0 ? 'attention' : ''} ${filter === key ? 'active' : ''}`} onClick={() => showRows(key)}>
                {label} <span>{count}</span>
              </button>
            ))}
          </div>
          {filter === 'transfer' && <div className="transfer-callout"><Icon name="card"/><span><strong>Transfers are not spending</strong>Card payments and moves between your own accounts are excluded from expenditure totals.</span></div>}

          {filter === 'status' && <div className="status-labels">
            <p><strong>Wallet doesn&apos;t know these statuses.</strong> Their rows will be imported, since many are real charges. Tell Wallet what to do, and it will remember for {source}.</p>
            {statuses.map(({ key, status, count, label }) => <div key={key} role="group" aria-label={`Rows marked ${statusName(status)}`}>
              <span><strong>“{statusName(status)}”</strong> · {count} row{count === 1 ? '' : 's'}</span>
              {label
                ? <><em>{label === 'skip' ? 'Always skipped' : 'Always imported'}</em><button type="button" className="text-button" disabled={pending} onClick={() => labelStatus(status, null)}>Undo</button></>
                : <><button type="button" className="text-button" disabled={pending} onClick={() => labelStatus(status, 'import')}>Always import</button><button type="button" className="text-button" disabled={pending} onClick={() => labelStatus(status, 'skip')}>Always skip</button></>}
            </div>)}
          </div>}
          {(selectedRows.length > 0 || undo) && <div className="bulk-bar wallet-import-bulk" role="region" aria-label="Selected rows">
            {selectedRows.length > 0 ? <>
              <strong>{selectedRows.length} selected</strong>
              <Dropdown ariaLabel="Set category for selected" options={categoryOptions} placeholder="Set category" value={NO_CHOICE} onChange={choice => setCategory(selectedRows, choice)}/>
              {selectedRows.some(index => !annotated[index].out) && <button type="button" className="text-button" onClick={() => leaveOut(selectedRows, true)}>Don&apos;t import</button>}
              {selectedRows.some(index => annotated[index].out) && <button type="button" className="text-button" onClick={() => leaveOut(selectedRows, false)}>Include</button>}
              <button type="button" className="text-button" onClick={() => setSelected(new Set())}>Clear</button>
            </> : undo && <>
              <span>Set {undo.count} transaction{undo.count === 1 ? '' : 's'} to <strong>{undo.label}</strong>.</span>
              <button type="button" className="text-button" onClick={undoCategory}>Undo</button>
              <button type="button" className="bulk-dismiss" onClick={() => setUndo(null)} aria-label="Dismiss"><Icon name="x" size={14}/></button>
            </>}
          </div>}

          {filter === 'all' && notImporting.length > 0 && <p className="import-not-importing">
            <span><strong>{notImporting.length} row{notImporting.length === 1 ? '' : 's'} won&apos;t be imported:</strong> {countGroups(notImporting.map(item => item.group))}.</span>
            <button type="button" className="text-button" onClick={() => showRows('not-importing')}>See why</button>
          </p>}

          {filter === 'not-importing'
            ? <div className="wallet-import-table not-importing-table">
              <table>
                <thead><tr><th>Date</th><th>Description</th><th>Why it isn&apos;t imported</th><th className="amount">Amount</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>
                  {notImporting.length === 0 && <tr><td colSpan={5} className="wallet-muted">Every row will be imported.</td></tr>}
                  {notImporting.map(({ key, row, raw, reason, detail, index }) => <tr key={key}>
                    <td>{row ? formatDay(row.date) : '—'}</td>
                    <td>{row ? row.description : <span className="wallet-raw-row">{raw}</span>}</td>
                    <td className="import-reason"><strong>{reason}</strong><small>{detail}</small></td>
                    <td className={`amount ${row?.direction === 'credit' ? 'wallet-credit' : ''}`}>{row ? <strong>{row.direction === 'credit' ? '+' : '−'}{money.exact.format(row.amount)}</strong> : '—'}</td>
                    <td>{index !== undefined && <button type="button" className="text-button" aria-label={`Include ${row!.description} on ${formatDay(row!.date)}`} onClick={() => leaveOut([index], false)}>Include</button>}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            : <div className="wallet-import-table">
              <table>
                <thead><tr><th className="select-cell"><input
                  type="checkbox"
                  aria-label="Select all rows shown"
                  checked={allSelected}
                  ref={el => { if (el) el.indeterminate = selectedRows.length > 0 && !allSelected }}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(selectable))}
                  disabled={selectable.length === 0}
                /></th><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th className="amount">Amount</th><th aria-label="Import or not"/></tr></thead>
                <tbody>
                  {visibleRows.length === 0 && <tr><td colSpan={7} className="wallet-muted">{filter === 'uncategorized' ? 'Every row has a category.' : 'No rows in this group.'}</td></tr>}
                  {visibleRows.map(item => {
                    const { row, index, duplicate, statusSkipped, out, adding, unlabelled, resolved, choice, hint } = item
                    const why = statusSkipped || out ? whyNot(item) : null
                    return <Fragment key={index}>
                  {skippedAt(index).map(skippedRow)}
                  <tr className={duplicate ? 'wallet-duplicate' : `${why ? 'row-left-out' : ''} ${selected.has(index) ? 'selected' : ''}`}>
                    <td className="select-cell">{!duplicate && !statusSkipped && <input type="checkbox" aria-label={`Select ${row.description} on ${formatDay(row.date)}`} checked={selected.has(index)} onChange={() => toggleSelected(index)}/>}</td>
                    <td>{formatDay(row.date)}</td>
                    <td>
                      {row.description}{duplicate && <em> · already imported</em>}
                      {filter === 'status' && <small className="wallet-row-status">Status: {row.unknownStatus}. {evidenceFor(row)}</small>}
                      {adding && row.reversed?.cancelledOn && <small className="wallet-row-status">Reversed, cancelled out by the {row.direction === 'debit' ? 'refund' : 'charge'} on {formatDay(row.reversed.cancelledOn)}</small>}
                      {why && <small className="wallet-row-status" title={why.detail}>Not importing: {lowerFirst(why.reason)}</small>}
                    </td>
                    <td><span className="category-tag">{KIND_LABELS[resolved.kind]}</span></td>
                    <td>
                      {duplicate || statusSkipped
                        ? categoryOptions.find(option => option.value === choice)?.label
                        : <Dropdown
                          variant="pill"
                          color={colorOf(choice)}
                          ariaLabel={`Category for ${row.description}`}
                          options={categoryOptions}
                          value={choice}
                          onChange={value => setRowCategory(index, value)}
                        />}
                      {resolved.bankLabel && <small className="wallet-bank-category" title="Category from the bank's file. Create a category with this name to have it used.">Bank: {resolved.bankLabel}</small>}
                      {hint && <em className={`wallet-learned ${hint.filled ? '' : 'wallet-left-blank'}`} title={hint.title}>{hint.label}</em>}
                    </td>
                    <td className={`amount ${row.direction === 'credit' ? 'wallet-credit' : ''}`}><strong>{row.direction === 'credit' ? '+' : '−'}{money.exact.format(row.amount)}</strong></td>
                    <td>{(out || (filter === 'status' && unlabelled)) && <button type="button" className="text-button" aria-label={`${out ? 'Include' : 'Don’t import'} ${row.description} on ${formatDay(row.date)}`} onClick={() => leaveOut([index], !out)}>{out ? 'Include' : <>Don&apos;t import</>}</button>}</td>
                  </tr>
                    </Fragment>
                  })}
                  {skippedAt(rows.length).map(skippedRow)}
                </tbody>
              </table>
            </div>}
          <p className="wallet-import-footnote">
            {summary.duplicateCount > 0 && <>{summary.duplicateCount} row{summary.duplicateCount === 1 ? ' is' : 's are'} already in this account and won&apos;t be added again. </>}
            {summary.learnedCount > 0 && <>{summary.learnedCount} row{summary.learnedCount === 1 ? ' is' : 's are'} categorized from your past choices (marked ↺). </>}
            Spending counts purchases and fees, minus credits.
          </p>
        </div>}

        <div className="secure-note"><span>CSV</span><p><strong>Private by design</strong>Everything stays on this computer, in your project&apos;s data and uploads folders.</p></div>
        <label className="btn secondary full file-button" htmlFor="statement-file">{preview ? 'Choose a different file' : 'Choose a CSV file'}</label>
        {preview && <button className="btn primary full review-button" disabled={pending || !account || summary.newCount === 0 || missingAccountDetails} onClick={submit}>
          {pending ? 'Importing…' : !account ? 'Choose an account to import' : summary.newCount === 0 ? 'Nothing new to import' : `Import ${summary.newCount} transaction${summary.newCount === 1 ? '' : 's'}`}
        </button>}
        </>}
      </section>
    </div>
  )
}
