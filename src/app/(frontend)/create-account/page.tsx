import { redirect } from 'next/navigation'
import { getDb } from '@/db'
import { accountCount } from '@/lib/auth'
import AuthForm from '../AuthForm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Create account · Wallet' }

// Only on first launch: once the account exists, this page sends you to sign in.
export default async function CreateAccountPage() {
  if (await accountCount(getDb())) redirect('/login')
  return <AuthForm mode="create"/>
}
