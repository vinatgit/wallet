'use client'

import { useMemo, useState } from 'react'
import { NON_SPENDING_CATEGORIES, choiceOf } from '@/lib/categorize'
import { learnFromHistory, listRules, matchesRule, type ListedRule, type RuleStatus } from '@/lib/learning'
import { merchantKey, platformOf } from '@/lib/similar'
import { stripMoney } from '@/lib/money'
import type { AccountData, CategoryData, TransactionData } from '@/lib/wallet-data'
import type { RuleEdit } from '@/lib/learning'
import { statusKey, statusName, type StatusLabel, type StatusLabelData } from '@/lib/status-labels'
import { categorizeTransactions, removeRuleEdit, savePlatformLimit, saveRuleEdit, type ActionResult, saveStatusLabel } from './actions'
import Dropdown, { type DropdownOption } from './Dropdown'
import { useMoney } from './money'
import { Icon, formatDay } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

const STATUS_LABELS: Record<RuleStatus, string> = { pinned: 'Set by you', learned: 'Learned', mixed: 'Mixed', off: 'Off' }

/** A rule just pinned, whose existing transactions you may want to update too. */
type Applying = { rule: Pick<RuleEdit, 'merchant' | 'direction' | 'amountCents' | 'accountId'>; label: string; choice: string }

/**
 * Category rules: every rule imports use, highest priority first, with the ones you set at the
 * top. You can pin a category, turn a rule off (it stays off: learning never brings it back),
 * add your own, and set the limit for Venmo-style payments.
 */
export default function CategoryRules({
  platformLimit,
  ruleEdits,
  statusLabels,
  transactions,
  categories,
  accounts,
  notice,
  act,
  pending,
  onClose,
}: {
  platformLimit: number
  ruleEdits: RuleEdit[]
  /** What you said banks' unfamiliar statuses mean. */
  statusLabels: StatusLabelData[]
  transactions: TransactionData[]
  categories: CategoryData[]
  accounts: AccountData[]
  notice: { type: 'ok' | 'error'; text: string } | null
  act: Act
  pending: boolean
  onClose: () => void
}) {
  const money = useMoney()
  const [limit, setLimit] = useState(String(platformLimit))
  const limitAmount = Number(limit)
  const limitValid = limit.trim() !== '' && Number.isFinite(limitAmount) && limitAmount >= 0
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ merchant: '', amount: '', account: '', choice: '' })
  const accountNames = useMemo(() => new Map(accounts.map(account => [account.id, `${account.nickname}${account.lastFour ? ` •• ${account.lastFour}` : ''}`])), [accounts])
  const accountOptions: DropdownOption[] = useMemo(() => [
    { value: '', label: 'Any account' },
    ...accounts.filter(account => !account.closed).map(account => ({ value: String(account.id), label: accountNames.get(account.id)! })),
  ], [accounts, accountNames])
  const [applying, setApplying] = useState<Applying | null>(null)

  const options: DropdownOption[] = useMemo(() => [
    ...categories.map(category => ({ value: String(category.id), label: category.name, color: category.color })),
    ...NON_SPENDING_CATEGORIES.map(item => ({ value: item.value, label: item.name, color: item.color, group: 'Not spending' })),
  ], [categories])
  const optionFor = (choice: string | null) => options.find(option => option.value === choice)

  const rules = useMemo(() => listRules(learnFromHistory(transactions), ruleEdits, transactions, accountNames), [transactions, ruleEdits, accountNames])
  const query = search.trim().toLowerCase()
  const scopeOf = (rule: Pick<ListedRule, 'accountId'>) => (rule.accountId === null ? '' : accountNames.get(rule.accountId) ?? 'a closed account')
  const visible = query ? rules.filter(rule => `${rule.label} ${rule.merchant} ${scopeOf(rule)}`.toLowerCase().includes(query)) : rules

  const target = (rule: Pick<ListedRule, 'merchant' | 'direction' | 'amountCents' | 'accountId'>) =>
    ({ merchant: rule.merchant, accountId: rule.accountId, amount: rule.amountCents === null ? null : rule.amountCents / 100, direction: rule.direction ?? undefined })

  /** Pins a category, then offers to update the transactions the rule covers. */
  function pin(rule: Applying['rule'], label: string, choice: string) {
    act(() => saveRuleEdit({ ...target(rule), choice }), () => {
      if (transactions.some(t => matchesRule(rule, t) && choiceOf(t) !== choice)) setApplying({ rule, label, choice })
    })
  }

  function addRule() {
    const amount = draft.amount.trim() ? Number(stripMoney(draft.amount)) : null
    const accountId = draft.account ? Number(draft.account) : null
    const merchant = draft.merchant.trim() ? merchantKey(draft.merchant) : ''
    const rule = { merchant, accountId, direction: amount === null ? null : 'debit' as const, amountCents: amount === null ? null : Math.round(amount * 100) }
    const label = merchant ? draft.merchant.trim() : `everything else on ${accountNames.get(accountId!)}`
    act(() => saveRuleEdit({ merchant: draft.merchant, accountId, amount, choice: draft.choice }), () => {
      setAdding(false)
      setDraft({ merchant: '', amount: '', account: '', choice: '' })
      if (transactions.some(t => matchesRule(rule, t) && choiceOf(t) !== draft.choice)) setApplying({ rule, label, choice: draft.choice })
    })
  }
  const draftPlatform = platformOf(draft.merchant) !== null
  const draftAmount = Number(stripMoney(draft.amount))
  const draftWholeAccount = !draft.merchant.trim() && draft.account !== ''
  const draftValid = draft.choice !== '' && (draftWholeAccount
    ? !draft.amount.trim()
    : merchantKey(draft.merchant) !== '' && (draft.amount.trim() ? Number.isFinite(draftAmount) && draftAmount > 0 : !draftPlatform))

  // "Any other amount" only where the same merchant also has a rule for an exact amount.
  const withAmountRules = useMemo(() => new Set(rules.filter(rule => rule.amountCents !== null).map(rule => rule.merchant)), [rules])
  const amountText = (rule: ListedRule) => (rule.amountCents === null ? (rule.platform ? 'Every payment' : rule.merchant !== '' && withAmountRules.has(rule.merchant) ? 'Any other amount' : 'Any amount') : `${rule.direction === 'credit' ? '+' : ''}${money.exact.format(rule.amountCents / 100)}`)

  function basis(rule: ListedRule) {
    const notes: string[] = []
    if (rule.merchant === '' && rule.learned) notes.push(rule.learned.choice === null ? `your ${rule.learned.total} choices on this account are split, so it isn't used` : `${rule.learned.agree} of ${rule.learned.total} of your choices on this account`)
    else if (rule.learned) notes.push(rule.learned.choice === null ? `your ${rule.learned.total} choices are split, no clear majority` : `${rule.learned.agree} of ${rule.learned.total} of your choices`)
    if (rule.differs && rule.learned) notes.push(rule.learned.choice ? `your choices lean to ${optionFor(rule.learned.choice)?.label ?? 'another category'}` : 'your recent choices differ')
    if (rule.status === 'learned' && rule.platform && rule.amountCents !== null && rule.amountCents / 100 > platformLimit) notes.push('not used: over your limit, set it to use it')
    if (rule.choice && !optionFor(rule.choice)) notes.push('its category was deleted')
    return notes.length ? notes.join('; ') : '—'
  }

  if (applying) return <ApplyRule applying={applying} transactions={transactions} optionFor={optionFor} act={act} pending={pending} onDone={() => setApplying(null)}/>

  return <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
    <section className="import-modal wallet-import-wide" role="dialog" aria-label="Category rules" onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">IMPORTS</p>
      <h2>Category rules</h2>
      <p>When you import a statement, these rules fill in categories, top to bottom. Rules you set come first, and learning never changes them. Learned rules come from your own choices, and anything unclear is left uncategorized. Venmo, Zelle, PayPal, Cash App and UPI only match on an exact amount. A rule for everything else on an account only applies when no merchant rule does.</p>
      {notice && <p className={`settings-notice ${notice.type}`} role="status">{notice.text}</p>}

      <form className="rules-limit" onSubmit={event => { event.preventDefault(); act(() => savePlatformLimit(limitAmount)) }}>
        <label htmlFor="platform-limit">Leave Venmo-style payments above</label>
        <span className="rules-limit-input"><span>{money.symbol}</span><input id="platform-limit" inputMode="decimal" aria-label="Amount limit for payment apps" value={limit} onChange={event => setLimit(event.target.value.replace(/[^0-9.]/g, ''))} required/></span>
        <span>for me</span>
        <button type="submit" className="btn secondary" disabled={pending || !limitValid || limitAmount === platformLimit}>Save</button>
      </form>

      {statusLabels.length > 0 && <section className="rules-statuses" aria-label="Bank statuses">
        <strong>Bank statuses</strong>
        {statusLabels.map(({ source, status, label }) => <div key={statusKey(source, status)}>
          <span>“{statusName(status)}” from {source}</span>
          <select aria-label={`What to do with ${statusName(status)} from ${source}`} value={label} disabled={pending} onChange={event => act(() => saveStatusLabel(source, status, event.target.value as StatusLabel))}>
            <option value="import">Always import</option><option value="skip">Always skip</option>
          </select>
          <button type="button" className="text-button" disabled={pending} aria-label={`Remove your choice for ${statusName(status)} from ${source}`} onClick={() => act(() => saveStatusLabel(source, status, null))}>Remove</button>
        </div>)}
      </section>}

      <div className="rules-toolbar">
        <label className="rules-search"><Icon name="search" size={15}/><input type="search" placeholder="Find a merchant" aria-label="Find a merchant" value={search} onChange={event => setSearch(event.target.value)}/></label>
        <button type="button" className="btn secondary" onClick={() => setAdding(value => !value)} aria-expanded={adding}>{adding ? 'Cancel' : 'Add a rule'}</button>
      </div>

      {adding && <form className="rules-add" onSubmit={event => { event.preventDefault(); if (draftValid) addRule() }}>
        <label><span>Merchant</span><input value={draft.merchant} onChange={event => setDraft({ ...draft, merchant: event.target.value })} placeholder={draft.account ? 'Empty for everything else' : 'e.g. Costco or Venmo'}/></label>
        <label><span>Exact amount{draftPlatform ? '' : ' (optional)'}</span><input inputMode="decimal" aria-label="Exact amount" value={draft.amount} disabled={draftWholeAccount} onChange={event => setDraft({ ...draft, amount: event.target.value })} placeholder={draftPlatform ? 'Needed for payment apps' : 'Any amount'}/></label>
        <label><span>Account</span><Dropdown ariaLabel="Account for the new rule" options={accountOptions} value={draft.account} onChange={account => setDraft({ ...draft, account })}/></label>
        <label><span>Category</span><Dropdown ariaLabel="Category for the new rule" options={options} value={draft.choice} placeholder="Choose…" onChange={choice => setDraft({ ...draft, choice })}/></label>
        <button type="submit" className="btn primary" disabled={pending || !draftValid}>Add rule</button>
      </form>}

      <div className="wallet-import-table rules-table">
        <table>
          <thead><tr><th>Applies to</th><th className="amount">Amount</th><th>Category</th><th className="rules-basis">Based on</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={5} className="wallet-muted">{rules.length ? 'No rules match.' : 'No rules yet. Categorize a few transactions, or add a rule.'}</td></tr>}
            {visible.map(rule => {
              const option = optionFor(rule.choice)
              const name = `${rule.merchant === '' ? `everything else on ${rule.label}` : rule.label}${rule.amountCents === null ? '' : ` ${money.exact.format(rule.amountCents / 100)}`}${rule.accountId !== null && rule.merchant !== '' ? ` on ${scopeOf(rule)}` : ''}`
              return <tr key={rule.key} className={`rules-row ${rule.status}`}>
                <td>
                  <strong>{rule.merchant === '' ? `Everything else on ${rule.label}` : rule.label}</strong>
                  <em className={`rules-status ${rule.status}`}>{STATUS_LABELS[rule.status]}</em>
                  {rule.accountId !== null && rule.merchant !== '' && <small className="rules-scope">on {scopeOf(rule)}</small>}
                </td>
                <td className="amount">{amountText(rule)}</td>
                <td>
                  {rule.platform && rule.amountCents === null
                    ? <span className="wallet-muted">Never filled in</span>
                    : <Dropdown
                      variant="pill"
                      color={option?.color}
                      ariaLabel={`Category for ${name}`}
                      options={options}
                      value={rule.status === 'off' ? '' : rule.choice ?? ''}
                      placeholder={rule.status === 'off' ? 'Off' : 'Choose…'}
                      onChange={choice => pin(rule, rule.merchant === '' ? `everything else on ${rule.label}` : rule.label, choice)}
                    />}
                </td>
                <td className="rules-basis">{basis(rule)}</td>
                <td className="rules-actions">
                  {rule.status === 'off'
                    ? <button type="button" className="text-button" disabled={pending} onClick={() => act(() => removeRuleEdit(target(rule)))} aria-label={`Turn on ${name}`}>Turn on</button>
                    : rule.status === 'pinned'
                      ? <button type="button" className="text-button" disabled={pending} onClick={() => act(() => removeRuleEdit(target(rule)))} aria-label={`Remove your rule for ${name}`}>{rule.learned ? 'Use learned' : 'Remove'}</button>
                      : <button type="button" className="text-button" disabled={pending} onClick={() => act(() => saveRuleEdit({ ...target(rule), choice: null }))} aria-label={`Turn off ${name}`}>Turn off</button>}
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <p className="settings-note">A rule turned off never fills a category in, and stays off until you turn it on. Changing a rule only affects future imports, unless you also update existing transactions when asked.</p>
      <div className="modal-actions"><button className="btn primary" onClick={onClose}>Done</button></div>
    </section>
  </div>
}

/** After pinning a rule: the transactions it covers that have another category, to update too. */
function ApplyRule({ applying, transactions, optionFor, act, pending, onDone }: {
  applying: Applying
  transactions: TransactionData[]
  optionFor: (choice: string | null) => DropdownOption | undefined
  act: Act
  pending: boolean
  onDone: () => void
}) {
  const money = useMoney()
  const matches = transactions.filter(t => matchesRule(applying.rule, t) && choiceOf(t) !== applying.choice)
  // Rows whose category you chose yourself start unticked: you may have had a reason.
  const [selected, setSelected] = useState(() => new Set(matches.filter(t => !t.manual).map(t => t.id)))
  const category = optionFor(applying.choice)
  const toggle = (id: number) => setSelected(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  return <div className="modal-backdrop" onMouseDown={() => !pending && onDone()}>
    <section className="import-modal wallet-import-wide" role="dialog" aria-label="Update existing transactions" onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onDone} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">CATEGORY RULES</p>
      <h2>Update existing transactions too?</h2>
      <p>Future imports will put <strong>{applying.label}</strong>{applying.rule.amountCents !== null && <> at {money.exact.format(applying.rule.amountCents / 100)}</>} in <strong style={{ color: category?.color }}>{category?.label}</strong>. These {matches.length} transaction{matches.length === 1 ? ' has' : 's have'} another category now. Ones you categorized yourself start unticked.</p>
      <div className="wallet-import-table">
        <table>
          <thead><tr><th/><th>Date</th><th>Description</th><th>Current category</th><th className="amount">Amount</th></tr></thead>
          <tbody>{matches.map(t => {
            const current = optionFor(choiceOf(t))
            return <tr key={t.id} className="wallet-similar-row" onClick={() => toggle(t.id)}>
              <td><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} onClick={event => event.stopPropagation()} aria-label={`Update ${t.description} on ${formatDay(t.date)}`}/></td>
              <td>{formatDay(t.date)}</td>
              <td>{t.merchant || t.description}{t.manual && <em className="wallet-similar-badge">set by you</em>}</td>
              <td>{current?.label ?? 'Uncategorized'}</td>
              <td className={`amount ${t.direction === 'credit' ? 'wallet-credit' : ''}`}><strong>{t.direction === 'credit' ? '+' : ''}{money.exact.format(t.amount)}</strong></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <div className="modal-actions">
        <button className="btn secondary" onClick={onDone}>Only future imports</button>
        <button className="btn primary" disabled={pending || !selected.size} onClick={() => act(() => categorizeTransactions([...selected], applying.choice), onDone)}>
          {selected.size ? `Update ${selected.size} transaction${selected.size === 1 ? '' : 's'}` : 'Select transactions to update'}
        </button>
      </div>
    </section>
  </div>
}
