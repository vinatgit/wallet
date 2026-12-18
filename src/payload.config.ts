import path from 'path'
import { fileURLToPath } from 'url'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import { Admins } from './collections/Admins'
import { Media } from './collections/Media'
import {
  ExpenseCategories,
  FinancialAccounts,
  HoldingBalances,
  Holdings,
  Statements,
  TaxReturns,
  Transactions,
} from './collections/Finance'
import { migrations } from './migrations'
import { extraTrustedOrigins } from './lib/trusted-origins'

// The address you open the app at (e.g. http://wallet.localhost, or the desktop app's
// http://127.0.0.1:<port>). The admin panel isn't pinned to it: with serverURL unset, it calls the
// API on whatever address the page was opened at. WALLET_URL is read first because Next.js may
// inline NEXT_PUBLIC_* values at build time, and the desktop app only knows its port at launch.
const appURL = process.env.WALLET_URL || process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
const port = process.env.WALLET_PORT && process.env.WALLET_PORT !== '80' ? `:${process.env.WALLET_PORT}` : ''
// Pages allowed to use the login cookie: the app's own address, localhost on the same port, and
// extra addresses such as the one a phone uses on the same Wi-Fi (see src/lib/trusted-origins.ts).
const trustedOrigins = [...new Set([appURL, `http://localhost${port}`, `http://127.0.0.1${port}`, ...extraTrustedOrigins()])]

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
    Holdings,
    HoldingBalances,
    TaxReturns,
  ],
  db: sqliteAdapter({
    client: { url: process.env.DATABASE_URI || 'file:./data/wallet.db' },
    migrationDir: path.resolve(dirname, 'migrations'),
    // Apply any pending migrations automatically when the production server starts.
    prodMigrations: migrations,
  }),
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  csrf: trustedOrigins,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
})
