import config from '@payload-config'
import { getPayload } from 'payload'
import WalletApp from './WalletApp'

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
