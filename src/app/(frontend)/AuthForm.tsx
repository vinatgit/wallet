'use client'

import { useActionState } from 'react'
import { createAccountAction, signInAction, type AuthState } from './auth-actions'

// The sign-in and create-account forms. The autocomplete values let Safari and iCloud Keychain
// offer to save the password, and fill it in (with Face ID or Touch ID) next time.

export default function AuthForm({ mode }: { mode: 'sign-in' | 'create' }) {
  const create = mode === 'create'
  const [state, action, pending] = useActionState<AuthState, FormData>(create ? createAccountAction : signInAction, {})
  return (
    <main className="auth-page">
      <form className="auth-card" action={action}>
        <div className="brand auth-brand"><img className="brand-mark" src="/icon.svg" alt="" width={34} height={34}/><span>Wallet</span></div>
        <h1>{create ? 'Create your account' : 'Sign in'}</h1>
        <p className="subtitle">{create ? 'Your data stays on this computer. You’ll use this email and password to sign in.' : 'Welcome back.'}</p>
        {state.error && <p className="auth-error" role="alert">{state.error}</p>}
        {create && <label><span>Name</span><input name="name" autoComplete="name" defaultValue={state.name} required autoFocus/></label>}
        <label><span>Email</span><input name="email" type="email" autoComplete={create ? 'email' : 'username'} defaultValue={state.email} required autoFocus={!create} autoCapitalize="none" spellCheck={false}/></label>
        <label><span>Password</span><input name="password" type="password" autoComplete={create ? 'new-password' : 'current-password'} minLength={create ? 8 : undefined} required/></label>
        {create && <label><span>Confirm password</span><input name="confirmPassword" type="password" autoComplete="new-password" required/></label>}
        <button className="btn primary full" type="submit" disabled={pending}>{pending ? (create ? 'Creating…' : 'Signing in…') : create ? 'Create account' : 'Sign in'}</button>
      </form>
    </main>
  )
}
