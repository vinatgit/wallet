import type { Migration } from '../migrate'

// Bank sync through Plaid (see src/lib/bank-sync.ts). Existing transactions all came from
// statements, so they start without a source or a Plaid id.
const timestamps = "`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL, `created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL"

export const plaid: Migration = {
  name: '0010_plaid',
  up: async tx => {
    await tx.execute(`CREATE TABLE \`plaid_banks\` (\`id\` integer PRIMARY KEY NOT NULL, \`item_id\` text NOT NULL, \`institution_id\` text, \`name\` text NOT NULL, \`access_token\` text NOT NULL, \`cursor\` text, \`status\` text DEFAULT 'active' NOT NULL, \`history_ready\` integer DEFAULT 0 NOT NULL, \`attempted_at\` text, \`synced_at\` text, \`data_through\` text, \`consent_expires_at\` text, ${timestamps})`)
    await tx.execute('CREATE UNIQUE INDEX `plaid_banks_item_id_idx` ON `plaid_banks` (`item_id`)')
    await tx.execute(`CREATE TABLE \`plaid_accounts\` (\`id\` integer PRIMARY KEY NOT NULL, \`bank_id\` integer NOT NULL, \`plaid_account_id\` text NOT NULL, \`name\` text NOT NULL, \`last_four\` text, \`account_type\` text NOT NULL, \`currency\` text, \`account_id\` integer, \`start_date\` text, ${timestamps})`)
    await tx.execute('CREATE UNIQUE INDEX `plaid_accounts_plaid_account_id_idx` ON `plaid_accounts` (`plaid_account_id`)')
    await tx.execute('CREATE UNIQUE INDEX `plaid_accounts_account_id_idx` ON `plaid_accounts` (`account_id`)')
    await tx.execute(`CREATE TABLE \`plaid_held\` (\`plaid_id\` text PRIMARY KEY NOT NULL, \`account_id\` integer NOT NULL, \`transaction_id\` integer NOT NULL, \`status\` text NOT NULL, \`data\` text NOT NULL, ${timestamps})`)
    await tx.execute('ALTER TABLE `transactions` ADD `source` text')
    await tx.execute('ALTER TABLE `transactions` ADD `plaid_id` text')
    await tx.execute('CREATE UNIQUE INDEX `transactions_plaid_id_idx` ON `transactions` (`plaid_id`)')
  },
}
