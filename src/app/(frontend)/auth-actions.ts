'use server'

import { redirect } from 'next/navigation'
import { getDb } from '@/db'
import { accountCount, createAccount, signIn } from '@/lib/auth'
import { endSession, startSession } from '@/lib/session'

export type AuthState = { error?: string; email?: string; name?: string; currency?: string }

const field = (form: FormData, name: string) => String(form.get(name) ?? '')

export async function signInAction(_: AuthState, form: FormData): Promise<AuthState> {
  const email = field(form, 'email')
  try {
    const account = await signIn(getDb(), email, field(form, 'password'))
    await startSession(account.id)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not sign in.', email }
  }
  redirect('/')
}

export async function createAccountAction(_: AuthState, form: FormData): Promise<AuthState> {
  const name = field(form, 'name')
  const email = field(form, 'email')
  const currency = field(form, 'currency')
  try {
    if (field(form, 'password') !== field(form, 'confirmPassword')) throw new Error('The two passwords don’t match.')
    const account = await createAccount(getDb(), { name, email, password: field(form, 'password'), currency })
    await startSession(account.id)
  } catch (error) {
    // Someone created the account in the meantime: go to sign in.
    if (error instanceof Error && error.message.includes('already has an account') && (await accountCount(getDb())) > 0) redirect('/login')
    return { error: error instanceof Error ? error.message : 'Could not create the account.', name, email, currency }
  }
  redirect('/')
}

export async function signOutAction() {
  await endSession()
  redirect('/login')
}
