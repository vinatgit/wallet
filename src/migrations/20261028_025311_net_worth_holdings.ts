import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Foreign keys off for the whole migration: dropping liability_snapshots after liability_accounts
  // otherwise fails on a new database with "no such table: main.liability_accounts".
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`holdings\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`side\` text NOT NULL,
  	\`holding_type\` text NOT NULL,
  	\`institution\` text,
  	\`account_id\` integer,
  	\`closed\` integer DEFAULT false,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`holdings_account_idx\` ON \`holdings\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`holdings_updated_at_idx\` ON \`holdings\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`holdings_created_at_idx\` ON \`holdings\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`holdings_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`holdings_rels_order_idx\` ON \`holdings_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`holdings_rels_parent_idx\` ON \`holdings_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`holdings_rels_path_idx\` ON \`holdings_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`holdings_rels_admins_id_idx\` ON \`holdings_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_holdings_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_name\` text NOT NULL,
  	\`version_side\` text NOT NULL,
  	\`version_holding_type\` text NOT NULL,
  	\`version_institution\` text,
  	\`version_account_id\` integer,
  	\`version_closed\` integer DEFAULT false,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_holdings_v_parent_idx\` ON \`_holdings_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_account_idx\` ON \`_holdings_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_updated_at_idx\` ON \`_holdings_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_version_version_created_at_idx\` ON \`_holdings_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_created_at_idx\` ON \`_holdings_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_updated_at_idx\` ON \`_holdings_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_holdings_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_holdings_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_holdings_v_rels_order_idx\` ON \`_holdings_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_rels_parent_idx\` ON \`_holdings_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_rels_path_idx\` ON \`_holdings_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_holdings_v_rels_admins_id_idx\` ON \`_holdings_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`holding_balances\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`holding_id\` integer NOT NULL,
  	\`year\` numeric NOT NULL,
  	\`as_of\` text NOT NULL,
  	\`value\` numeric NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`holding_balances_holding_idx\` ON \`holding_balances\` (\`holding_id\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_year_idx\` ON \`holding_balances\` (\`year\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_updated_at_idx\` ON \`holding_balances\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_created_at_idx\` ON \`holding_balances\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`holding_balances_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holding_balances\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`holding_balances_rels_order_idx\` ON \`holding_balances_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_rels_parent_idx\` ON \`holding_balances_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_rels_path_idx\` ON \`holding_balances_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`holding_balances_rels_admins_id_idx\` ON \`holding_balances_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_holding_balances_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_holding_id\` integer NOT NULL,
  	\`version_year\` numeric NOT NULL,
  	\`version_as_of\` text NOT NULL,
  	\`version_value\` numeric NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`holding_balances\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_holding_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_parent_idx\` ON \`_holding_balances_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_version_version_holding_idx\` ON \`_holding_balances_v\` (\`version_holding_id\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_version_version_year_idx\` ON \`_holding_balances_v\` (\`version_year\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_version_version_updated_at_idx\` ON \`_holding_balances_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_version_version_created_at_idx\` ON \`_holding_balances_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_created_at_idx\` ON \`_holding_balances_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_updated_at_idx\` ON \`_holding_balances_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_holding_balances_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_holding_balances_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_rels_order_idx\` ON \`_holding_balances_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_rels_parent_idx\` ON \`_holding_balances_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_rels_path_idx\` ON \`_holding_balances_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_holding_balances_v_rels_admins_id_idx\` ON \`_holding_balances_v_rels\` (\`admins_id\`);`)
  await db.run(sql`DROP TABLE \`liability_accounts\`;`)
  await db.run(sql`DROP TABLE \`liability_accounts_rels\`;`)
  await db.run(sql`DROP TABLE \`_liability_accounts_v\`;`)
  await db.run(sql`DROP TABLE \`_liability_accounts_v_rels\`;`)
  await db.run(sql`DROP TABLE \`liability_snapshots\`;`)
  await db.run(sql`DROP TABLE \`liability_snapshots_rels\`;`)
  await db.run(sql`DROP TABLE \`_liability_snapshots_v\`;`)
  await db.run(sql`DROP TABLE \`_liability_snapshots_v_rels\`;`)
  await db.run(sql`DROP TABLE \`asset_snapshots\`;`)
  await db.run(sql`DROP TABLE \`asset_snapshots_rels\`;`)
  await db.run(sql`DROP TABLE \`_asset_snapshots_v\`;`)
  await db.run(sql`DROP TABLE \`_asset_snapshots_v_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`media_id\` integer,
  	\`financial_accounts_id\` integer,
  	\`expense_categories_id\` integer,
  	\`statements_id\` integer,
  	\`transactions_id\` integer,
  	\`holdings_id\` integer,
  	\`holding_balances_id\` integer,
  	\`income_tax_records_id\` integer,
  	\`capital_gain_records_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`financial_accounts_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`expense_categories_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`statements_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holdings_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holding_balances_id\`) REFERENCES \`holding_balances\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`income_tax_records_id\`) REFERENCES \`income_tax_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`capital_gain_records_id\`) REFERENCES \`capital_gain_records\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  // holdings and holding_balances are new in this migration, so the old table has no columns to copy for them.
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "holdings_id", "holding_balances_id", "income_tax_records_id", "capital_gain_records_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", NULL, NULL, "income_tax_records_id", "capital_gain_records_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_admins_id_idx\` ON \`payload_locked_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_financial_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`financial_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_expense_categories_id_idx\` ON \`payload_locked_documents_rels\` (\`expense_categories_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_statements_id_idx\` ON \`payload_locked_documents_rels\` (\`statements_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_holdings_id_idx\` ON \`payload_locked_documents_rels\` (\`holdings_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_holding_balances_id_idx\` ON \`payload_locked_documents_rels\` (\`holding_balances_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_income_tax_records_id_idx\` ON \`payload_locked_documents_rels\` (\`income_tax_records_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_capital_gain_records_id_idx\` ON \`payload_locked_documents_rels\` (\`capital_gain_records_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`liability_accounts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`nickname\` text NOT NULL,
  	\`lender\` text NOT NULL,
  	\`liability_type\` text NOT NULL,
  	\`opened_at\` text,
  	\`closed_at\` text,
  	\`interest_rate\` numeric,
  	\`monthly_payment\` numeric,
  	\`status\` text DEFAULT 'active' NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`liability_accounts_updated_at_idx\` ON \`liability_accounts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`liability_accounts_created_at_idx\` ON \`liability_accounts\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`liability_accounts_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`liability_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`liability_accounts_rels_order_idx\` ON \`liability_accounts_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`liability_accounts_rels_parent_idx\` ON \`liability_accounts_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`liability_accounts_rels_path_idx\` ON \`liability_accounts_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`liability_accounts_rels_admins_id_idx\` ON \`liability_accounts_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_liability_accounts_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_nickname\` text NOT NULL,
  	\`version_lender\` text NOT NULL,
  	\`version_liability_type\` text NOT NULL,
  	\`version_opened_at\` text,
  	\`version_closed_at\` text,
  	\`version_interest_rate\` numeric,
  	\`version_monthly_payment\` numeric,
  	\`version_status\` text DEFAULT 'active' NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`liability_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_parent_idx\` ON \`_liability_accounts_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_version_version_updated_at_idx\` ON \`_liability_accounts_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_version_version_created_at_idx\` ON \`_liability_accounts_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_created_at_idx\` ON \`_liability_accounts_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_updated_at_idx\` ON \`_liability_accounts_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_liability_accounts_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_liability_accounts_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_rels_order_idx\` ON \`_liability_accounts_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_rels_parent_idx\` ON \`_liability_accounts_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_rels_path_idx\` ON \`_liability_accounts_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_liability_accounts_v_rels_admins_id_idx\` ON \`_liability_accounts_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`liability_snapshots\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`liability_id\` integer NOT NULL,
  	\`snapshot_date\` text NOT NULL,
  	\`remaining_principal\` numeric NOT NULL,
  	\`source_statement_id\` integer,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`liability_id\`) REFERENCES \`liability_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`source_statement_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`liability_snapshots_liability_idx\` ON \`liability_snapshots\` (\`liability_id\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_snapshot_date_idx\` ON \`liability_snapshots\` (\`snapshot_date\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_source_statement_idx\` ON \`liability_snapshots\` (\`source_statement_id\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_updated_at_idx\` ON \`liability_snapshots\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_created_at_idx\` ON \`liability_snapshots\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`liability_snapshots_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`liability_snapshots\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`liability_snapshots_rels_order_idx\` ON \`liability_snapshots_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_rels_parent_idx\` ON \`liability_snapshots_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_rels_path_idx\` ON \`liability_snapshots_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`liability_snapshots_rels_admins_id_idx\` ON \`liability_snapshots_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_liability_snapshots_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_liability_id\` integer NOT NULL,
  	\`version_snapshot_date\` text NOT NULL,
  	\`version_remaining_principal\` numeric NOT NULL,
  	\`version_source_statement_id\` integer,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`liability_snapshots\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_liability_id\`) REFERENCES \`liability_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_source_statement_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_parent_idx\` ON \`_liability_snapshots_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_version_version_liability_idx\` ON \`_liability_snapshots_v\` (\`version_liability_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_version_version_snapshot_date_idx\` ON \`_liability_snapshots_v\` (\`version_snapshot_date\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_version_version_source_statement_idx\` ON \`_liability_snapshots_v\` (\`version_source_statement_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_version_version_updated_at_idx\` ON \`_liability_snapshots_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_version_version_created_at_idx\` ON \`_liability_snapshots_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_created_at_idx\` ON \`_liability_snapshots_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_updated_at_idx\` ON \`_liability_snapshots_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_liability_snapshots_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_liability_snapshots_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_rels_order_idx\` ON \`_liability_snapshots_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_rels_parent_idx\` ON \`_liability_snapshots_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_rels_path_idx\` ON \`_liability_snapshots_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_liability_snapshots_v_rels_admins_id_idx\` ON \`_liability_snapshots_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`asset_snapshots\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`asset_type\` text NOT NULL,
  	\`snapshot_date\` text NOT NULL,
  	\`value\` numeric NOT NULL,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`asset_snapshots_snapshot_date_idx\` ON \`asset_snapshots\` (\`snapshot_date\`);`)
  await db.run(sql`CREATE INDEX \`asset_snapshots_updated_at_idx\` ON \`asset_snapshots\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`asset_snapshots_created_at_idx\` ON \`asset_snapshots\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`asset_snapshots_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`asset_snapshots\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`asset_snapshots_rels_order_idx\` ON \`asset_snapshots_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`asset_snapshots_rels_parent_idx\` ON \`asset_snapshots_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`asset_snapshots_rels_path_idx\` ON \`asset_snapshots_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`asset_snapshots_rels_admins_id_idx\` ON \`asset_snapshots_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_asset_snapshots_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_name\` text NOT NULL,
  	\`version_asset_type\` text NOT NULL,
  	\`version_snapshot_date\` text NOT NULL,
  	\`version_value\` numeric NOT NULL,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`asset_snapshots\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_parent_idx\` ON \`_asset_snapshots_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_version_version_snapshot_date_idx\` ON \`_asset_snapshots_v\` (\`version_snapshot_date\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_version_version_updated_at_idx\` ON \`_asset_snapshots_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_version_version_created_at_idx\` ON \`_asset_snapshots_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_created_at_idx\` ON \`_asset_snapshots_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_updated_at_idx\` ON \`_asset_snapshots_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_asset_snapshots_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_asset_snapshots_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_rels_order_idx\` ON \`_asset_snapshots_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_rels_parent_idx\` ON \`_asset_snapshots_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_rels_path_idx\` ON \`_asset_snapshots_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_asset_snapshots_v_rels_admins_id_idx\` ON \`_asset_snapshots_v_rels\` (\`admins_id\`);`)
  // Foreign keys off first: dropping these tables deletes their rows, which other tables point at.
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`DROP TABLE \`holdings\`;`)
  await db.run(sql`DROP TABLE \`holdings_rels\`;`)
  await db.run(sql`DROP TABLE \`_holdings_v\`;`)
  await db.run(sql`DROP TABLE \`_holdings_v_rels\`;`)
  await db.run(sql`DROP TABLE \`holding_balances\`;`)
  await db.run(sql`DROP TABLE \`holding_balances_rels\`;`)
  await db.run(sql`DROP TABLE \`_holding_balances_v\`;`)
  await db.run(sql`DROP TABLE \`_holding_balances_v_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	\`media_id\` integer,
  	\`financial_accounts_id\` integer,
  	\`expense_categories_id\` integer,
  	\`statements_id\` integer,
  	\`transactions_id\` integer,
  	\`liability_accounts_id\` integer,
  	\`liability_snapshots_id\` integer,
  	\`asset_snapshots_id\` integer,
  	\`income_tax_records_id\` integer,
  	\`capital_gain_records_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`financial_accounts_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`expense_categories_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`statements_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`liability_accounts_id\`) REFERENCES \`liability_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`liability_snapshots_id\`) REFERENCES \`liability_snapshots\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`asset_snapshots_id\`) REFERENCES \`asset_snapshots\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`income_tax_records_id\`) REFERENCES \`income_tax_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`capital_gain_records_id\`) REFERENCES \`capital_gain_records\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "liability_accounts_id", "liability_snapshots_id", "asset_snapshots_id", "income_tax_records_id", "capital_gain_records_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", NULL, NULL, NULL, "income_tax_records_id", "capital_gain_records_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_admins_id_idx\` ON \`payload_locked_documents_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_financial_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`financial_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_expense_categories_id_idx\` ON \`payload_locked_documents_rels\` (\`expense_categories_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_statements_id_idx\` ON \`payload_locked_documents_rels\` (\`statements_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_transactions_id_idx\` ON \`payload_locked_documents_rels\` (\`transactions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_liability_accounts_id_idx\` ON \`payload_locked_documents_rels\` (\`liability_accounts_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_liability_snapshots_id_idx\` ON \`payload_locked_documents_rels\` (\`liability_snapshots_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_asset_snapshots_id_idx\` ON \`payload_locked_documents_rels\` (\`asset_snapshots_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_income_tax_records_id_idx\` ON \`payload_locked_documents_rels\` (\`income_tax_records_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_capital_gain_records_id_idx\` ON \`payload_locked_documents_rels\` (\`capital_gain_records_id\`);`)
}
