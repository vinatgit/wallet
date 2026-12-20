import type { Migration } from '../migrate'

// Category rules you set can be limited to one account (see categoryRules in src/db/schema.ts).
// Existing rules apply to every account, as before.
export const accountRules: Migration = {
  name: '0006_account_rules',
  up: async tx => {
    await tx.execute('ALTER TABLE `category_rules` ADD `account_id` integer')
  },
}
