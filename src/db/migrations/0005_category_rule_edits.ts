import type { Migration } from '../migrate'

// The rules you set yourself in Category rules (see categoryRules in src/db/schema.ts).
export const categoryRuleEdits: Migration = {
  name: '0005_category_rule_edits',
  up: async tx => {
    await tx.execute('CREATE TABLE `category_rules` (`id` integer PRIMARY KEY NOT NULL, `merchant` text NOT NULL, `direction` text, `amount_cents` integer, `choice` text, `updated_at` text DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\')) NOT NULL, `created_at` text DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\')) NOT NULL)')
  },
}
