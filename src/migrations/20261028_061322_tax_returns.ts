import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Drop and rebuild tables without tripping foreign keys (the generated order fails on SQLite).
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`CREATE TABLE \`tax_returns_other_income\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`label\` text NOT NULL,
  	\`amount\` numeric NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`tax_returns\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`tax_returns_other_income_order_idx\` ON \`tax_returns_other_income\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_other_income_parent_id_idx\` ON \`tax_returns_other_income\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`tax_returns\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`year\` numeric NOT NULL,
  	\`wages\` numeric,
  	\`interest_income\` numeric,
  	\`capital_gains\` numeric,
  	\`tax_paid\` numeric,
  	\`notes\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`tax_returns_year_idx\` ON \`tax_returns\` (\`year\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_updated_at_idx\` ON \`tax_returns\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_created_at_idx\` ON \`tax_returns\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`tax_returns_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`tax_returns\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`tax_returns_rels_order_idx\` ON \`tax_returns_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_rels_parent_idx\` ON \`tax_returns_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_rels_path_idx\` ON \`tax_returns_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`tax_returns_rels_admins_id_idx\` ON \`tax_returns_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_tax_returns_v_version_other_income\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`label\` text NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`_uuid\` text,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_tax_returns_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_version_other_income_order_idx\` ON \`_tax_returns_v_version_other_income\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_version_other_income_parent_id_idx\` ON \`_tax_returns_v_version_other_income\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_tax_returns_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_year\` numeric NOT NULL,
  	\`version_wages\` numeric,
  	\`version_interest_income\` numeric,
  	\`version_capital_gains\` numeric,
  	\`version_tax_paid\` numeric,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`tax_returns\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_parent_idx\` ON \`_tax_returns_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_version_version_year_idx\` ON \`_tax_returns_v\` (\`version_year\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_version_version_updated_at_idx\` ON \`_tax_returns_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_version_version_created_at_idx\` ON \`_tax_returns_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_created_at_idx\` ON \`_tax_returns_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_updated_at_idx\` ON \`_tax_returns_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_tax_returns_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_tax_returns_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_rels_order_idx\` ON \`_tax_returns_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_rels_parent_idx\` ON \`_tax_returns_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_rels_path_idx\` ON \`_tax_returns_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_tax_returns_v_rels_admins_id_idx\` ON \`_tax_returns_v_rels\` (\`admins_id\`);`)
  await db.run(sql`DROP TABLE \`income_tax_records\`;`)
  await db.run(sql`DROP TABLE \`income_tax_records_rels\`;`)
  await db.run(sql`DROP TABLE \`_income_tax_records_v\`;`)
  await db.run(sql`DROP TABLE \`_income_tax_records_v_rels\`;`)
  await db.run(sql`DROP TABLE \`capital_gain_records\`;`)
  await db.run(sql`DROP TABLE \`capital_gain_records_rels\`;`)
  await db.run(sql`DROP TABLE \`_capital_gain_records_v\`;`)
  await db.run(sql`DROP TABLE \`_capital_gain_records_v_rels\`;`)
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
  	\`tax_returns_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`financial_accounts_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`expense_categories_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`statements_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`transactions_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holdings_id\`) REFERENCES \`holdings\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`holding_balances_id\`) REFERENCES \`holding_balances\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`tax_returns_id\`) REFERENCES \`tax_returns\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "holdings_id", "holding_balances_id", "tax_returns_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "holdings_id", "holding_balances_id", NULL FROM \`payload_locked_documents_rels\`;`)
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
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_tax_returns_id_idx\` ON \`payload_locked_documents_rels\` (\`tax_returns_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`income_tax_records\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`description\` text NOT NULL,
  	\`date\` text NOT NULL,
  	\`record_type\` text NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`tax_withheld\` numeric,
  	\`transaction_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`income_tax_records_date_idx\` ON \`income_tax_records\` (\`date\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_transaction_idx\` ON \`income_tax_records\` (\`transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_updated_at_idx\` ON \`income_tax_records\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_created_at_idx\` ON \`income_tax_records\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`income_tax_records_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`income_tax_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`income_tax_records_rels_order_idx\` ON \`income_tax_records_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_rels_parent_idx\` ON \`income_tax_records_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_rels_path_idx\` ON \`income_tax_records_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`income_tax_records_rels_admins_id_idx\` ON \`income_tax_records_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_income_tax_records_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_description\` text NOT NULL,
  	\`version_date\` text NOT NULL,
  	\`version_record_type\` text NOT NULL,
  	\`version_amount\` numeric NOT NULL,
  	\`version_tax_withheld\` numeric,
  	\`version_transaction_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`income_tax_records\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transaction_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_parent_idx\` ON \`_income_tax_records_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_version_version_date_idx\` ON \`_income_tax_records_v\` (\`version_date\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_version_version_transaction_idx\` ON \`_income_tax_records_v\` (\`version_transaction_id\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_version_version_updated_at_idx\` ON \`_income_tax_records_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_version_version_created_at_idx\` ON \`_income_tax_records_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_created_at_idx\` ON \`_income_tax_records_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_updated_at_idx\` ON \`_income_tax_records_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_income_tax_records_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_income_tax_records_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_rels_order_idx\` ON \`_income_tax_records_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_rels_parent_idx\` ON \`_income_tax_records_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_rels_path_idx\` ON \`_income_tax_records_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_income_tax_records_v_rels_admins_id_idx\` ON \`_income_tax_records_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`capital_gain_records\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`asset_name\` text NOT NULL,
  	\`sale_date\` text NOT NULL,
  	\`proceeds\` numeric NOT NULL,
  	\`cost_basis\` numeric NOT NULL,
  	\`gain_type\` text NOT NULL,
  	\`tax_paid\` numeric,
  	\`brokerage_statement_id\` integer,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`brokerage_statement_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`capital_gain_records_sale_date_idx\` ON \`capital_gain_records\` (\`sale_date\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_brokerage_statement_idx\` ON \`capital_gain_records\` (\`brokerage_statement_id\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_updated_at_idx\` ON \`capital_gain_records\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_created_at_idx\` ON \`capital_gain_records\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`capital_gain_records_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`capital_gain_records\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`capital_gain_records_rels_order_idx\` ON \`capital_gain_records_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_rels_parent_idx\` ON \`capital_gain_records_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_rels_path_idx\` ON \`capital_gain_records_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`capital_gain_records_rels_admins_id_idx\` ON \`capital_gain_records_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_capital_gain_records_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_asset_name\` text NOT NULL,
  	\`version_sale_date\` text NOT NULL,
  	\`version_proceeds\` numeric NOT NULL,
  	\`version_cost_basis\` numeric NOT NULL,
  	\`version_gain_type\` text NOT NULL,
  	\`version_tax_paid\` numeric,
  	\`version_brokerage_statement_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`capital_gain_records\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_brokerage_statement_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_parent_idx\` ON \`_capital_gain_records_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_version_version_sale_date_idx\` ON \`_capital_gain_records_v\` (\`version_sale_date\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_version_version_brokerage_statem_idx\` ON \`_capital_gain_records_v\` (\`version_brokerage_statement_id\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_version_version_updated_at_idx\` ON \`_capital_gain_records_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_version_version_created_at_idx\` ON \`_capital_gain_records_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_created_at_idx\` ON \`_capital_gain_records_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_updated_at_idx\` ON \`_capital_gain_records_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_capital_gain_records_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_capital_gain_records_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_rels_order_idx\` ON \`_capital_gain_records_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_rels_parent_idx\` ON \`_capital_gain_records_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_rels_path_idx\` ON \`_capital_gain_records_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_capital_gain_records_v_rels_admins_id_idx\` ON \`_capital_gain_records_v_rels\` (\`admins_id\`);`)
  await db.run(sql`DROP TABLE \`tax_returns_other_income\`;`)
  await db.run(sql`DROP TABLE \`tax_returns\`;`)
  await db.run(sql`DROP TABLE \`tax_returns_rels\`;`)
  await db.run(sql`DROP TABLE \`_tax_returns_v_version_other_income\`;`)
  await db.run(sql`DROP TABLE \`_tax_returns_v\`;`)
  await db.run(sql`DROP TABLE \`_tax_returns_v_rels\`;`)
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
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "holdings_id", "holding_balances_id", "income_tax_records_id", "capital_gain_records_id") SELECT "id", "order", "parent_id", "path", "admins_id", "media_id", "financial_accounts_id", "expense_categories_id", "statements_id", "transactions_id", "holdings_id", "holding_balances_id", "income_tax_records_id", "capital_gain_records_id" FROM \`payload_locked_documents_rels\`;`)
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
