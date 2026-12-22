'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { holderNamesFromText, parseStatementCSV, type ParsedTransaction, type SkippedRow, type StatementPreview } from '@/lib/statement-import'
import { likelyAccounts } from '@/lib/account-match'
import { NON_SPENDING_CATEGORIES, applyChoice, choiceOf, isSpendingKind } from '@/lib/categorize'
import { editsByKey, learnFromHistory, resolveImportRow, type LearnedSource, type RuleEdit } from '@/lib/learning'
import type { AccountData, CategoryData, TransactionData } from '@/lib/wallet-data'
import type { RecurringReview } from '@/lib/recurring'
import { importStatement } from './actions'
import ChargeReview from './ChargeReview'
import Dropdown, { type DropdownOption } from './Dropdown'
import { Icon, KIND_LABELS, formatDay } from './ui'
import { useMoney } from './money'

type RowFilter = 'all' | ParsedTransaction['kind'] | 'duplicate' | 'skipped'

const MAX_SIZE = 10 * 1024 * 1024

const UNCATEGORIZED_COLOR = '#a9b2b5'

/** Why a row has the category it has, shown beside it. The first three were filled in from your past choices. */
const hintFor = (source: LearnedSource, limit: string): { label: string; title: string; filled: boolean } => ({
  pinned: { label: '↺ your rule', title: 'A rule you set in Category rules', filled: true },
  off: { label: 'rule turned off', title: 'You turned this rule off in Category rules, so it is left for you', filled: false },
  amount: { label: '↺ same amount', title: 'You chose this for the same merchant and amount before', filled: true },
  merchant: { label: '↺ your choice', title: 'You usually choose this category for this merchant', filled: true },
  account: { label: '↺ usual for this account', title: 'Nearly all your choices for this account are this category, and nothing more specific applies', filled: true },
  bank: { label: '↺ bank label', title: "You usually move rows with this bank category into this category", filled: true },
  mixed: { label: 'mixed past choices', title: 'Your past choices for this differ, so it is left for you', filled: false },
  large: { label: `over ${limit}`, title: `Payments through apps like Venmo above ${limit} are left for you. You can change the amount under Category rules.`, filled: false },
}[source])

const accountLabel = (account: AccountData) => `${account.nickname}${account.lastFour ? ` •• ${account.lastFour}` : ''}`

const rowKey = (row: { date: string; direction: string; amount: number; description: string }) =>
  `${row.date}|${row.direction}|${Math.round(row.amount * 100)}|${row.description.toLowerCase().replace(/\s+/g, ' ')}`

export default function ImportDialog({
  accounts,
  initialAccountId = null,
  categories,
  transactions,
  platformLimit,
  ruleEdits,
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
  // Never guessed: '' until you choose. With no accounts yet, a new one is the only choice.
  const startAccount = accounts.some(item => item.id === initialAccountId) ? String(initialAccountId) : accounts.length ? '' : 'new'
  const [account, setAccount] = useState(startAccount)
  // After the import: recurring charges to look at, shown in place of the form.
  const [review, setReview] = useState<RecurringReview | null>(null)
  const [newAccount, setNewAccount] = useState({ nickname: '', institution: '', accountType: 'credit-card', lastFour: '' })

  async function chooseFile(selected?: File) {
    if (!selected) return
    setError('')
    setFile(null)
    setPreview(null)
    setRows([])
    setSkipped([])
    setFilter('all')
    setPicked({})
    // Another file may be for another account.
    setAccount(startAccount)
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
    const seen = new Map<string, number>()
    return rows.map((row, index) => {
      const key = rowKey(row)
      const occurrence = (seen.get(key) ?? 0) + 1
      seen.set(key, occurrence)
      const suggested = resolveImportRow({ ...row, accountId: account && account !== 'new' ? Number(account) : null }, rules, { categoryIds, platformLimit, edits })
      // A category you pick here replaces whatever the app would have filled in.
      const choice = picked[index]
      const resolved = choice === undefined ? suggested : { ...applyChoice(row, choice), source: null, bankLabel: suggested.bankLabel }
      return { row, index, duplicate: occurrence <= (existing.get(key) ?? 0), resolved, choice: choiceOf(resolved), hint: resolved.source ? hintFor(resolved.source, money.whole.format(platformLimit)) : null }
    })
  }, [rows, account, transactions, rules, categoryIds, platformLimit, edits, picked, money])

  const summary = useMemo(() => {
    const byKind = { expense: 0, refund: 0, fee: 0, transfer: 0, income: 0 }
    let spending = 0
    let duplicateCount = 0
    let learnedCount = 0
    for (const { row, duplicate, resolved, hint } of annotated) {
      if (duplicate) {
        duplicateCount += 1
        continue
      }
      byKind[resolved.kind] += 1
      if (hint?.filled) learnedCount += 1
      if (isSpendingKind(resolved.kind)) spending += row.direction === 'debit' ? row.amount : -row.amount
    }
    return { byKind, spending, duplicateCount, learnedCount, newCount: annotated.length - duplicateCount }
  }, [annotated])

  const visibleRows = annotated.filter(({ duplicate, resolved }) => (filter === 'all' ? true : filter === 'duplicate' ? duplicate : !duplicate && resolved.kind === filter))
  const suggestions = useMemo(() => (preview ? likelyAccounts(preview, accounts) : []), [preview, accounts])
  // The file fits other accounts of yours, but not the chosen one.
  const otherBank = account && account !== 'new' && suggestions.length > 0 && !suggestions.some(item => String(item.id) === account)
  const missingAccountDetails = account === 'new' && (!newAccount.nickname.trim() || !newAccount.institution.trim())

  function submit() {
    if (!file || !account) return
    const form = new FormData()
    form.set('file', file)
    form.set('choices', JSON.stringify(picked))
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
            {accounts.map(option => <option key={option.id} value={option.id}>{accountLabel(option)}</option>)}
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
                  {visibleRows.map(({ row, index, duplicate, resolved, choice, hint }) => <tr key={index} className={duplicate ? 'wallet-duplicate' : ''}>
                    <td>{formatDay(row.date)}</td>
                    <td>{row.description}{duplicate && <em> · already imported</em>}</td>
                    <td><span className="category-tag">{KIND_LABELS[resolved.kind]}</span></td>
                    <td>
                      {duplicate
                        ? categoryOptions.find(option => option.value === choice)?.label
                        : <Dropdown
                          variant="pill"
                          color={colorOf(choice)}
                          ariaLabel={`Category for ${row.description}`}
                          options={categoryOptions}
                          value={choice}
                          onChange={value => setPicked(current => ({ ...current, [index]: value }))}
                        />}
                      {resolved.bankLabel && <small className="wallet-bank-category" title="Category from the bank's file. Create a category with this name to have it used.">Bank: {resolved.bankLabel}</small>}
                      {hint && <em className={`wallet-learned ${hint.filled ? '' : 'wallet-left-blank'}`} title={hint.title}>{hint.label}</em>}
                    </td>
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
        {preview && <button className="btn primary full review-button" disabled={pending || !account || summary.newCount === 0 || missingAccountDetails} onClick={submit}>
          {pending ? 'Importing…' : !account ? 'Choose an account to import' : summary.newCount === 0 ? 'Nothing new to import' : `Import ${summary.newCount} transaction${summary.newCount === 1 ? '' : 's'}`}
        </button>}
        </>}
      </section>
    </div>
  )
}
