'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { bankCategoryNames, holderNamesFromText, parseStatementCSV, type ParsedTransaction, type SkippedRow, type StatementPreview } from '@/lib/statement-import'
import { applyChoice, isSpendingKind } from '@/lib/categorize'
import { learnFromHistory, suggestFromHistory, type LearnedSuggestion } from '@/lib/learning'
import type { AccountData, CategoryData, TransactionData } from '@/lib/wallet-data'
import { importStatement } from './actions'
import { Icon, KIND_LABELS, formatDay } from './ui'
import { useMoney } from './money'

type RowFilter = 'all' | ParsedTransaction['kind'] | 'duplicate' | 'skipped'

const MAX_SIZE = 10 * 1024 * 1024

const LEARNED_HINTS: Record<LearnedSuggestion['source'], { label: string; title: string }> = {
  manual: { label: 'your choice', title: 'You chose this category for this merchant before' },
  bank: { label: 'bank label', title: "You've moved rows with this bank category into this category before" },
  history: { label: 'past use', title: 'The category used most often for this merchant' },
}

const rowKey = (row: { date: string; direction: string; amount: number; description: string }) =>
  `${row.date}|${row.direction}|${Math.round(row.amount * 100)}|${row.description.toLowerCase().replace(/\s+/g, ' ')}`

export default function ImportDialog({
  accounts,
  categories,
  transactions,
  holderName,
  onClose,
  onFinished,
}: {
  accounts: AccountData[]
  categories: CategoryData[]
  transactions: TransactionData[]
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
  const [account, setAccount] = useState(accounts[0] ? String(accounts[0].id) : 'new')
  const [newAccount, setNewAccount] = useState({ nickname: '', institution: '', accountType: 'credit-card', lastFour: '' })

  async function chooseFile(selected?: File) {
    if (!selected) return
    setError('')
    setFile(null)
    setPreview(null)
    setRows([])
    setSkipped([])
    setFilter('all')
    if (!selected.name.toLowerCase().endsWith('.csv')) {
      setError('Please choose a CSV file.')
      return
    }
    if (selected.size > MAX_SIZE) {
      setError('The CSV must be smaller than 10 MB.')
      return
    }
    try {
      // Same names the server uses, so the preview matches what will be saved.
      const holderNames = [holderName, ...holderNamesFromText(transactions.map(t => t.description))].filter(Boolean)
      const parsed = parseStatementCSV(await selected.text(), selected.name, { holderNames })
      setFile(selected)
      setPreview(parsed.preview)
      setRows(parsed.transactions)
      setSkipped(parsed.skipped)
      setNewAccount(current => ({ ...current, accountType: parsed.preview.accountType === 'Bank account' ? 'checking' : 'credit-card' }))
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'The statement could not be read.')
    }
  }

  // Same learning the server applies on import, so the preview shows what will actually be saved.
  const learned = useMemo(() => learnFromHistory(transactions), [transactions])
  const categoryNames = useMemo(() => new Map(categories.map(category => [category.id, category.name])), [categories])
  const categoryByName = useMemo(() => new Map(categories.map(category => [category.name.trim().toLowerCase(), category.name])), [categories])
  const resolve = (row: ParsedTransaction): { kind: ParsedTransaction['kind']; category: string; learned: LearnedSuggestion['source'] | null; bankCategory?: string } => {
    const suggestion = suggestFromHistory(row, learned)
    const next = suggestion ? applyChoice(row, suggestion.choice) : null
    if (suggestion && next && (next.categoryId === null || categoryNames.has(next.categoryId))) {
      const category = next.kind === 'transfer' ? 'Transfer' : next.kind === 'income' ? 'Income' : next.categoryId === null ? 'Uncategorized' : categoryNames.get(next.categoryId) ?? ''
      return { kind: next.kind, category, learned: suggestion.source }
    }
    if (row.kind === 'transfer' || row.kind === 'income') return { kind: row.kind, category: row.kind === 'transfer' ? 'Transfer' : 'Income', learned: null }
    // Only categories you already have are used; the bank's own label is shown as a hint otherwise.
    const bank = bankCategoryNames(row.category)
    const matched = bank.candidates.map(name => categoryByName.get(name.toLowerCase())).find(Boolean)
    return { kind: row.kind, category: matched ?? 'Uncategorized', learned: null, bankCategory: matched ? undefined : bank.label || undefined }
  }

  // Mirrors the server's duplicate check: same account, date, direction, amount and description,
  // numbered so repeated identical rows (two coffees on one day) are counted individually.
  const annotated = useMemo(() => {
    const existing = new Map<string, number>()
    if (account !== 'new') {
      for (const t of transactions) {
        if (String(t.accountId) !== account) continue
        const key = rowKey(t)
        existing.set(key, (existing.get(key) ?? 0) + 1)
      }
    }
    const seen = new Map<string, number>()
    return rows.map((row, index) => {
      const key = rowKey(row)
      const occurrence = (seen.get(key) ?? 0) + 1
      seen.set(key, occurrence)
      return { row, index, duplicate: occurrence <= (existing.get(key) ?? 0), resolved: resolve(row) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, account, transactions, learned, categoryNames, categoryByName])

  const summary = useMemo(() => {
    const byKind = { expense: 0, refund: 0, fee: 0, transfer: 0, income: 0 }
    let spending = 0
    let duplicateCount = 0
    let learnedCount = 0
    for (const { row, duplicate, resolved } of annotated) {
      if (duplicate) {
        duplicateCount += 1
        continue
      }
      byKind[resolved.kind] += 1
      if (resolved.learned) learnedCount += 1
      if (isSpendingKind(resolved.kind)) spending += row.direction === 'debit' ? row.amount : -row.amount
    }
    return { byKind, spending, duplicateCount, learnedCount, newCount: annotated.length - duplicateCount }
  }, [annotated])

  const visibleRows = annotated.filter(({ duplicate, resolved }) => (filter === 'all' ? true : filter === 'duplicate' ? duplicate : !duplicate && resolved.kind === filter))
  const missingAccountDetails = account === 'new' && (!newAccount.nickname.trim() || !newAccount.institution.trim())

  function submit() {
    if (!file) return
    const form = new FormData()
    form.set('file', file)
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
        onFinished(result.message ?? 'Statement imported.')
        onClose()
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
      <section className={`import-modal ${preview ? 'wallet-import-wide' : ''}`} onMouseDown={event => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={pending}><Icon name="x"/></button>
        <div className="import-icon"><Icon name="upload" size={24}/></div>
        <p className="section-label">ADD NEW DATA</p>
        <h2>Import a statement</h2>
        <p>Upload a CSV export from your bank or credit card. Review every row here before anything is saved.</p>
        <div className={`upload-zone ${preview ? 'has-file' : ''}`}>
          <Icon name="upload" size={28}/>
          <strong>{preview ? preview.fileName : 'Drop your statement here'}</strong>
          <span>{preview ? `${preview.format} · ${preview.dateStart} – ${preview.dateEnd}` : 'or click to browse · CSV up to 10 MB'}</span>
          <input id="statement-file" type="file" accept=".csv,text/csv" aria-label="Upload CSV statement" disabled={pending} onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }}/>
        </div>
        {error && <div className="import-error">{error}</div>}

        {preview && <div className="liability-form wallet-account-picker">
          <label className="wide"><span>Import into account</span><select value={account} onChange={e => setAccount(e.target.value)}>
            {accounts.map(option => <option key={option.id} value={option.id}>{option.nickname}{option.lastFour ? ` •• ${option.lastFour}` : ''}</option>)}
            <option value="new">+ New account</option>
          </select></label>
          {account === 'new' && <>
            <label><span>Nickname</span><input value={newAccount.nickname} onChange={e => setNewAccount(a => ({ ...a, nickname: e.target.value }))} placeholder="e.g. Everyday Visa"/></label>
            <label><span>Institution</span><input value={newAccount.institution} onChange={e => setNewAccount(a => ({ ...a, institution: e.target.value }))} placeholder="e.g. Chase"/></label>
            <label><span>Type</span><select value={newAccount.accountType} onChange={e => setNewAccount(a => ({ ...a, accountType: e.target.value }))}>
              <option value="credit-card">Credit card</option><option value="checking">Checking</option><option value="savings">Savings</option><option value="cash">Cash</option><option value="brokerage">Brokerage</option>
            </select></label>
            <label><span>Last 4 digits</span><input value={newAccount.lastFour} maxLength={4} inputMode="numeric" onChange={e => setNewAccount(a => ({ ...a, lastFour: e.target.value.replace(/\D/g, '') }))} placeholder="Optional"/></label>
          </>}
        </div>}

        {preview && <div className="import-preview">
          <div className="preview-heading">
            <div><span>What will be added</span><strong>{summary.newCount} new transaction{summary.newCount === 1 ? '' : 's'}</strong></div>
            <b>{money.exact.format(summary.spending)} spending</b>
          </div>
          <div className="wallet-filter-chips" role="tablist" aria-label="Filter rows">
            {([
              ['all', 'All', rows.length],
              ['expense', 'Purchases', summary.byKind.expense],
              ['refund', 'Credits', summary.byKind.refund],
              ['fee', 'Fees', summary.byKind.fee],
              ['transfer', 'Transfers', summary.byKind.transfer],
              ['income', 'Income', summary.byKind.income],
              ['duplicate', 'Already imported', summary.duplicateCount],
              ['skipped', 'Skipped', skipped.length],
            ] as const).filter(([key, , count]) => key === 'all' || count > 0).map(([key, label, count]) => (
              <button key={key} role="tab" aria-selected={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
                {label} <span>{count}</span>
              </button>
            ))}
          </div>
          {filter === 'transfer' && <div className="transfer-callout"><Icon name="card"/><span><strong>Transfers are not spending</strong>Card payments and moves between your own accounts are excluded from expenditure totals.</span></div>}

          {filter === 'skipped'
            ? <div className="wallet-import-table">
              <table>
                <thead><tr><th>Line</th><th>Reason</th><th>Row contents</th></tr></thead>
                <tbody>{skipped.map(row => <tr key={row.line}>
                  <td>{row.line}</td>
                  <td className="wallet-skip-reason">{row.reason}</td>
                  <td className="wallet-raw-row">{row.values.filter(Boolean).join(' · ') || '(empty)'}</td>
                </tr>)}</tbody>
              </table>
            </div>
            : <div className="wallet-import-table">
              <table>
                <thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th className="amount">Amount</th></tr></thead>
                <tbody>
                  {visibleRows.length === 0 && <tr><td colSpan={5} className="wallet-muted">No rows in this group.</td></tr>}
                  {visibleRows.map(({ row, index, duplicate, resolved }) => <tr key={index} className={duplicate ? 'wallet-duplicate' : ''}>
                    <td>{formatDay(row.date)}</td>
                    <td>{row.description}{duplicate && <em> · already imported</em>}</td>
                    <td><span className="category-tag">{KIND_LABELS[resolved.kind]}</span></td>
                    <td>{resolved.category}{resolved.bankCategory && <small className="wallet-bank-category" title="Category from the bank's file. Create a category with this name to have it used.">Bank: {resolved.bankCategory}</small>}{resolved.learned && <em className="wallet-learned" title={LEARNED_HINTS[resolved.learned].title}>↺ {LEARNED_HINTS[resolved.learned].label}</em>}</td>
                    <td className={`amount ${row.direction === 'credit' ? 'wallet-credit' : ''}`}><strong>{row.direction === 'credit' ? '+' : '−'}{money.exact.format(row.amount)}</strong></td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
          <p className="wallet-import-footnote">
            {skipped.length > 0 && <>{skipped.length} row{skipped.length === 1 ? '' : 's'} can&apos;t be read and will be skipped (see <button className="text-button" onClick={() => setFilter('skipped')}>Skipped</button>). </>}
            {summary.duplicateCount > 0 && <>{summary.duplicateCount} row{summary.duplicateCount === 1 ? ' is' : 's are'} already in this account and won&apos;t be added again. </>}
            {summary.learnedCount > 0 && <>{summary.learnedCount} row{summary.learnedCount === 1 ? ' is' : 's are'} categorized from your past choices (marked ↺). </>}
            Spending counts purchases and fees, minus credits.
          </p>
        </div>}

        <div className="secure-note"><span>CSV</span><p><strong>Private by design</strong>Everything stays on this computer, in your project&apos;s data and uploads folders.</p></div>
        <label className="btn secondary full file-button" htmlFor="statement-file">{preview ? 'Choose a different file' : 'Choose a CSV file'}</label>
        {preview && <button className="btn primary full review-button" disabled={pending || summary.newCount === 0 || missingAccountDetails} onClick={submit}>
          {pending ? 'Importing…' : summary.newCount === 0 ? 'Nothing new to import' : `Import ${summary.newCount} transaction${summary.newCount === 1 ? '' : 's'}`}
        </button>}
      </section>
    </div>
  )
}
