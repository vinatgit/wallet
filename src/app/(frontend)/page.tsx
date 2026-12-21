import { redirect } from 'next/navigation'
import { getDb } from '@/db'
import { accountCount } from '@/lib/auth'
import { currentAccount } from '@/lib/session'
import { loadWalletData } from '@/lib/wallet-data'
import { MoneyProvider } from './money'
import WalletApp from './WalletApp'

// Read the database on every request instead of freezing data into the build.
export const dynamic = 'force-dynamic'

export default async function HomePage() {
  // Financial data is private: require a sign-in, or the account to be created on first launch.
  const account = await currentAccount()
  if (!account) redirect((await accountCount(getDb())) ? '/login' : '/create-account')

  const data = await loadWalletData(getDb())
  return <MoneyProvider currency={account.currency}><WalletApp data={data} userName={account.name} userEmail={account.email} version={process.env.WALLET_VERSION || null}/></MoneyProvider>
}
