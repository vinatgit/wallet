'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addDays } from '@/lib/account-freshness'
import type { AccountMatches, BankData, BanksData, HeldData } from '@/lib/bank-sync'
import type { AccountData, TransactionData } from '@/lib/wallet-data'
import { checkBankSignIn, disconnectPlaidBank, matchBankAccounts, removePlaidKeys, resolveDuplicates, savePlaidKeys, startBankSignIn } from './bank-actions'
import type { ActionResult } from './actions'
import Dropdown, { type DropdownOption } from './Dropdown'
import { useMoney } from './money'
import { Dialog } from './SettingsDialogs'
import { Icon, formatDay } from './ui'

// The screens for bank sync through Plaid (src/lib/bank-sync.ts): setting up your keys, signing in
// to a bank, matching its accounts, reviewing possible duplicates, and the Connected banks panel.

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

/** Connections Plaid's free Trial plan covers. */
const FREE_CONNECTIONS = 10
const POLL_MS = 3000
/** Banks ask for your permission again about once a year; say so this many days ahead. */
const CONSENT_NOTICE_DAYS = 30

const ACCOUNT_TYPES: Record<AccountData['accountType'], string> = { 'credit-card': 'Credit card', checking: 'Checking', savings: 'Savings', cash: 'Cash', brokerage: 'Brokerage' }
const withDigits = (name: string, lastFour: string) => (lastFour ? `${name} •• ${lastFour}` : name)
const plural = (count: number, word: string) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`

/** "today, 9:12 AM" or "Dec 30, 2026". */
function when(iso: string) {
  const time = new Date(iso)
  return time.toDateString() === new Date().toDateString()
    ? `today, ${time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
    : time.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** What to do in the bank dialog: connect a new bank, sign in to one again, or choose what it syncs. */
export type BankTask =
  | { type: 'connect' }
  | { type: 'keys' }
  /** Your keys were saved on another computer: enter them again, then connect again. */
  | { type: 'restore' }
  | { type: 'sign-in'; bankId: number }
  | { type: 'accounts'; bankId: number }

// ---------- What needs you ----------

type Problem = { flag: string; text: string; button: string; task: BankTask | 'sync' }

/** What's wrong with a bank's connection and how to fix it, or null when it works. */
export function bankProblem(bank: BankData): Problem | null {
  const since = bank.syncedAt ? ` It last synced ${when(bank.syncedAt)}.` : ''
  if (bank.status === 'login') return { flag: 'Sign in again', text: `${bank.name} stopped sharing with Plaid.${since} Sign in again to catch up. It doesn’t use another connection.`, button: 'Sign in again', task: { type: 'sign-in', bankId: bank.id } }
  if (bank.status === 'gone') return { flag: 'Disconnected', text: `This connection was ended outside Wallet, for example at my.plaid.com.${since} Connect ${bank.name} again to keep syncing.`, button: 'Connect again', task: { type: 'connect' } }
  if (bank.status === 'keys') return { flag: 'Check Plaid keys', text: `Plaid didn’t accept your keys.${since} If you made a new secret at Plaid, paste it in Wallet.`, button: 'Update keys', task: { type: 'keys' } }
  if (bank.status === 'unreadable') return { flag: 'Set up again', text: `This computer can’t read your saved Plaid keys. They stay behind when Wallet moves to another computer. Enter them again, then connect ${bank.name} again.`, button: 'Set up again', task: { type: 'restore' } }
  if (bank.status === 'stale') return { flag: 'Can’t reach bank', text: `Plaid hasn’t been reachable for a week.${since} Try again, or import statements until it works.`, button: 'Try again', task: 'sync' }
  if (!bank.accounts.some(account => account.accountId !== null)) return { flag: 'Nothing synced yet', text: `${bank.name} is connected. Choose which accounts to sync.`, button: 'Choose accounts', task: { type: 'accounts', bankId: bank.id } }
  return null
}

/** How many rows banks add to Accounts to check. */
export const bankChecks = (banks: BanksData) => banks.list.filter(bankProblem).length + (banks.held.length ? 1 : 0)

/** Rows for Accounts to check: banks that stopped syncing, and possible duplicates. */
export function BankCheckRows({ banks, accounts, onTask, onSync, onReview, onImport }: {
  banks: BanksData
  accounts: AccountData[]
  onTask: (task: BankTask) => void
  onSync: () => void
  onReview: () => void
  onImport: (accountId?: number) => void
}) {
  const heldAccounts = accounts.filter(account => banks.held.some(item => item.accountId === account.id))
  return <>
    {banks.list.map(bank => {
      const problem = bankProblem(bank)
      if (!problem) return null
      const { task } = problem
      const matched = bank.accounts.filter(account => account.accountId !== null)
      return <li key={`bank-${bank.id}`}>
        <div>
          <strong>{bank.name} <span className="account-flag broken">{problem.flag}</span></strong>
          <span>{problem.text}{bank.status !== 'active' && bank.status !== 'stale' && matched.length > 0 && ' Until then, you can import its statements.'}</span>
        </div>
        <div className="account-check-actions">
          <button type="button" className="btn primary" onClick={() => (task === 'sync' ? onSync() : onTask(task))}>{problem.button}</button>
          {bank.status !== 'active' && matched.length > 0 && <button type="button" className="btn secondary" onClick={() => onImport(matched.length === 1 ? matched[0].accountId! : undefined)}>Import statement</button>}
        </div>
      </li>
    })}
    {banks.held.length > 0 && <li>
      <div>
        <strong>{plural(banks.held.length, 'possible duplicate')} <span className="account-flag behind">Not imported</span></strong>
        <span>{heldAccounts.map(account => account.nickname).join(', ')}: {banks.held.length === 1 ? 'this looks like a transaction' : 'these look like transactions'} you already have.</span>
      </div>
      <div className="account-check-actions"><button type="button" className="btn secondary" onClick={onReview}>Review</button></div>
    </li>}
  </>
}

// ---------- Connected banks ----------

export function ConnectedBanks({ banks, accounts, syncing, onSync, onTask, act, pending }: {
  banks: BanksData
  accounts: AccountData[]
  syncing: boolean
  onSync: () => void
  onTask: (task: BankTask) => void
  act: Act
  pending: boolean
}) {
  const [disconnecting, setDisconnecting] = useState<BankData | null>(null)
  if (!banks.hasKeys && !banks.list.length) return null
  const nameOf = (id: number | null) => accounts.find(account => account.id === id)
  return <section className="panel connected-banks" aria-label="Connected banks">
    <div className="panel-heading">
      <div><p className="section-label">PLAID</p><h3>Connected banks</h3></div>
      <div className="connected-banks-actions">
        {banks.list.length > 0 && <button type="button" className="text-button" disabled={syncing} onClick={onSync}>{syncing ? 'Syncing…' : 'Sync now'}</button>}
        <button type="button" className="text-button" onClick={() => onTask({ type: 'keys' })}>Plaid keys</button>
      </div>
    </div>
    {banks.list.length === 0 && <p className="wallet-muted">Your keys are saved. Connect a bank to start syncing.</p>}
    {banks.list.map(bank => {
      const problem = bankProblem(bank)
      const synced = bank.accounts.filter(account => account.accountId !== null).map(account => nameOf(account.accountId)).filter(account => account !== undefined)
      const renewSoon = !problem && bank.consentExpires !== '' && Date.parse(bank.consentExpires) - Date.now() < CONSENT_NOTICE_DAYS * 86_400_000
      const details = [
        synced.map(account => withDigits(account.nickname, account.lastFour)).join(', ') || 'No accounts chosen',
        bank.syncedAt && `Synced ${when(bank.syncedAt)}`,
        bank.collecting && 'Plaid is still collecting older transactions',
      ].filter(Boolean)
      return <div className="bank-row" key={bank.id}>
        <span className="account-logo"><Icon name="link"/></span>
        <div>
          <strong>{bank.name} <span className={`account-flag ${problem ? 'broken' : 'synced'}`}>{problem?.flag ?? (bank.collecting || !bank.syncedAt ? 'Getting history' : 'Up to date')}</span></strong>
          <span>{details.join(' · ')}</span>
          {renewSoon && <span>{bank.name} will ask you to sign in again on {formatDay(bank.consentExpires)}. You can do it now.</span>}
        </div>
        <div className="bank-row-actions">
          {(bank.status === 'login' || renewSoon) && <button type="button" className="text-button" onClick={() => onTask({ type: 'sign-in', bankId: bank.id })}>Sign in again</button>}
          {(bank.status === 'active' || bank.status === 'stale') && <button type="button" className="text-button" aria-label={`Choose ${bank.name} accounts`} onClick={() => onTask({ type: 'accounts', bankId: bank.id })}>Accounts</button>}
          <button type="button" className="text-button wallet-danger-text" aria-label={`Disconnect ${bank.name}`} onClick={() => setDisconnecting(bank)}>Disconnect</button>
        </div>
      </div>
    })}
    <p className="settings-note">{plural(banks.connectionsUsed, 'bank connection')} used so far. Plaid’s free plan covers {FREE_CONNECTIONS}, and disconnecting a bank doesn’t give one back.</p>
    {disconnecting && <DisconnectDialog bank={disconnecting} act={act} pending={pending} onClose={() => setDisconnecting(null)}/>}
  </section>
}

function DisconnectDialog({ bank, act, pending, onClose }: { bank: BankData; act: Act; pending: boolean; onClose: () => void }) {
  const [deleteToo, setDeleteToo] = useState(false)
  const count = bank.accounts.reduce((total, account) => total + account.fromPlaid, 0)
  return <Dialog label="CONNECTED BANKS" title={`Disconnect ${bank.name}?`} onClose={onClose} pending={pending}>
    <p>Plaid loses its access to {bank.name}, and nothing new comes in. Your accounts stay, and you can import statements into them again.</p>
    <div className="bank-note warm"><div>Disconnecting doesn’t give the connection back: connecting {bank.name} again uses another of Plaid’s {FREE_CONNECTIONS} free ones.{bank.status === 'login' && ' Signing in again doesn’t.'}</div></div>
    {count > 0 && <label className="bank-check"><input type="checkbox" checked={deleteToo} onChange={event => setDeleteToo(event.target.checked)}/><span>Also delete the {plural(count, 'transaction')} Plaid brought in, with their categories</span></label>}
    <div className="modal-actions">
      <button type="button" className="btn secondary" onClick={onClose} disabled={pending}>Cancel</button>
      <button type="button" className="btn wallet-danger" disabled={pending} onClick={() => act(() => disconnectPlaidBank(bank.id, deleteToo), onClose)}>{pending ? 'Disconnecting…' : deleteToo ? `Disconnect and delete ${count.toLocaleString('en-US')}` : 'Disconnect'}</button>
    </div>
  </Dialog>
}

// ---------- Connecting ----------

/** Takes you through a task: keys if they're missing, your bank's sign-in, then matching its accounts. */
export function BankDialog({ task, banks, accounts, transactions, onClose, onSync }: {
  task: BankTask
  banks: BanksData
  accounts: AccountData[]
  transactions: TransactionData[]
  onClose: () => void
  /** Syncs right away. */
  onSync: () => void
}) {
  const router = useRouter()
  const [step, setStep] = useState<'keys' | 'sign-in' | 'accounts'>(() =>
    task.type === 'keys' || task.type === 'restore' || (task.type === 'connect' && !banks.hasKeys) ? 'keys' : task.type === 'accounts' ? 'accounts' : 'sign-in')
  const [bankId, setBankId] = useState<number | null>('bankId' in task ? task.bankId : null)
  const bank = banks.list.find(item => item.id === bankId)

  if (step === 'keys') return <KeysStep banks={banks} onClose={onClose} onSaved={() => {
    router.refresh()
    if (task.type !== 'keys') return setStep('sign-in')
    if (banks.list.length) onSync()
    onClose()
  }}/>
  if (step === 'sign-in') return <SignInStep bank={bank} banks={banks} onClose={onClose} onDone={id => {
    router.refresh()
    if (task.type === 'sign-in') {
      onSync()
      return onClose()
    }
    setBankId(id)
    setStep('accounts')
  }}/>
  // The bank arrives with the refresh.
  if (!bank) return <Dialog label="CONNECTED" title="Getting your accounts…" onClose={onClose} pending={false}><div className="bank-spinner" role="status" aria-label="Loading"/></Dialog>
  return <AccountsStep key={bank.accounts.map(account => account.id).join()} bank={bank} banks={banks} accounts={accounts} transactions={transactions} onClose={onClose}
    onShareMore={() => setStep('sign-in')}
    onSaved={() => { router.refresh(); onSync(); onClose() }}/>
}

const External = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children} ↗</a>

function KeysStep({ banks, onClose, onSaved }: { banks: BanksData; onClose: () => void; onSaved: () => void }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const submit = (action: () => Promise<ActionResult>, onSuccess: () => void) => startTransition(async () => {
    setError('')
    const result = await action()
    if (result.ok) onSuccess()
    else setError(result.error)
  })
  return <Dialog label={banks.hasKeys ? 'PLAID KEYS' : 'CONNECT A BANK'} title={banks.hasKeys ? 'Change your Plaid keys' : 'Set up Plaid'} onClose={onClose} pending={pending} className="bank-modal">
    <p>Plaid fetches transactions from US banks. Wallet uses your own free Plaid account, so you only do this once.</p>
    <form onSubmit={event => { event.preventDefault(); submit(() => savePlaidKeys({ clientId, secret }), onSaved) }}>
      <ol className="bank-steps">
        <li><div><strong>Create a Plaid account</strong><span>Sign up at <External href="https://dashboard.plaid.com/signup">dashboard.plaid.com/signup</External> and confirm your email.</span></div></li>
        <li><div><strong>Apply for the free Trial plan</strong><span>Fill in <External href="https://dashboard.plaid.com/trial-plan">Plaid’s Trial form</External> and describe it as a personal finance app for yourself. Plaid checks your identity, which can take a few days. The plan covers {FREE_CONNECTIONS} bank connections.</span></div></li>
        <li><div><strong>Copy your keys</strong><span>In Plaid, open <External href="https://dashboard.plaid.com/developers/keys">Developers → Keys</External>. Copy the <b>client_id</b> and the <b>Production</b> secret, not the Sandbox one.</span></div></li>
        <li><div><strong>Paste them here</strong>
          <div className="liability-form">
            <label className="wide"><span>Client ID</span><input value={clientId} onChange={event => setClientId(event.target.value)} autoComplete="off" spellCheck={false} required/></label>
            <label className="wide"><span>Production secret</span><input type="password" value={secret} onChange={event => setSecret(event.target.value)} autoComplete="off" required/></label>
          </div>
        </div></li>
      </ol>
      {error && <div className="import-error" role="alert">{error}</div>}
      <div className="bank-note"><Icon name="lock"/><div>Your keys are encrypted with this computer’s keychain and only ever sent to Plaid. Your bank password never reaches Wallet. Plaid does see the transactions it fetches.</div></div>
      <div className="modal-actions">
        {banks.hasKeys && !banks.list.length && <button type="button" className="text-button wallet-danger-text" disabled={pending} onClick={() => submit(removePlaidKeys, () => { router.refresh(); onClose() })}>Remove keys</button>}
        <button type="button" className="btn secondary" onClick={onClose} disabled={pending}>Cancel</button>
        <button type="submit" className="btn primary" disabled={pending || !clientId.trim() || !secret.trim()}>{pending ? 'Checking…' : 'Check and save keys'}</button>
      </div>
    </form>
  </Dialog>
}

function SignInStep({ bank, banks, onClose, onDone }: { bank: BankData | undefined; banks: BanksData; onClose: () => void; onDone: (bankId: number) => void }) {
  const [url, setUrl] = useState('')
  const [left, setLeft] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(false)
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone })

  async function start() {
    setUrl('')
    setError('')
    setLeft(false)
    const result = await startBankSignIn(bank?.id ?? null)
    if (!result.ok) return setError(result.error)
    setUrl(result.url)
    window.open(result.url, '_blank', 'noopener')
  }
  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
    // Once, when this step opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!url) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      const answer = await checkBankSignIn().catch(() => null)
      if (stopped) return
      if (answer?.ok && answer.result.state === 'done') return done.current(answer.result.bankId)
      if (answer?.ok && answer.result.state === 'none') {
        setUrl('')
        return setError('This sign-in has expired. Start it again.')
      }
      setLeft(Boolean(answer?.ok && answer.result.state === 'left'))
      setError(answer && !answer.ok ? answer.error : '')
      timer = setTimeout(check, POLL_MS)
    }
    timer = setTimeout(check, POLL_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [url])

  return <Dialog label={bank ? bank.name.toUpperCase() : 'CONNECT A BANK'} title="Finish in your browser" onClose={onClose} pending={false}>
    <div className="bank-waiting" role="status">
      {error && !url ? <p>{error}</p> : left
        ? <><strong>You closed the page before finishing</strong><p>Nothing was connected. Start again when you’re ready.</p></>
        : <><div className="bank-spinner"/><strong>{url ? 'Waiting for you to sign in to your bank…' : 'Opening Plaid…'}</strong>
          <p>Plaid opens in your browser. {bank ? `Sign in to ${bank.name}` : 'Choose your bank, sign in'}, and pick the accounts to share. Then come back here. Wallet continues by itself.</p></>}
      {error && url && <p className="wallet-danger-text">{error}</p>}
      {left || (error && !url)
        ? <button type="button" className="btn primary" onClick={start}>Try again</button>
        : url && <a className="text-button" href={url} target="_blank" rel="noreferrer">Open the page again</a>}
    </div>
    <div className="bank-note warm"><div>{bank
      ? 'This repairs the connection you have, so it doesn’t use another one.'
      : <>This uses 1 of Plaid’s {FREE_CONNECTIONS} free connections ({banks.connectionsUsed} used so far). One connection covers every account under the same bank login.
        {banks.list.length > 0 && <> To add an account at {banks.list.map(item => item.name).join(' or ')}, use <b>Accounts</b> beside it instead.</>}</>}</div></div>
    <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button></div>
  </Dialog>
}

// ---------- Matching accounts ----------

const NOT_SYNCED = 'none'
const NEW = 'new'

function AccountsStep({ bank, banks, accounts, transactions, onClose, onShareMore, onSaved }: {
  bank: BankData
  banks: BanksData
  accounts: AccountData[]
  transactions: TransactionData[]
  onClose: () => void
  onShareMore: () => void
  onSaved: () => void
}) {
  const { currency } = useMoney()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  // Accounts another working bank fills can't be chosen here.
  const taken = new Set(banks.list.filter(other => other.id !== bank.id && other.status === 'active').flatMap(other => other.accounts.map(account => account.accountId)))
  const available = accounts.filter(account => !account.closed && !taken.has(account.id))
  const usable = (account: BankData['accounts'][number]) => !account.currency || account.currency === currency
  const first = !bank.accounts.some(account => account.accountId !== null)

  // '' until you choose. Only an account with the same last four digits and type is filled in for you.
  const [choices, setChoices] = useState<Record<number, string>>(() => {
    const linked = new Set(bank.accounts.map(account => account.accountId))
    return Object.fromEntries(bank.accounts.map(account => {
      if (account.accountId !== null) return [account.id, String(account.accountId)]
      if (!usable(account)) return [account.id, NOT_SYNCED]
      const same = available.filter(item => account.lastFour && item.lastFour === account.lastFour && !linked.has(item.id) && (item.accountType === 'credit-card') === (account.accountType === 'credit-card'))
      if (same.length === 1) return [account.id, String(same[0].id)]
      return [account.id, first ? (available.length ? '' : NEW) : NOT_SYNCED]
    }))
  })
  const choose = (id: number, choice: string) => setChoices(current => ({ ...current, [id]: choice }))

  const latest = new Map<number, string>()
  for (const t of transactions) if (t.accountId !== null && t.date > (latest.get(t.accountId) ?? '')) latest.set(t.accountId, t.date)

  function explain(account: BankData['accounts'][number]) {
    const choice = choices[account.id]
    if (choice === '') return 'Choose an account to see where it starts.'
    const before = accounts.find(item => item.id === account.accountId)
    if (choice === NOT_SYNCED) return before ? <>Stops syncing. What’s already in {before.nickname} stays.</> : null
    if (String(account.accountId) === choice) return 'Already syncing.'
    const moves = before && account.fromPlaid > 0 && <> The {plural(account.fromPlaid, 'transaction')} Plaid brought into {before.nickname} come out of it, and are fetched again here.</>
    if (choice === NEW) return <>New in Wallet, so it brings in <strong>all the history Plaid has</strong>, up to 24 months.{moves}</>
    const into = accounts.find(item => String(item.id) === choice)
    const last = into && latest.get(into.id)
    return last
      ? <>Starts <strong>{formatDay(addDays(last, 1))}</strong>, the day after your latest transaction in {into.nickname}.{moves}</>
      : <>{into?.nickname} is empty, so it brings in <strong>all the history Plaid has</strong>, up to 24 months.{moves}</>
  }

  const unanswered = bank.accounts.find(account => choices[account.id] === '')
  const counts = new Map<string, number>()
  for (const choice of Object.values(choices)) if (Number(choice)) counts.set(choice, (counts.get(choice) ?? 0) + 1)
  const twice = accounts.find(account => (counts.get(String(account.id)) ?? 0) > 1)

  const save = () => startTransition(async () => {
    setError('')
    const matches: AccountMatches = Object.fromEntries(bank.accounts.map(account => {
      const choice = choices[account.id]
      return [account.id, choice === NOT_SYNCED ? null : choice === NEW ? 'new' : Number(choice)]
    }))
    const result = await matchBankAccounts(bank.id, matches)
    if (result.ok) onSaved()
    else setError(result.error)
  })

  return <Dialog label={first ? `${bank.name.toUpperCase()} CONNECTED` : bank.name.toUpperCase()} title={first ? 'Match your accounts' : 'Choose what to sync'} onClose={onClose} pending={pending} className="bank-modal wide">
    <p>Choose which Wallet account each one belongs to. Wallet only brings in what you don’t already have.</p>
    {bank.accounts.length === 0 && <p className="wallet-muted">{bank.name} didn’t share any bank account or credit card.</p>}
    {bank.accounts.map(account => {
      const choice = choices[account.id]
      const label = withDigits(account.name, account.lastFour)
      const options: DropdownOption[] = [
        ...available.map(item => ({ value: String(item.id), label: withDigits(item.nickname, item.lastFour) })),
        { value: NEW, label: '+ New account' },
        { value: NOT_SYNCED, label: 'Not synced' },
      ]
      const note = explain(account)
      return <div className={`bank-match ${choice === NOT_SYNCED ? 'off' : ''} ${choice === '' ? 'open' : ''}`} key={account.id} role="group" aria-label={label}>
        <input type="checkbox" aria-label={`Sync ${label}`} checked={choice !== NOT_SYNCED} disabled={!usable(account)}
          onChange={event => choose(account.id, event.target.checked ? (account.accountId !== null ? String(account.accountId) : available.length ? '' : NEW) : NOT_SYNCED)}/>
        <div><b>{label}</b><small>{ACCOUNT_TYPES[account.accountType]} at {bank.name}</small></div>
        {usable(account)
          ? <Dropdown ariaLabel={`Wallet account for ${label}`} options={options} value={choice} placeholder="Choose an account" onChange={value => choose(account.id, value)}/>
          : <small>In {account.currency}, so it can’t be synced</small>}
        {note && <div className="bank-match-note">{note}</div>}
      </div>
    })}
    <button type="button" className="text-button bank-share-more" disabled={pending} onClick={onShareMore}>Don’t see an account? Share more from {bank.name}</button>
    {(error || twice) && <div className="import-error" role="alert">{error || `${twice!.nickname} can sync with only one account.`}</div>}
    <div className="bank-note"><Icon name="lock"/><div>While an account is synced, you can’t import statements into it. This avoids counting anything twice.</div></div>
    <div className="modal-actions">
      <button type="button" className="btn secondary" onClick={onClose} disabled={pending}>Cancel</button>
      <button type="button" className="btn primary" disabled={pending || Boolean(unanswered || twice) || !bank.accounts.length} onClick={save}>{pending ? 'Saving…' : unanswered ? `Choose an account for ${unanswered.lastFour ? `•• ${unanswered.lastFour}` : unanswered.name}` : 'Save and sync'}</button>
    </div>
  </Dialog>
}

// ---------- Possible duplicates ----------

export function DuplicatesDialog({ held, accounts, act, pending, onClose }: { held: HeldData[]; accounts: AccountData[]; act: Act; pending: boolean; onClose: () => void }) {
  const money = useMoney()
  const [adding, setAdding] = useState<Set<string>>(() => new Set())
  const add = held.filter(item => adding.has(item.plaidId)).map(item => item.plaidId)
  const skip = held.filter(item => !adding.has(item.plaidId)).map(item => item.plaidId)
  const choose = (id: string, on: boolean) => setAdding(current => {
    const next = new Set(current)
    if (on) next.add(id)
    else next.delete(id)
    return next
  })
  const accountOf = (id: number) => {
    const account = accounts.find(item => item.id === id)
    return account ? withDigits(account.nickname, account.lastFour) : ''
  }
  const names = [...new Set(held.map(item => accountOf(item.accountId)))]
  return <Dialog label={names.length === 1 ? names[0].toUpperCase() : 'SYNCED BY PLAID'} title="Possible duplicates" onClose={onClose} pending={pending} className="bank-modal wide">
    <p>Plaid sent these, but you already have a transaction for the same amount within 2 days. They stay out unless you import them.</p>
    {held.map(({ plaidId, accountId, row, match }) => {
      const on = adding.has(plaidId)
      const amount = `${row.direction === 'credit' ? '+' : ''}${money.exact.format(row.amount)}`
      return <div className="bank-duplicate" key={plaidId} role="group" aria-label={`${row.description}, ${amount}`}>
        <div><em>FROM PLAID</em><span>{formatDay(row.date)}</span><span>{row.description}</span><b>{amount}</b></div>
        <div><em>IN WALLET</em><span>{formatDay(match.date)}</span><span>{match.description}</span><b>{amount}</b></div>
        <div className="bank-duplicate-choice">
          <span>{names.length > 1 && `${accountOf(accountId)}. `}{on ? 'Will be imported as a separate transaction.' : 'Won’t be imported.'}</span>
          <div className="period-toggle">
            <button type="button" className={on ? '' : 'active'} aria-pressed={!on} onClick={() => choose(plaidId, false)}>Skip</button>
            <button type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => choose(plaidId, true)}>Import anyway</button>
          </div>
        </div>
      </div>
    })}
    <div className="modal-actions">
      <button type="button" className="btn secondary" onClick={onClose} disabled={pending}>Later</button>
      <button type="button" className="btn primary" disabled={pending} onClick={() => act(() => resolveDuplicates({ add, skip }), onClose)}>{pending ? 'Saving…' : [skip.length && `Skip ${skip.length}`, add.length && `import ${add.length}`].filter(Boolean).join(', ').replace(/^i/, 'I')}</button>
    </div>
  </Dialog>
}
