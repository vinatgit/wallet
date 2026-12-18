import { redirect } from 'next/navigation'
import { getDb } from '@/db'
import { accountCount } from '@/lib/auth'
import { currentAccount } from '@/lib/session'
import AuthForm from '../AuthForm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Sign in · Wallet' }

export default async function LoginPage() {
  if (!(await accountCount(getDb()))) redirect('/create-account')
  if (await currentAccount()) redirect('/')
  return <AuthForm mode="sign-in"/>
}
