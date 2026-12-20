import type { Migration } from '../migrate'

// The currency amounts are shown in. Wallets created before this keep showing dollars.
export const homeCurrency: Migration = {
  name: '0003_home_currency',
  up: async tx => {
    await tx.execute("ALTER TABLE `admins` ADD `currency` text DEFAULT 'USD' NOT NULL")
  },
}
