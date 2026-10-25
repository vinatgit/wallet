import path from 'path'
import { fileURLToPath } from 'url'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import { Admins } from './collections/Admins'
import { Media } from './collections/Media'
import {
  AssetSnapshots,
  CapitalGainRecords,
  ExpenseCategories,
  FinancialAccounts,
  IncomeTaxRecords,
  LiabilityAccounts,
  LiabilitySnapshots,
  Statements,
  Transactions,
} from './collections/Finance'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Admins.slug,
    importMap: { baseDir: path.resolve(dirname) },
  },
  collections: [
    Admins,
    Media,
    FinancialAccounts,
    ExpenseCategories,
    Statements,
    Transactions,
    LiabilityAccounts,
    LiabilitySnapshots,
    AssetSnapshots,
    IncomeTaxRecords,
    CapitalGainRecords,
  ],
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URI || 'file:./data/wallet.db' },
    migrationDir: path.resolve(dirname, 'migrations'),
    // Apply any pending migrations automatically when the production server starts.
    prodMigrations: migrations,
  }),
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  serverURL: process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
})
