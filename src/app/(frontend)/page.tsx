import config from '@payload-config'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import { getDb } from '@/db'
import { accountCount } from '@/lib/auth'
import { currentAccount } from '@/lib/session'
import { loadWalletData } from '@/lib/wallet-data'
import WalletApp from './WalletApp'

// Read the database on every request instead of freezing data into the build.
export const dynamic = 'force-dynamic'

export default async function HomePage() {
  // Payload still owns the migrations until it is removed: starting it brings the database up to date.
  await getPayload({ config })

  // Financial data is private: require a sign-in, or the account to be created on first launch.
  const account = await currentAccount()
  if (!account) redirect((await accountCount(getDb())) ? '/login' : '/create-account')

  const data = await loadWalletData(getDb())
  return <WalletApp data={data} userName={account.name} userEmail={account.email}/>
}
