'use client'

import { useState } from 'react'
import type { AccountData } from '@/lib/wallet-data'
import { CURRENCIES } from '@/lib/money'
import { changePassword, savePlatformLimit, updateFinancialAccount, updateProfile, type ActionResult } from './actions'
import Dropdown from './Dropdown'
import { useMoney } from './money'
import { Icon } from './ui'

type Act = (action: () => Promise<ActionResult>, onSuccess?: () => void) => void

function Dialog({ label, title, onClose, pending, children }: { label: string; title: string; onClose: () => void; pending: boolean; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={() => !pending && onClose()}>
    <section className="import-modal" role="dialog" aria-label={title} onMouseDown={event => event.stopPropagation()}>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="x"/></button>
      <p className="section-label">{label}</p>
      <h2>{title}</h2>
      {children}
    </section>
  </div>
}

/** Your name, email and password: the details you sign in with. */
export function ProfileDialog({ name, email, notice, onClose, act, pending }: { name: string; email: string; notice: { type: 'ok' | 'error'; text: string } | null; onClose: () => void; act: Act; pending: boolean }) {
  const [details, setDetails] = useState({ name, email })
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' })
  const mismatch = passwords.confirm !== '' && passwords.next !== passwords.confirm
  const { currency } = useMoney()
  const currencyName = CURRENCIES.find(c => c.code === currency)?.name
  return <Dialog label="YOUR ACCOUNT" title="Your details" onClose={onClose} pending={pending}>
    <p>Your name is used to recognise transfers between your own accounts when you import a statement.</p>
    {notice && <p className={`settings-notice ${notice.type}`} role="status">{notice.text}</p>}
    <form className="liability-form settings-form" onSubmit={event => { event.preventDefault(); act(() => updateProfile(details)) }}>
      <label className="wide"><span>Name</span><input name="name" autoComplete="name" value={details.name} onChange={event => setDetails({ ...details, name: event.target.value })} required/></label>
      <label className="wide"><span>Email</span><input name="email" type="email" autoComplete="username" value={details.email} onChange={event => setDetails({ ...details, email: event.target.value })} required/></label>
      <label className="wide"><span>Home currency</span><input value={currencyName ? `${currency} · ${currencyName}` : currency} readOnly disabled/><small className="settings-hint">Chosen when the account was created. It can’t be changed.</small></label>
      <div className="wide settings-actions"><button className="btn secondary" type="submit" disabled={pending || (details.name === name && details.email === email)}>Save details</button></div>
    </form>
    <form className="liability-form settings-form" onSubmit={event => { event.preventDefault(); act(() => changePassword(passwords.current, passwords.next), () => setPasswords({ current: '', next: '', confirm: '' })) }}>
      {/* Lets password managers tie the new password to your email. */}
      <input type="email" autoComplete="username" value={details.email} readOnly hidden/>
      <label className="wide"><span>Current password</span><input type="password" autoComplete="current-password" value={passwords.current} onChange={event => setPasswords({ ...passwords, current: event.target.value })} required/></label>
      <label><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={passwords.next} onChange={event => setPasswords({ ...passwords, next: event.target.value })} required/></label>
      <label><span>Confirm new password</span><input type="password" autoComplete="new-password" value={passwords.confirm} onChange={event => setPasswords({ ...passwords, confirm: event.target.value })} required/></label>
      {mismatch && <small className="wide wallet-danger-text">The two passwords don’t match.</small>}
      <div className="wide settings-actions"><button className="btn secondary" type="submit" disabled={pending || mismatch || !passwords.current || passwords.next.length < 8}>Change password</button></div>
    </form>
    <p className="settings-note">Changing your password signs you out on your other devices.</p>
    <div className="modal-actions"><button className="btn primary" onClick={onClose}>Done</button></div>
  </Dialog>
}

/** How imports pick categories, and the one part of it you set: the limit for payment apps. */
export function CategoryRulesDialog({ platformLimit, onClose, act, pending }: { platformLimit: number; onClose: () => void; act: Act; pending: boolean }) {
  const money = useMoney()
  const [limit, setLimit] = useState(String(platformLimit))
  const amount = Number(limit)
  const valid = limit.trim() !== '' && Number.isFinite(amount) && amount >= 0
  return <Dialog label="IMPORTS" title="Category rules" onClose={onClose} pending={pending}>
    <p>When you import a statement, Wallet fills in a category only where your own past choices are clear. Anything else is left uncategorized for you.</p>
    <ul className="settings-list">
      <li><strong>A merchant and an exact amount</strong> you have categorized the same way at least twice, like a regular {money.exact.format(79.99)} charge.</li>
      <li><strong>A merchant in general</strong>, when at least three in four of your choices for it agree.</li>
      <li><strong>Venmo, Zelle, PayPal, Cash App and UPI</strong> only ever match on the exact amount, because the name says nothing about what a payment was for.</li>
    </ul>
    <form onSubmit={event => { event.preventDefault(); act(() => savePlatformLimit(amount), onClose) }}>
      <div className="liability-form settings-form">
        <label className="wide"><span>Leave Venmo-style payments above this amount ({money.symbol}) for me</span><input inputMode="decimal" aria-label="Amount limit for payment apps" value={limit} onChange={event => setLimit(event.target.value.replace(/[^0-9.]/g, ''))} required/></label>
      </div>
      <p className="settings-note">Larger payments are rarer and matter more, so they always come in uncategorized.</p>
      <div className="modal-actions">
        <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn primary" disabled={pending || !valid || amount === platformLimit}>{pending ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </Dialog>
}

const ACCOUNT_TYPES = [
  { value: 'checking', label: 'Checking account' },
  { value: 'savings', label: 'Savings account' },
  { value: 'credit-card', label: 'Credit card' },
  { value: 'cash', label: 'Cash' },
  { value: 'brokerage', label: 'Brokerage' },
]

/** A bank or card account's name, bank, type and last four digits. */
export function EditAccountDialog({ account, onClose, act, pending }: { account: AccountData; onClose: () => void; act: Act; pending: boolean }) {
  const [draft, setDraft] = useState({ nickname: account.nickname, institution: account.institution, accountType: account.accountType as string, lastFour: account.lastFour })
  return <Dialog label="ACCOUNT" title={`Edit ${account.nickname}`} onClose={onClose} pending={pending}>
    <form onSubmit={event => { event.preventDefault(); act(() => updateFinancialAccount(account.id, draft), onClose) }}>
      <div className="liability-form">
        <label className="wide"><span>Nickname</span><input value={draft.nickname} onChange={event => setDraft({ ...draft, nickname: event.target.value })} required/></label>
        <label className="wide"><span>Bank or institution</span><input value={draft.institution} onChange={event => setDraft({ ...draft, institution: event.target.value })} required/></label>
        <label><span>Type</span><Dropdown ariaLabel="Account type" options={ACCOUNT_TYPES} value={draft.accountType} onChange={value => setDraft({ ...draft, accountType: value })}/></label>
        <label><span>Last four digits</span><input inputMode="numeric" maxLength={4} value={draft.lastFour} onChange={event => setDraft({ ...draft, lastFour: event.target.value.replace(/\D/g, '') })} placeholder="Optional"/></label>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </Dialog>
}
