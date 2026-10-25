import config from '@payload-config'
import { getPayload } from 'payload'
import WalletApp from './WalletApp'

// Read the database on every request instead of freezing data into the build.
export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const payload = await getPayload({ config })
  const categories = await payload.find({
    collection: 'expense-categories',
    limit: 100,
    overrideAccess: true,
    sort: 'name',
  })
  return <WalletApp categories={categories.docs.map(category => ({ name: category.name, color: category.color }))} />
}
