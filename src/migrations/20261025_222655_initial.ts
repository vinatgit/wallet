import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`admins_sessions\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`created_at\` text,
  	\`expires_at\` text NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`admins_sessions_order_idx\` ON \`admins_sessions\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`admins_sessions_parent_id_idx\` ON \`admins_sessions\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`admins\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`email\` text NOT NULL,
  	\`reset_password_token\` text,
  	\`reset_password_expiration\` text,
  	\`salt\` text,
  	\`hash\` text,
  	\`reset_password_requested_at\` text,
  	\`login_attempts\` numeric DEFAULT 0,
  	\`lock_until\` text
  );
  `)
  await db.run(sql`CREATE INDEX \`admins_updated_at_idx\` ON \`admins\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`admins_created_at_idx\` ON \`admins\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`admins_email_idx\` ON \`admins\` (\`email\`);`)
  await db.run(sql`CREATE TABLE \`admins_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`admins_rels_order_idx\` ON \`admins_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`admins_rels_parent_idx\` ON \`admins_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`admins_rels_path_idx\` ON \`admins_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`admins_rels_admins_id_idx\` ON \`admins_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_admins_v_version_sessions\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`_uuid\` text NOT NULL,
  	\`created_at\` text,
  	\`expires_at\` text NOT NULL,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`_admins_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_admins_v_version_sessions_order_idx\` ON \`_admins_v_version_sessions\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_version_sessions_parent_id_idx\` ON \`_admins_v_version_sessions\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`_admins_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`version_email\` text NOT NULL,
  	\`version_reset_password_token\` text,
  	\`version_reset_password_expiration\` text,
  	\`version_salt\` text,
  	\`version_hash\` text,
  	\`version_reset_password_requested_at\` text,
  	\`version_login_attempts\` numeric DEFAULT 0,
  	\`version_lock_until\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_admins_v_parent_idx\` ON \`_admins_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_version_version_updated_at_idx\` ON \`_admins_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_version_version_created_at_idx\` ON \`_admins_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_version_version_email_idx\` ON \`_admins_v\` (\`version_email\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_created_at_idx\` ON \`_admins_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_updated_at_idx\` ON \`_admins_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_admins_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_admins_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_admins_v_rels_order_idx\` ON \`_admins_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_rels_parent_idx\` ON \`_admins_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_rels_path_idx\` ON \`_admins_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_admins_v_rels_admins_id_idx\` ON \`_admins_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`media\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`alt\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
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
  );
  `)
  await db.run(sql`CREATE INDEX \`media_updated_at_idx\` ON \`media\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`media_created_at_idx\` ON \`media\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`media_filename_idx\` ON \`media\` (\`filename\`);`)
  await db.run(sql`CREATE INDEX \`media_original_original_filename_idx\` ON \`media\` (\`original_filename\`);`)
  await db.run(sql`CREATE TABLE \`media_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`media_rels_order_idx\` ON \`media_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`media_rels_parent_idx\` ON \`media_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`media_rels_path_idx\` ON \`media_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`media_rels_admins_id_idx\` ON \`media_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_media_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_alt\` text NOT NULL,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`version_url\` text,
  	\`version_thumbnail_u_r_l\` text,
  	\`version_filename\` text,
  	\`version_mime_type\` text,
  	\`version_filesize\` numeric,
  	\`version_width\` numeric,
  	\`version_height\` numeric,
  	\`version_original_filename\` text,
  	\`version_original_url\` text,
  	\`version_original_mime_type\` text,
  	\`version_original_filesize\` numeric,
  	\`version_original_width\` numeric,
  	\`version_original_height\` numeric,
  	\`version_original_prefix\` text,
  	\`version_original__objectkey\` text,
  	\`version_focal_x\` numeric,
  	\`version_focal_y\` numeric,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_media_v_parent_idx\` ON \`_media_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_version_version_updated_at_idx\` ON \`_media_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_version_version_created_at_idx\` ON \`_media_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_version_version_filename_idx\` ON \`_media_v\` (\`version_filename\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_version_original_version_original_filename_idx\` ON \`_media_v\` (\`version_original_filename\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_created_at_idx\` ON \`_media_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_updated_at_idx\` ON \`_media_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_media_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_media_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_media_v_rels_order_idx\` ON \`_media_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_rels_parent_idx\` ON \`_media_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_rels_path_idx\` ON \`_media_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_media_v_rels_admins_id_idx\` ON \`_media_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`financial_accounts\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`nickname\` text NOT NULL,
  	\`institution\` text NOT NULL,
  	\`account_type\` text NOT NULL,
  	\`last_four\` text,
  	\`currency\` text DEFAULT 'USD' NOT NULL,
  	\`active\` integer DEFAULT true,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`financial_accounts_updated_at_idx\` ON \`financial_accounts\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`financial_accounts_created_at_idx\` ON \`financial_accounts\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`financial_accounts_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`financial_accounts_rels_order_idx\` ON \`financial_accounts_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`financial_accounts_rels_parent_idx\` ON \`financial_accounts_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`financial_accounts_rels_path_idx\` ON \`financial_accounts_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`financial_accounts_rels_admins_id_idx\` ON \`financial_accounts_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_financial_accounts_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_nickname\` text NOT NULL,
  	\`version_institution\` text NOT NULL,
  	\`version_account_type\` text NOT NULL,
  	\`version_last_four\` text,
  	\`version_currency\` text DEFAULT 'USD' NOT NULL,
  	\`version_active\` integer DEFAULT true,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_parent_idx\` ON \`_financial_accounts_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_version_version_updated_at_idx\` ON \`_financial_accounts_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_version_version_created_at_idx\` ON \`_financial_accounts_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_created_at_idx\` ON \`_financial_accounts_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_updated_at_idx\` ON \`_financial_accounts_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_financial_accounts_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_financial_accounts_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_rels_order_idx\` ON \`_financial_accounts_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_rels_parent_idx\` ON \`_financial_accounts_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_rels_path_idx\` ON \`_financial_accounts_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_financial_accounts_v_rels_admins_id_idx\` ON \`_financial_accounts_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`expense_categories\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text NOT NULL,
  	\`color\` text DEFAULT '#80969b' NOT NULL,
  	\`active\` integer DEFAULT true,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`expense_categories_name_idx\` ON \`expense_categories\` (\`name\`);`)
  await db.run(sql`CREATE INDEX \`expense_categories_updated_at_idx\` ON \`expense_categories\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`expense_categories_created_at_idx\` ON \`expense_categories\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`expense_categories_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`expense_categories_rels_order_idx\` ON \`expense_categories_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`expense_categories_rels_parent_idx\` ON \`expense_categories_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`expense_categories_rels_path_idx\` ON \`expense_categories_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`expense_categories_rels_admins_id_idx\` ON \`expense_categories_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_expense_categories_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_name\` text NOT NULL,
  	\`version_color\` text DEFAULT '#80969b' NOT NULL,
  	\`version_active\` integer DEFAULT true,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_parent_idx\` ON \`_expense_categories_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_version_version_name_idx\` ON \`_expense_categories_v\` (\`version_name\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_version_version_updated_at_idx\` ON \`_expense_categories_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_version_version_created_at_idx\` ON \`_expense_categories_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_created_at_idx\` ON \`_expense_categories_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_updated_at_idx\` ON \`_expense_categories_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_expense_categories_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_expense_categories_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_rels_order_idx\` ON \`_expense_categories_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_rels_parent_idx\` ON \`_expense_categories_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_rels_path_idx\` ON \`_expense_categories_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_expense_categories_v_rels_admins_id_idx\` ON \`_expense_categories_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`statements\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`display_name\` text NOT NULL,
  	\`account_id\` integer NOT NULL,
  	\`file_id\` integer NOT NULL,
  	\`period_start\` text NOT NULL,
  	\`period_end\` text NOT NULL,
  	\`status\` text DEFAULT 'pending' NOT NULL,
  	\`imported_count\` numeric DEFAULT 0,
  	\`skipped_count\` numeric DEFAULT 0,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`file_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`statements_account_idx\` ON \`statements\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`statements_file_idx\` ON \`statements\` (\`file_id\`);`)
  await db.run(sql`CREATE INDEX \`statements_updated_at_idx\` ON \`statements\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`statements_created_at_idx\` ON \`statements\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`statements_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`statements_rels_order_idx\` ON \`statements_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`statements_rels_parent_idx\` ON \`statements_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`statements_rels_path_idx\` ON \`statements_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`statements_rels_admins_id_idx\` ON \`statements_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_statements_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_display_name\` text NOT NULL,
  	\`version_account_id\` integer NOT NULL,
  	\`version_file_id\` integer NOT NULL,
  	\`version_period_start\` text NOT NULL,
  	\`version_period_end\` text NOT NULL,
  	\`version_status\` text DEFAULT 'pending' NOT NULL,
  	\`version_imported_count\` numeric DEFAULT 0,
  	\`version_skipped_count\` numeric DEFAULT 0,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_file_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_statements_v_parent_idx\` ON \`_statements_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_version_version_account_idx\` ON \`_statements_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_version_version_file_idx\` ON \`_statements_v\` (\`version_file_id\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_version_version_updated_at_idx\` ON \`_statements_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_version_version_created_at_idx\` ON \`_statements_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_created_at_idx\` ON \`_statements_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_updated_at_idx\` ON \`_statements_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_statements_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_statements_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_statements_v_rels_order_idx\` ON \`_statements_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_rels_parent_idx\` ON \`_statements_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_rels_path_idx\` ON \`_statements_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_statements_v_rels_admins_id_idx\` ON \`_statements_v_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`transactions\` (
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
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`statement_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`category_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`transfer_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`transactions_account_idx\` ON \`transactions\` (\`account_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_statement_idx\` ON \`transactions\` (\`statement_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_date_idx\` ON \`transactions\` (\`date\`);`)
  await db.run(sql`CREATE INDEX \`transactions_category_idx\` ON \`transactions\` (\`category_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_transfer_account_idx\` ON \`transactions\` (\`transfer_account_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_transfer_pair_key_idx\` ON \`transactions\` (\`transfer_pair_key\`);`)
  await db.run(sql`CREATE INDEX \`transactions_external_id_idx\` ON \`transactions\` (\`external_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_updated_at_idx\` ON \`transactions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`transactions_created_at_idx\` ON \`transactions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`transactions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`transactions_rels_order_idx\` ON \`transactions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_parent_idx\` ON \`transactions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_path_idx\` ON \`transactions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`transactions_rels_admins_id_idx\` ON \`transactions_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`_transactions_v\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`parent_id\` integer,
  	\`version_account_id\` integer NOT NULL,
  	\`version_statement_id\` integer,
  	\`version_date\` text NOT NULL,
  	\`version_description\` text NOT NULL,
  	\`version_merchant\` text,
  	\`version_amount\` numeric NOT NULL,
  	\`version_direction\` text NOT NULL,
  	\`version_kind\` text NOT NULL,
  	\`version_category_id\` integer,
  	\`version_transfer_account_id\` integer,
  	\`version_transfer_pair_key\` text,
  	\`version_external_id\` text,
  	\`version_notes\` text,
  	\`version_updated_at\` text,
  	\`version_created_at\` text,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`transactions\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_statement_id\`) REFERENCES \`statements\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_category_id\`) REFERENCES \`expense_categories\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_transfer_account_id\`) REFERENCES \`financial_accounts\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`_transactions_v_parent_idx\` ON \`_transactions_v\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_account_idx\` ON \`_transactions_v\` (\`version_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_statement_idx\` ON \`_transactions_v\` (\`version_statement_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_date_idx\` ON \`_transactions_v\` (\`version_date\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_category_idx\` ON \`_transactions_v\` (\`version_category_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_transfer_account_idx\` ON \`_transactions_v\` (\`version_transfer_account_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_transfer_pair_key_idx\` ON \`_transactions_v\` (\`version_transfer_pair_key\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_external_id_idx\` ON \`_transactions_v\` (\`version_external_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_updated_at_idx\` ON \`_transactions_v\` (\`version_updated_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_version_version_created_at_idx\` ON \`_transactions_v\` (\`version_created_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_created_at_idx\` ON \`_transactions_v\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_updated_at_idx\` ON \`_transactions_v\` (\`updated_at\`);`)
  await db.run(sql`CREATE TABLE \`_transactions_v_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`_transactions_v\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_order_idx\` ON \`_transactions_v_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_parent_idx\` ON \`_transactions_v_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_path_idx\` ON \`_transactions_v_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`_transactions_v_rels_admins_id_idx\` ON \`_transactions_v_rels\` (\`admins_id\`);`)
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
  await db.run(sql`CREATE TABLE \`payload_kv\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`data\` text NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`payload_kv_key_idx\` ON \`payload_kv\` (\`key\`);`)
  await db.run(sql`CREATE TABLE \`payload_locked_documents\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`global_slug\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_global_slug_idx\` ON \`payload_locked_documents\` (\`global_slug\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_updated_at_idx\` ON \`payload_locked_documents\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_created_at_idx\` ON \`payload_locked_documents\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_locked_documents_rels\` (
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
  await db.run(sql`CREATE TABLE \`payload_preferences\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`key\` text,
  	\`value\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_preferences_key_idx\` ON \`payload_preferences\` (\`key\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_updated_at_idx\` ON \`payload_preferences\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_created_at_idx\` ON \`payload_preferences\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_preferences_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_preferences\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_order_idx\` ON \`payload_preferences_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_parent_idx\` ON \`payload_preferences_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_path_idx\` ON \`payload_preferences_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_preferences_rels_admins_id_idx\` ON \`payload_preferences_rels\` (\`admins_id\`);`)
  await db.run(sql`CREATE TABLE \`payload_migrations\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`name\` text,
  	\`batch\` numeric,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_migrations_updated_at_idx\` ON \`payload_migrations\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_migrations_created_at_idx\` ON \`payload_migrations\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_llm_instructions\` (
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`entity_slug\` text NOT NULL,
  	\`entity_type\` text NOT NULL,
  	\`additional_instructions\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_entity_slug_idx\` ON \`payload_llm_instructions\` (\`entity_slug\`);`)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_updated_at_idx\` ON \`payload_llm_instructions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_created_at_idx\` ON \`payload_llm_instructions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`payload_llm_instructions_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` text NOT NULL,
  	\`path\` text NOT NULL,
  	\`admins_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_llm_instructions\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`admins_id\`) REFERENCES \`admins\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_rels_order_idx\` ON \`payload_llm_instructions_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_rels_parent_idx\` ON \`payload_llm_instructions_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_rels_path_idx\` ON \`payload_llm_instructions_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_llm_instructions_rels_admins_id_idx\` ON \`payload_llm_instructions_rels\` (\`admins_id\`);`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  // Foreign keys off while dropping: each drop deletes rows that tables dropped later still point at.
  await db.run(sql`PRAGMA foreign_keys=OFF;`)
  await db.run(sql`DROP TABLE \`admins_sessions\`;`)
  await db.run(sql`DROP TABLE \`admins\`;`)
  await db.run(sql`DROP TABLE \`admins_rels\`;`)
  await db.run(sql`DROP TABLE \`_admins_v_version_sessions\`;`)
  await db.run(sql`DROP TABLE \`_admins_v\`;`)
  await db.run(sql`DROP TABLE \`_admins_v_rels\`;`)
  await db.run(sql`DROP TABLE \`media\`;`)
  await db.run(sql`DROP TABLE \`media_rels\`;`)
  await db.run(sql`DROP TABLE \`_media_v\`;`)
  await db.run(sql`DROP TABLE \`_media_v_rels\`;`)
  await db.run(sql`DROP TABLE \`financial_accounts\`;`)
  await db.run(sql`DROP TABLE \`financial_accounts_rels\`;`)
  await db.run(sql`DROP TABLE \`_financial_accounts_v\`;`)
  await db.run(sql`DROP TABLE \`_financial_accounts_v_rels\`;`)
  await db.run(sql`DROP TABLE \`expense_categories\`;`)
  await db.run(sql`DROP TABLE \`expense_categories_rels\`;`)
  await db.run(sql`DROP TABLE \`_expense_categories_v\`;`)
  await db.run(sql`DROP TABLE \`_expense_categories_v_rels\`;`)
  await db.run(sql`DROP TABLE \`statements\`;`)
  await db.run(sql`DROP TABLE \`statements_rels\`;`)
  await db.run(sql`DROP TABLE \`_statements_v\`;`)
  await db.run(sql`DROP TABLE \`_statements_v_rels\`;`)
  await db.run(sql`DROP TABLE \`transactions\`;`)
  await db.run(sql`DROP TABLE \`transactions_rels\`;`)
  await db.run(sql`DROP TABLE \`_transactions_v\`;`)
  await db.run(sql`DROP TABLE \`_transactions_v_rels\`;`)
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
  await db.run(sql`DROP TABLE \`income_tax_records\`;`)
  await db.run(sql`DROP TABLE \`income_tax_records_rels\`;`)
  await db.run(sql`DROP TABLE \`_income_tax_records_v\`;`)
  await db.run(sql`DROP TABLE \`_income_tax_records_v_rels\`;`)
  await db.run(sql`DROP TABLE \`capital_gain_records\`;`)
  await db.run(sql`DROP TABLE \`capital_gain_records_rels\`;`)
  await db.run(sql`DROP TABLE \`_capital_gain_records_v\`;`)
  await db.run(sql`DROP TABLE \`_capital_gain_records_v_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_kv\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_preferences\`;`)
  await db.run(sql`DROP TABLE \`payload_preferences_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_migrations\`;`)
  await db.run(sql`DROP TABLE \`payload_llm_instructions\`;`)
  await db.run(sql`DROP TABLE \`payload_llm_instructions_rels\`;`)
  await db.run(sql`PRAGMA foreign_keys=ON;`)
}
