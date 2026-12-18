import type { Migration } from '../migrate'

// Wallet's tables, as of the move away from Payload.
//
// - A new, empty database gets every table created here.
// - A database from a Payload version of Wallet already has these tables, with your data. They
//   are kept as they are. Payload's own tables (its history of every save, its sessions,
//   preferences, document locks and migration log) are dropped, and the admins table loses
//   Payload's unused password-reset columns. A copy of the database is saved first (see migrate.ts).

/** The last migration Payload-era Wallet ran. A database without it is from an older version. */
const LAST_PAYLOAD_MIGRATION = '20261028_061322_tax_returns'

const now = "DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL"

const ADMINS = [
  `CREATE TABLE \`admins\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`name\` text,
  \`email\` text NOT NULL,
  \`hash\` text,
  \`salt\` text,
  \`login_attempts\` numeric DEFAULT 0,
  \`lock_until\` text,
  \`updated_at\` text ${now},
  \`created_at\` text ${now}
)`,
  'CREATE UNIQUE INDEX `admins_email_idx` ON `admins` (`email`)',
]

// The same definitions Payload's migrations produced, so new and upgraded databases match.
const DATA_TABLES = [
  `CREATE TABLE \`media\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`alt\` text NOT NULL,
  \`updated_at\` text ${now},
  \`created_at\` text ${now},
  \`url\` text,
  \`thumbnail_u_r_l\` text,
  \`filename\` text,
  \`mime_type\` text,
  \`filesize\` numeric,
  \`width\` numeric,
  \`height\` numeric,
  \`original_filename\` text,
  \`original_url\` text,
  \`original_mime_type\` text,
  \`original_filesize\` numeric,
  \`original_width\` numeric,
  \`original_height\` numeric,
  \`original_prefix\` text,
  \`original__objectkey\` text,
  \`focal_x\` numeric,
  \`focal_y\` numeric
)`,
  `CREATE TABLE \`financial_accounts\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`nickname\` text NOT NULL,
  \`institution\` text NOT NULL,
  \`account_type\` text NOT NULL,
  \`last_four\` text,
  \`currency\` text DEFAULT 'USD' NOT NULL,
  \`active\` integer DEFAULT true,
  \`updated_at\` text ${now},
  \`created_at\` text ${now}
)`,
  `CREATE TABLE \`expense_categories\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`color\` text DEFAULT '#80969b' NOT NULL,
  \`active\` integer DEFAULT true,
  \`updated_at\` text ${now},
  \`created_at\` text ${now}
)`,
  `CREATE TABLE \`statements\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`display_name\` text NOT NULL,
  \`account_id\` integer NOT NULL,
  \`file_id\` integer NOT NULL,
  \`period_start\` text NOT NULL,
  \`period_end\` text NOT NULL,
  \`status\` text DEFAULT 'pending' NOT NULL,
  \`imported_count\` numeric DEFAULT 0,
  \`skipped_count\` numeric DEFAULT 0,
  \`updated_at\` text ${now},
  \`created_at\` text ${now},
  FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (\`file_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
)`,
  `CREATE TABLE \`transactions\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`account_id\` integer NOT NULL,
  \`statement_id\` integer,
  \`date\` text NOT NULL,
  \`description\` text NOT NULL,
  \`merchant\` text,
  \`amount\` numeric NOT NULL,
  \`direction\` text NOT NULL,
  \`kind\` text NOT NULL,
  \`category_id\` integer,
  \`transfer_account_id\` integer,
  \`transfer_pair_key\` text,
  \`external_id\` text,
  \`notes\` text,
  \`updated_at\` text ${now},
  \`created_at\` text ${now},
  \`bank_category\` text,
  FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (\`statement_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (\`category_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (\`transfer_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
)`,
  `CREATE TABLE \`holdings\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`name\` text NOT NULL,
  \`side\` text NOT NULL,
  \`holding_type\` text NOT NULL,
  \`institution\` text,
  \`account_id\` integer,
  \`closed\` integer DEFAULT false,
  \`notes\` text,
  \`updated_at\` text ${now},
  \`created_at\` text ${now},
  FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
)`,
  `CREATE TABLE \`holding_balances\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`holding_id\` integer NOT NULL,
  \`year\` numeric NOT NULL,
  \`as_of\` text NOT NULL,
  \`value\` numeric NOT NULL,
  \`updated_at\` text ${now},
  \`created_at\` text ${now},
  FOREIGN KEY (\`holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null
)`,
  `CREATE TABLE \`tax_returns\` (
  \`id\` integer PRIMARY KEY NOT NULL,
  \`year\` numeric NOT NULL,
  \`wages\` numeric,
  \`interest_income\` numeric,
  \`capital_gains\` numeric,
  \`tax_paid\` numeric,
  \`notes\` text,
  \`updated_at\` text ${now},
  \`created_at\` text ${now}
)`,
  `CREATE TABLE \`tax_returns_other_income\` (
  \`_order\` integer NOT NULL,
  \`_parent_id\` integer NOT NULL,
  \`id\` text PRIMARY KEY NOT NULL,
  \`label\` text NOT NULL,
  \`amount\` numeric NOT NULL,
  FOREIGN KEY (\`_parent_id\`) REFERENCES \`tax_returns\`(\`id\`) ON UPDATE no action ON DELETE cascade
)`,
  'CREATE INDEX `media_updated_at_idx` ON `media` (`updated_at`)',
  'CREATE INDEX `media_created_at_idx` ON `media` (`created_at`)',
  'CREATE UNIQUE INDEX `media_filename_idx` ON `media` (`filename`)',
  'CREATE INDEX `media_original_original_filename_idx` ON `media` (`original_filename`)',
  'CREATE INDEX `financial_accounts_updated_at_idx` ON `financial_accounts` (`updated_at`)',
  'CREATE INDEX `financial_accounts_created_at_idx` ON `financial_accounts` (`created_at`)',
  'CREATE UNIQUE INDEX `expense_categories_name_idx` ON `expense_categories` (`name`)',
  'CREATE INDEX `expense_categories_updated_at_idx` ON `expense_categories` (`updated_at`)',
  'CREATE INDEX `expense_categories_created_at_idx` ON `expense_categories` (`created_at`)',
  'CREATE INDEX `statements_account_idx` ON `statements` (`account_id`)',
  'CREATE INDEX `statements_file_idx` ON `statements` (`file_id`)',
  'CREATE INDEX `statements_updated_at_idx` ON `statements` (`updated_at`)',
  'CREATE INDEX `statements_created_at_idx` ON `statements` (`created_at`)',
  'CREATE INDEX `transactions_account_idx` ON `transactions` (`account_id`)',
  'CREATE INDEX `transactions_statement_idx` ON `transactions` (`statement_id`)',
  'CREATE INDEX `transactions_date_idx` ON `transactions` (`date`)',
  'CREATE INDEX `transactions_category_idx` ON `transactions` (`category_id`)',
  'CREATE INDEX `transactions_transfer_account_idx` ON `transactions` (`transfer_account_id`)',
  'CREATE INDEX `transactions_transfer_pair_key_idx` ON `transactions` (`transfer_pair_key`)',
  'CREATE INDEX `transactions_external_id_idx` ON `transactions` (`external_id`)',
  'CREATE INDEX `transactions_updated_at_idx` ON `transactions` (`updated_at`)',
  'CREATE INDEX `transactions_created_at_idx` ON `transactions` (`created_at`)',
  'CREATE INDEX `holdings_account_idx` ON `holdings` (`account_id`)',
  'CREATE INDEX `holdings_updated_at_idx` ON `holdings` (`updated_at`)',
  'CREATE INDEX `holdings_created_at_idx` ON `holdings` (`created_at`)',
  'CREATE INDEX `holding_balances_holding_idx` ON `holding_balances` (`holding_id`)',
  'CREATE INDEX `holding_balances_year_idx` ON `holding_balances` (`year`)',
  'CREATE INDEX `holding_balances_updated_at_idx` ON `holding_balances` (`updated_at`)',
  'CREATE INDEX `holding_balances_created_at_idx` ON `holding_balances` (`created_at`)',
  'CREATE UNIQUE INDEX `tax_returns_year_idx` ON `tax_returns` (`year`)',
  'CREATE INDEX `tax_returns_updated_at_idx` ON `tax_returns` (`updated_at`)',
  'CREATE INDEX `tax_returns_created_at_idx` ON `tax_returns` (`created_at`)',
  'CREATE INDEX `tax_returns_other_income_order_idx` ON `tax_returns_other_income` (`_order`)',
  'CREATE INDEX `tax_returns_other_income_parent_id_idx` ON `tax_returns_other_income` (`_parent_id`)',
]

/** The tables Wallet keeps. Everything else in a Payload-era database was Payload's. */
export const WALLET_TABLES = [
  'admins', 'media', 'financial_accounts', 'expense_categories', 'statements', 'transactions',
  'holdings', 'holding_balances', 'tax_returns', 'tax_returns_other_income',
]

export const baseline: Migration = {
  name: '0001_baseline',
  async up(tx) {
    const tables = (await tx.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).rows.map(row => String(row.name))

    if (!tables.includes('financial_accounts')) {
      for (const statement of [...DATA_TABLES, ...ADMINS]) await tx.execute(statement)
      return
    }

    if (!tables.includes('payload_migrations')) throw new Error('This database has Wallet tables but no record of how they were made, so it was left as it is.')
    const ran = (await tx.execute('SELECT name FROM payload_migrations')).rows.map(row => String(row.name))
    if (!ran.includes(LAST_PAYLOAD_MIGRATION)) {
      throw new Error('This database is from an older version of Wallet. Open it once with Wallet 1.0.1 so it finishes updating, then try again.')
    }

    // Payload's tables: history of every save, sessions, preferences, locks, migration log.
    for (const table of tables) {
      if (!WALLET_TABLES.includes(table) && table !== 'wallet_migrations') await tx.execute(`DROP TABLE \`${table}\``)
    }

    // The account, without Payload's password-reset columns. Password hashes carry over unchanged.
    await tx.execute('ALTER TABLE `admins` RENAME TO `admins_payload`')
    for (const index of (await tx.execute("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'admins_payload' AND sql IS NOT NULL")).rows) {
      await tx.execute(`DROP INDEX \`${String(index.name)}\``)
    }
    for (const statement of ADMINS) await tx.execute(statement)
    await tx.execute(`INSERT INTO \`admins\` (id, name, email, hash, salt, login_attempts, lock_until, updated_at, created_at)
      SELECT id, name, email, hash, salt, login_attempts, lock_until, updated_at, created_at FROM \`admins_payload\``)
    await tx.execute('DROP TABLE `admins_payload`')
  },
}
