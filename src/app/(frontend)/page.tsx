import config from '@payload-config'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import { getDb } from '@/db'
import { loadWalletData } from '@/lib/wallet-data'
import WalletApp from './WalletApp'

// Read the database on every request instead of freezing data into the build.
export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const payload = await getPayload({ config })

  // Financial data is private: require the admin login.
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) redirect('/admin/login?redirect=%2F')

  const data = await loadWalletData(getDb())
  const name = typeof user.name === 'string' ? user.name.trim() : ''
  const email = typeof user.email === 'string' ? user.email : ''
  return <WalletApp data={data} userName={name} userEmail={email} />
}
