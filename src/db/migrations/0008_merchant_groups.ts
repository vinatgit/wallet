import type { Migration } from '../migrate'

// Merchant groups you set yourself (see merchantGroups in src/db/schema.ts).
export const merchantGroups: Migration = {
  name: '0008_merchant_groups',
  up: async tx => {
    await tx.execute('CREATE TABLE `merchant_groups` (`merchant` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `updated_at` text DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\')) NOT NULL, `created_at` text DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\')) NOT NULL)')
  },
}
