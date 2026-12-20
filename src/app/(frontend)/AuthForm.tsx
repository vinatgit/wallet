'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { walletDesktop } from '@/lib/desktop-bridge'
import { CURRENCIES, DEFAULT_CURRENCY } from '@/lib/money'
import { createAccountAction, signInAction, type AuthState } from './auth-actions'

// The sign-in and create-account forms. The autocomplete values let Safari and iCloud Keychain
// offer to save the password, and fill it in (with Face ID or Touch ID) next time.
//
// In the Mac app, where Safari's autofill isn't available, Wallet itself can save the sign-in for
// Touch ID (see desktop/main.cjs): a checkbox when you sign in, and a Touch ID button after that.

export default function AuthForm({ mode }: { mode: 'sign-in' | 'create' }) {
  const create = mode === 'create'
  const [state, action, pending] = useActionState<AuthState, FormData>(create ? createAccountAction : signInAction, {})
  const form = useRef<HTMLFormElement>(null)
  const email = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const [touchId, setTouchId] = useState<{ available: boolean; savedEmail: string | null }>({ available: false, savedEmail: null })
  const [saveForTouchId, setSaveForTouchId] = useState(true)
  const [touchIdNote, setTouchIdNote] = useState('')
  const usedTouchId = useRef(false)
  const autoPrompted = useRef(false)

  async function signInWithTouchId() {
    const login = await walletDesktop()?.touchId.unlock()
    if (!login || !form.current || !email.current || !password.current) return
    email.current.value = login.email
    password.current.value = login.password
    usedTouchId.current = true
    form.current.requestSubmit()
  }

  // In the Mac app: is Touch ID available, and is a sign-in saved? If so, ask for it straight away.
  useEffect(() => {
    const desktop = walletDesktop()
    if (!desktop) return
    void desktop.touchId.status().then(status => {
      setTouchId(status)
      if (!create && status.savedEmail && !autoPrompted.current) {
        autoPrompted.current = true
        void signInWithTouchId()
      }
    })
  }, [create])

  // A sign-in that failed isn't saved. If the saved one failed (e.g. the password was changed), forget it.
  useEffect(() => {
    if (!state.error) return
    const desktop = walletDesktop()
    void desktop?.touchId.discard()
    if (usedTouchId.current) {
      usedTouchId.current = false
      void desktop?.touchId.forget()
      setTouchId(current => ({ ...current, savedEmail: null }))
      setTouchIdNote('The sign-in saved for Touch ID no longer works. Sign in with your password to save it again.')
    }
  }, [state])

  const offerToSave = touchId.available && !touchId.savedEmail
  return (
    <main className="auth-page">
      <form
        ref={form}
        className="auth-card"
        action={action}
        onSubmit={() => {
          setTouchIdNote('')
          if (offerToSave && saveForTouchId && email.current && password.current) void walletDesktop()?.touchId.stage(email.current.value, password.current.value)
        }}
      >
        <div className="brand auth-brand"><img className="brand-mark" src="/icon.svg" alt="" width={34} height={34}/><span>Wallet</span></div>
        <h1>{create ? 'Create your account' : 'Sign in'}</h1>
        <p className="subtitle">{create ? 'Your data stays on this computer. You’ll use this email and password to sign in.' : 'Welcome back.'}</p>
        {(touchIdNote || state.error) && <p className="auth-error" role="alert">{touchIdNote || state.error}</p>}
        {create && <label><span>Name</span><input name="name" autoComplete="name" defaultValue={state.name} required autoFocus/></label>}
        <label><span>Email</span><input ref={email} name="email" type="email" autoComplete={create ? 'email' : 'username'} defaultValue={state.email} required autoFocus={!create} autoCapitalize="none" spellCheck={false}/></label>
        <label><span>Password</span><input ref={password} name="password" type="password" autoComplete={create ? 'new-password' : 'current-password'} minLength={create ? 8 : undefined} required/></label>
        {create && <label><span>Confirm password</span><input name="confirmPassword" type="password" autoComplete="new-password" required/></label>}
        {create && <label>
          <span>Home currency</span>
          <select name="currency" defaultValue={state.currency || DEFAULT_CURRENCY} required>
            {CURRENCIES.map(currency => <option key={currency.code} value={currency.code}>{currency.code} · {currency.name}</option>)}
          </select>
          <small className="auth-hint">All amounts are shown in this currency. It can’t be changed later.</small>
        </label>}
        {offerToSave && <label className="auth-check"><input type="checkbox" checked={saveForTouchId} onChange={event => setSaveForTouchId(event.target.checked)}/><span>Use Touch ID to sign in next time</span></label>}
        <button className="btn primary full" type="submit" disabled={pending}>{pending ? (create ? 'Creating…' : 'Signing in…') : create ? 'Create account' : 'Sign in'}</button>
        {!create && touchId.savedEmail && <button className="btn secondary full" type="button" disabled={pending} onClick={() => void signInWithTouchId()}>Sign in with Touch ID</button>}
      </form>
    </main>
  )
}
