-- The empty database that Wallet's Payload migrations (up to 20261028_061322_tax_returns) built,
-- before Payload was removed. Generated once from those migrations; used to test the upgrade.
CREATE TABLE `admins_sessions` (
  	`_order` integer NOT NULL,
  	`_parent_id` integer NOT NULL,
  	`id` text PRIMARY KEY NOT NULL,
  	`created_at` text,
  	`expires_at` text NOT NULL,
  	FOREIGN KEY (`_parent_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `admins` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`email` text NOT NULL,
  	`reset_password_token` text,
  	`reset_password_expiration` text,
  	`salt` text,
  	`hash` text,
  	`reset_password_requested_at` text,
  	`login_attempts` numeric DEFAULT 0,
  	`lock_until` text
  , `name` text);
CREATE TABLE `admins_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_admins_v_version_sessions` (
  	`_order` integer NOT NULL,
  	`_parent_id` integer NOT NULL,
  	`id` integer PRIMARY KEY NOT NULL,
  	`_uuid` text NOT NULL,
  	`created_at` text,
  	`expires_at` text NOT NULL,
  	FOREIGN KEY (`_parent_id`) REFERENCES `_admins_v`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_admins_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`version_email` text NOT NULL,
  	`version_reset_password_token` text,
  	`version_reset_password_expiration` text,
  	`version_salt` text,
  	`version_hash` text,
  	`version_reset_password_requested_at` text,
  	`version_login_attempts` numeric DEFAULT 0,
  	`version_lock_until` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL, `version_name` text,
  	FOREIGN KEY (`parent_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_admins_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_admins_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `media` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`alt` text NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`url` text,
  	`thumbnail_u_r_l` text,
  	`filename` text,
  	`mime_type` text,
  	`filesize` numeric,
  	`width` numeric,
  	`height` numeric,
  	`original_filename` text,
  	`original_url` text,
  	`original_mime_type` text,
  	`original_filesize` numeric,
  	`original_width` numeric,
  	`original_height` numeric,
  	`original_prefix` text,
  	`original__objectkey` text,
  	`focal_x` numeric,
  	`focal_y` numeric
  );
CREATE TABLE `media_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_media_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_alt` text NOT NULL,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`version_url` text,
  	`version_thumbnail_u_r_l` text,
  	`version_filename` text,
  	`version_mime_type` text,
  	`version_filesize` numeric,
  	`version_width` numeric,
  	`version_height` numeric,
  	`version_original_filename` text,
  	`version_original_url` text,
  	`version_original_mime_type` text,
  	`version_original_filesize` numeric,
  	`version_original_width` numeric,
  	`version_original_height` numeric,
  	`version_original_prefix` text,
  	`version_original__objectkey` text,
  	`version_focal_x` numeric,
  	`version_focal_y` numeric,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_media_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_media_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `financial_accounts` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`nickname` text NOT NULL,
  	`institution` text NOT NULL,
  	`account_type` text NOT NULL,
  	`last_four` text,
  	`currency` text DEFAULT 'USD' NOT NULL,
  	`active` integer DEFAULT true,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `financial_accounts_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_financial_accounts_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_nickname` text NOT NULL,
  	`version_institution` text NOT NULL,
  	`version_account_type` text NOT NULL,
  	`version_last_four` text,
  	`version_currency` text DEFAULT 'USD' NOT NULL,
  	`version_active` integer DEFAULT true,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_financial_accounts_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_financial_accounts_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `expense_categories` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`name` text NOT NULL,
  	`color` text DEFAULT '#80969b' NOT NULL,
  	`active` integer DEFAULT true,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `expense_categories_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_expense_categories_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_name` text NOT NULL,
  	`version_color` text DEFAULT '#80969b' NOT NULL,
  	`version_active` integer DEFAULT true,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_expense_categories_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_expense_categories_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `statements` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`display_name` text NOT NULL,
  	`account_id` integer NOT NULL,
  	`file_id` integer NOT NULL,
  	`period_start` text NOT NULL,
  	`period_end` text NOT NULL,
  	`status` text DEFAULT 'pending' NOT NULL,
  	`imported_count` numeric DEFAULT 0,
  	`skipped_count` numeric DEFAULT 0,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`file_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `statements_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_statements_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_display_name` text NOT NULL,
  	`version_account_id` integer NOT NULL,
  	`version_file_id` integer NOT NULL,
  	`version_period_start` text NOT NULL,
  	`version_period_end` text NOT NULL,
  	`version_status` text DEFAULT 'pending' NOT NULL,
  	`version_imported_count` numeric DEFAULT 0,
  	`version_skipped_count` numeric DEFAULT 0,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_file_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_statements_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_statements_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `transactions` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`account_id` integer NOT NULL,
  	`statement_id` integer,
  	`date` text NOT NULL,
  	`description` text NOT NULL,
  	`merchant` text,
  	`amount` numeric NOT NULL,
  	`direction` text NOT NULL,
  	`kind` text NOT NULL,
  	`category_id` integer,
  	`transfer_account_id` integer,
  	`transfer_pair_key` text,
  	`external_id` text,
  	`notes` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL, `bank_category` text,
  	FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`transfer_account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `transactions_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_transactions_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_account_id` integer NOT NULL,
  	`version_statement_id` integer,
  	`version_date` text NOT NULL,
  	`version_description` text NOT NULL,
  	`version_merchant` text,
  	`version_amount` numeric NOT NULL,
  	`version_direction` text NOT NULL,
  	`version_kind` text NOT NULL,
  	`version_category_id` integer,
  	`version_transfer_account_id` integer,
  	`version_transfer_pair_key` text,
  	`version_external_id` text,
  	`version_notes` text,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL, `version_bank_category` text,
  	FOREIGN KEY (`parent_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_transfer_account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_transactions_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_transactions_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `payload_kv` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`key` text NOT NULL,
  	`data` text NOT NULL
  );
CREATE TABLE `payload_locked_documents` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`global_slug` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `payload_preferences` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`key` text,
  	`value` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `payload_preferences_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `payload_preferences`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `payload_migrations` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`name` text,
  	`batch` numeric,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `payload_llm_instructions` (
  	`id` text PRIMARY KEY NOT NULL,
  	`entity_slug` text NOT NULL,
  	`entity_type` text NOT NULL,
  	`additional_instructions` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `payload_llm_instructions_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` text NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `payload_llm_instructions`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `holdings` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`name` text NOT NULL,
  	`side` text NOT NULL,
  	`holding_type` text NOT NULL,
  	`institution` text,
  	`account_id` integer,
  	`closed` integer DEFAULT false,
  	`notes` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `holdings_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `holdings`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_holdings_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_name` text NOT NULL,
  	`version_side` text NOT NULL,
  	`version_holding_type` text NOT NULL,
  	`version_institution` text,
  	`version_account_id` integer,
  	`version_closed` integer DEFAULT false,
  	`version_notes` text,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `holdings`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_account_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_holdings_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_holdings_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `holding_balances` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`holding_id` integer NOT NULL,
  	`year` numeric NOT NULL,
  	`as_of` text NOT NULL,
  	`value` numeric NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`holding_id`) REFERENCES `holdings`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `holding_balances_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `holding_balances`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_holding_balances_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_holding_id` integer NOT NULL,
  	`version_year` numeric NOT NULL,
  	`version_as_of` text NOT NULL,
  	`version_value` numeric NOT NULL,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `holding_balances`(`id`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (`version_holding_id`) REFERENCES `holdings`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_holding_balances_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_holding_balances_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `tax_returns_other_income` (
  	`_order` integer NOT NULL,
  	`_parent_id` integer NOT NULL,
  	`id` text PRIMARY KEY NOT NULL,
  	`label` text NOT NULL,
  	`amount` numeric NOT NULL,
  	FOREIGN KEY (`_parent_id`) REFERENCES `tax_returns`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `tax_returns` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`year` numeric NOT NULL,
  	`wages` numeric,
  	`interest_income` numeric,
  	`capital_gains` numeric,
  	`tax_paid` numeric,
  	`notes` text,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
CREATE TABLE `tax_returns_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `tax_returns`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_tax_returns_v_version_other_income` (
  	`_order` integer NOT NULL,
  	`_parent_id` integer NOT NULL,
  	`id` integer PRIMARY KEY NOT NULL,
  	`label` text NOT NULL,
  	`amount` numeric NOT NULL,
  	`_uuid` text,
  	FOREIGN KEY (`_parent_id`) REFERENCES `_tax_returns_v`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE `_tax_returns_v` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`parent_id` integer,
  	`version_year` numeric NOT NULL,
  	`version_wages` numeric,
  	`version_interest_income` numeric,
  	`version_capital_gains` numeric,
  	`version_tax_paid` numeric,
  	`version_notes` text,
  	`version_updated_at` text,
  	`version_created_at` text,
  	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (`parent_id`) REFERENCES `tax_returns`(`id`) ON UPDATE no action ON DELETE set null
  );
CREATE TABLE `_tax_returns_v_rels` (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `_tax_returns_v`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE TABLE "payload_locked_documents_rels" (
  	`id` integer PRIMARY KEY NOT NULL,
  	`order` integer,
  	`parent_id` integer NOT NULL,
  	`path` text NOT NULL,
  	`admins_id` integer,
  	`media_id` integer,
  	`financial_accounts_id` integer,
  	`expense_categories_id` integer,
  	`statements_id` integer,
  	`transactions_id` integer,
  	`holdings_id` integer,
  	`holding_balances_id` integer,
  	`tax_returns_id` integer,
  	FOREIGN KEY (`parent_id`) REFERENCES `payload_locked_documents`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`admins_id`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`financial_accounts_id`) REFERENCES `financial_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`expense_categories_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`statements_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`transactions_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`holdings_id`) REFERENCES `holdings`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`holding_balances_id`) REFERENCES `holding_balances`(`id`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (`tax_returns_id`) REFERENCES `tax_returns`(`id`) ON UPDATE no action ON DELETE cascade
  );
CREATE INDEX `admins_sessions_order_idx` ON `admins_sessions` (`_order`);
CREATE INDEX `admins_sessions_parent_id_idx` ON `admins_sessions` (`_parent_id`);
CREATE INDEX `admins_updated_at_idx` ON `admins` (`updated_at`);
CREATE INDEX `admins_created_at_idx` ON `admins` (`created_at`);
CREATE UNIQUE INDEX `admins_email_idx` ON `admins` (`email`);
CREATE INDEX `admins_rels_order_idx` ON `admins_rels` (`order`);
CREATE INDEX `admins_rels_parent_idx` ON `admins_rels` (`parent_id`);
CREATE INDEX `admins_rels_path_idx` ON `admins_rels` (`path`);
CREATE INDEX `admins_rels_admins_id_idx` ON `admins_rels` (`admins_id`);
CREATE INDEX `_admins_v_version_sessions_order_idx` ON `_admins_v_version_sessions` (`_order`);
CREATE INDEX `_admins_v_version_sessions_parent_id_idx` ON `_admins_v_version_sessions` (`_parent_id`);
CREATE INDEX `_admins_v_parent_idx` ON `_admins_v` (`parent_id`);
CREATE INDEX `_admins_v_version_version_updated_at_idx` ON `_admins_v` (`version_updated_at`);
CREATE INDEX `_admins_v_version_version_created_at_idx` ON `_admins_v` (`version_created_at`);
CREATE INDEX `_admins_v_version_version_email_idx` ON `_admins_v` (`version_email`);
CREATE INDEX `_admins_v_created_at_idx` ON `_admins_v` (`created_at`);
CREATE INDEX `_admins_v_updated_at_idx` ON `_admins_v` (`updated_at`);
CREATE INDEX `_admins_v_rels_order_idx` ON `_admins_v_rels` (`order`);
CREATE INDEX `_admins_v_rels_parent_idx` ON `_admins_v_rels` (`parent_id`);
CREATE INDEX `_admins_v_rels_path_idx` ON `_admins_v_rels` (`path`);
CREATE INDEX `_admins_v_rels_admins_id_idx` ON `_admins_v_rels` (`admins_id`);
CREATE INDEX `media_updated_at_idx` ON `media` (`updated_at`);
CREATE INDEX `media_created_at_idx` ON `media` (`created_at`);
CREATE UNIQUE INDEX `media_filename_idx` ON `media` (`filename`);
CREATE INDEX `media_original_original_filename_idx` ON `media` (`original_filename`);
CREATE INDEX `media_rels_order_idx` ON `media_rels` (`order`);
CREATE INDEX `media_rels_parent_idx` ON `media_rels` (`parent_id`);
CREATE INDEX `media_rels_path_idx` ON `media_rels` (`path`);
CREATE INDEX `media_rels_admins_id_idx` ON `media_rels` (`admins_id`);
CREATE INDEX `_media_v_parent_idx` ON `_media_v` (`parent_id`);
CREATE INDEX `_media_v_version_version_updated_at_idx` ON `_media_v` (`version_updated_at`);
CREATE INDEX `_media_v_version_version_created_at_idx` ON `_media_v` (`version_created_at`);
CREATE INDEX `_media_v_version_version_filename_idx` ON `_media_v` (`version_filename`);
CREATE INDEX `_media_v_version_original_version_original_filename_idx` ON `_media_v` (`version_original_filename`);
CREATE INDEX `_media_v_created_at_idx` ON `_media_v` (`created_at`);
CREATE INDEX `_media_v_updated_at_idx` ON `_media_v` (`updated_at`);
CREATE INDEX `_media_v_rels_order_idx` ON `_media_v_rels` (`order`);
CREATE INDEX `_media_v_rels_parent_idx` ON `_media_v_rels` (`parent_id`);
CREATE INDEX `_media_v_rels_path_idx` ON `_media_v_rels` (`path`);
CREATE INDEX `_media_v_rels_admins_id_idx` ON `_media_v_rels` (`admins_id`);
CREATE INDEX `financial_accounts_updated_at_idx` ON `financial_accounts` (`updated_at`);
CREATE INDEX `financial_accounts_created_at_idx` ON `financial_accounts` (`created_at`);
CREATE INDEX `financial_accounts_rels_order_idx` ON `financial_accounts_rels` (`order`);
CREATE INDEX `financial_accounts_rels_parent_idx` ON `financial_accounts_rels` (`parent_id`);
CREATE INDEX `financial_accounts_rels_path_idx` ON `financial_accounts_rels` (`path`);
CREATE INDEX `financial_accounts_rels_admins_id_idx` ON `financial_accounts_rels` (`admins_id`);
CREATE INDEX `_financial_accounts_v_parent_idx` ON `_financial_accounts_v` (`parent_id`);
CREATE INDEX `_financial_accounts_v_version_version_updated_at_idx` ON `_financial_accounts_v` (`version_updated_at`);
CREATE INDEX `_financial_accounts_v_version_version_created_at_idx` ON `_financial_accounts_v` (`version_created_at`);
CREATE INDEX `_financial_accounts_v_created_at_idx` ON `_financial_accounts_v` (`created_at`);
CREATE INDEX `_financial_accounts_v_updated_at_idx` ON `_financial_accounts_v` (`updated_at`);
CREATE INDEX `_financial_accounts_v_rels_order_idx` ON `_financial_accounts_v_rels` (`order`);
CREATE INDEX `_financial_accounts_v_rels_parent_idx` ON `_financial_accounts_v_rels` (`parent_id`);
CREATE INDEX `_financial_accounts_v_rels_path_idx` ON `_financial_accounts_v_rels` (`path`);
CREATE INDEX `_financial_accounts_v_rels_admins_id_idx` ON `_financial_accounts_v_rels` (`admins_id`);
CREATE UNIQUE INDEX `expense_categories_name_idx` ON `expense_categories` (`name`);
CREATE INDEX `expense_categories_updated_at_idx` ON `expense_categories` (`updated_at`);
CREATE INDEX `expense_categories_created_at_idx` ON `expense_categories` (`created_at`);
CREATE INDEX `expense_categories_rels_order_idx` ON `expense_categories_rels` (`order`);
CREATE INDEX `expense_categories_rels_parent_idx` ON `expense_categories_rels` (`parent_id`);
CREATE INDEX `expense_categories_rels_path_idx` ON `expense_categories_rels` (`path`);
CREATE INDEX `expense_categories_rels_admins_id_idx` ON `expense_categories_rels` (`admins_id`);
CREATE INDEX `_expense_categories_v_parent_idx` ON `_expense_categories_v` (`parent_id`);
CREATE INDEX `_expense_categories_v_version_version_name_idx` ON `_expense_categories_v` (`version_name`);
CREATE INDEX `_expense_categories_v_version_version_updated_at_idx` ON `_expense_categories_v` (`version_updated_at`);
CREATE INDEX `_expense_categories_v_version_version_created_at_idx` ON `_expense_categories_v` (`version_created_at`);
CREATE INDEX `_expense_categories_v_created_at_idx` ON `_expense_categories_v` (`created_at`);
CREATE INDEX `_expense_categories_v_updated_at_idx` ON `_expense_categories_v` (`updated_at`);
CREATE INDEX `_expense_categories_v_rels_order_idx` ON `_expense_categories_v_rels` (`order`);
CREATE INDEX `_expense_categories_v_rels_parent_idx` ON `_expense_categories_v_rels` (`parent_id`);
CREATE INDEX `_expense_categories_v_rels_path_idx` ON `_expense_categories_v_rels` (`path`);
CREATE INDEX `_expense_categories_v_rels_admins_id_idx` ON `_expense_categories_v_rels` (`admins_id`);
CREATE INDEX `statements_account_idx` ON `statements` (`account_id`);
CREATE INDEX `statements_file_idx` ON `statements` (`file_id`);
CREATE INDEX `statements_updated_at_idx` ON `statements` (`updated_at`);
CREATE INDEX `statements_created_at_idx` ON `statements` (`created_at`);
CREATE INDEX `statements_rels_order_idx` ON `statements_rels` (`order`);
CREATE INDEX `statements_rels_parent_idx` ON `statements_rels` (`parent_id`);
CREATE INDEX `statements_rels_path_idx` ON `statements_rels` (`path`);
CREATE INDEX `statements_rels_admins_id_idx` ON `statements_rels` (`admins_id`);
CREATE INDEX `_statements_v_parent_idx` ON `_statements_v` (`parent_id`);
CREATE INDEX `_statements_v_version_version_account_idx` ON `_statements_v` (`version_account_id`);
CREATE INDEX `_statements_v_version_version_file_idx` ON `_statements_v` (`version_file_id`);
CREATE INDEX `_statements_v_version_version_updated_at_idx` ON `_statements_v` (`version_updated_at`);
CREATE INDEX `_statements_v_version_version_created_at_idx` ON `_statements_v` (`version_created_at`);
CREATE INDEX `_statements_v_created_at_idx` ON `_statements_v` (`created_at`);
CREATE INDEX `_statements_v_updated_at_idx` ON `_statements_v` (`updated_at`);
CREATE INDEX `_statements_v_rels_order_idx` ON `_statements_v_rels` (`order`);
CREATE INDEX `_statements_v_rels_parent_idx` ON `_statements_v_rels` (`parent_id`);
CREATE INDEX `_statements_v_rels_path_idx` ON `_statements_v_rels` (`path`);
CREATE INDEX `_statements_v_rels_admins_id_idx` ON `_statements_v_rels` (`admins_id`);
CREATE INDEX `transactions_account_idx` ON `transactions` (`account_id`);
CREATE INDEX `transactions_statement_idx` ON `transactions` (`statement_id`);
CREATE INDEX `transactions_date_idx` ON `transactions` (`date`);
CREATE INDEX `transactions_category_idx` ON `transactions` (`category_id`);
CREATE INDEX `transactions_transfer_account_idx` ON `transactions` (`transfer_account_id`);
CREATE INDEX `transactions_transfer_pair_key_idx` ON `transactions` (`transfer_pair_key`);
CREATE INDEX `transactions_external_id_idx` ON `transactions` (`external_id`);
CREATE INDEX `transactions_updated_at_idx` ON `transactions` (`updated_at`);
CREATE INDEX `transactions_created_at_idx` ON `transactions` (`created_at`);
CREATE INDEX `transactions_rels_order_idx` ON `transactions_rels` (`order`);
CREATE INDEX `transactions_rels_parent_idx` ON `transactions_rels` (`parent_id`);
CREATE INDEX `transactions_rels_path_idx` ON `transactions_rels` (`path`);
CREATE INDEX `transactions_rels_admins_id_idx` ON `transactions_rels` (`admins_id`);
CREATE INDEX `_transactions_v_parent_idx` ON `_transactions_v` (`parent_id`);
CREATE INDEX `_transactions_v_version_version_account_idx` ON `_transactions_v` (`version_account_id`);
CREATE INDEX `_transactions_v_version_version_statement_idx` ON `_transactions_v` (`version_statement_id`);
CREATE INDEX `_transactions_v_version_version_date_idx` ON `_transactions_v` (`version_date`);
CREATE INDEX `_transactions_v_version_version_category_idx` ON `_transactions_v` (`version_category_id`);
CREATE INDEX `_transactions_v_version_version_transfer_account_idx` ON `_transactions_v` (`version_transfer_account_id`);
CREATE INDEX `_transactions_v_version_version_transfer_pair_key_idx` ON `_transactions_v` (`version_transfer_pair_key`);
CREATE INDEX `_transactions_v_version_version_external_id_idx` ON `_transactions_v` (`version_external_id`);
CREATE INDEX `_transactions_v_version_version_updated_at_idx` ON `_transactions_v` (`version_updated_at`);
CREATE INDEX `_transactions_v_version_version_created_at_idx` ON `_transactions_v` (`version_created_at`);
CREATE INDEX `_transactions_v_created_at_idx` ON `_transactions_v` (`created_at`);
CREATE INDEX `_transactions_v_updated_at_idx` ON `_transactions_v` (`updated_at`);
CREATE INDEX `_transactions_v_rels_order_idx` ON `_transactions_v_rels` (`order`);
CREATE INDEX `_transactions_v_rels_parent_idx` ON `_transactions_v_rels` (`parent_id`);
CREATE INDEX `_transactions_v_rels_path_idx` ON `_transactions_v_rels` (`path`);
CREATE INDEX `_transactions_v_rels_admins_id_idx` ON `_transactions_v_rels` (`admins_id`);
CREATE UNIQUE INDEX `payload_kv_key_idx` ON `payload_kv` (`key`);
CREATE INDEX `payload_locked_documents_global_slug_idx` ON `payload_locked_documents` (`global_slug`);
CREATE INDEX `payload_locked_documents_updated_at_idx` ON `payload_locked_documents` (`updated_at`);
CREATE INDEX `payload_locked_documents_created_at_idx` ON `payload_locked_documents` (`created_at`);
CREATE INDEX `payload_preferences_key_idx` ON `payload_preferences` (`key`);
CREATE INDEX `payload_preferences_updated_at_idx` ON `payload_preferences` (`updated_at`);
CREATE INDEX `payload_preferences_created_at_idx` ON `payload_preferences` (`created_at`);
CREATE INDEX `payload_preferences_rels_order_idx` ON `payload_preferences_rels` (`order`);
CREATE INDEX `payload_preferences_rels_parent_idx` ON `payload_preferences_rels` (`parent_id`);
CREATE INDEX `payload_preferences_rels_path_idx` ON `payload_preferences_rels` (`path`);
CREATE INDEX `payload_preferences_rels_admins_id_idx` ON `payload_preferences_rels` (`admins_id`);
CREATE INDEX `payload_migrations_updated_at_idx` ON `payload_migrations` (`updated_at`);
CREATE INDEX `payload_migrations_created_at_idx` ON `payload_migrations` (`created_at`);
CREATE INDEX `payload_llm_instructions_entity_slug_idx` ON `payload_llm_instructions` (`entity_slug`);
CREATE INDEX `payload_llm_instructions_updated_at_idx` ON `payload_llm_instructions` (`updated_at`);
CREATE INDEX `payload_llm_instructions_created_at_idx` ON `payload_llm_instructions` (`created_at`);
CREATE INDEX `payload_llm_instructions_rels_order_idx` ON `payload_llm_instructions_rels` (`order`);
CREATE INDEX `payload_llm_instructions_rels_parent_idx` ON `payload_llm_instructions_rels` (`parent_id`);
CREATE INDEX `payload_llm_instructions_rels_path_idx` ON `payload_llm_instructions_rels` (`path`);
CREATE INDEX `payload_llm_instructions_rels_admins_id_idx` ON `payload_llm_instructions_rels` (`admins_id`);
CREATE INDEX `holdings_account_idx` ON `holdings` (`account_id`);
CREATE INDEX `holdings_updated_at_idx` ON `holdings` (`updated_at`);
CREATE INDEX `holdings_created_at_idx` ON `holdings` (`created_at`);
CREATE INDEX `holdings_rels_order_idx` ON `holdings_rels` (`order`);
CREATE INDEX `holdings_rels_parent_idx` ON `holdings_rels` (`parent_id`);
CREATE INDEX `holdings_rels_path_idx` ON `holdings_rels` (`path`);
CREATE INDEX `holdings_rels_admins_id_idx` ON `holdings_rels` (`admins_id`);
CREATE INDEX `_holdings_v_parent_idx` ON `_holdings_v` (`parent_id`);
CREATE INDEX `_holdings_v_version_version_account_idx` ON `_holdings_v` (`version_account_id`);
CREATE INDEX `_holdings_v_version_version_updated_at_idx` ON `_holdings_v` (`version_updated_at`);
CREATE INDEX `_holdings_v_version_version_created_at_idx` ON `_holdings_v` (`version_created_at`);
CREATE INDEX `_holdings_v_created_at_idx` ON `_holdings_v` (`created_at`);
CREATE INDEX `_holdings_v_updated_at_idx` ON `_holdings_v` (`updated_at`);
CREATE INDEX `_holdings_v_rels_order_idx` ON `_holdings_v_rels` (`order`);
CREATE INDEX `_holdings_v_rels_parent_idx` ON `_holdings_v_rels` (`parent_id`);
CREATE INDEX `_holdings_v_rels_path_idx` ON `_holdings_v_rels` (`path`);
CREATE INDEX `_holdings_v_rels_admins_id_idx` ON `_holdings_v_rels` (`admins_id`);
CREATE INDEX `holding_balances_holding_idx` ON `holding_balances` (`holding_id`);
CREATE INDEX `holding_balances_year_idx` ON `holding_balances` (`year`);
CREATE INDEX `holding_balances_updated_at_idx` ON `holding_balances` (`updated_at`);
CREATE INDEX `holding_balances_created_at_idx` ON `holding_balances` (`created_at`);
CREATE INDEX `holding_balances_rels_order_idx` ON `holding_balances_rels` (`order`);
CREATE INDEX `holding_balances_rels_parent_idx` ON `holding_balances_rels` (`parent_id`);
CREATE INDEX `holding_balances_rels_path_idx` ON `holding_balances_rels` (`path`);
CREATE INDEX `holding_balances_rels_admins_id_idx` ON `holding_balances_rels` (`admins_id`);
CREATE INDEX `_holding_balances_v_parent_idx` ON `_holding_balances_v` (`parent_id`);
CREATE INDEX `_holding_balances_v_version_version_holding_idx` ON `_holding_balances_v` (`version_holding_id`);
CREATE INDEX `_holding_balances_v_version_version_year_idx` ON `_holding_balances_v` (`version_year`);
CREATE INDEX `_holding_balances_v_version_version_updated_at_idx` ON `_holding_balances_v` (`version_updated_at`);
CREATE INDEX `_holding_balances_v_version_version_created_at_idx` ON `_holding_balances_v` (`version_created_at`);
CREATE INDEX `_holding_balances_v_created_at_idx` ON `_holding_balances_v` (`created_at`);
CREATE INDEX `_holding_balances_v_updated_at_idx` ON `_holding_balances_v` (`updated_at`);
CREATE INDEX `_holding_balances_v_rels_order_idx` ON `_holding_balances_v_rels` (`order`);
CREATE INDEX `_holding_balances_v_rels_parent_idx` ON `_holding_balances_v_rels` (`parent_id`);
CREATE INDEX `_holding_balances_v_rels_path_idx` ON `_holding_balances_v_rels` (`path`);
CREATE INDEX `_holding_balances_v_rels_admins_id_idx` ON `_holding_balances_v_rels` (`admins_id`);
CREATE INDEX `tax_returns_other_income_order_idx` ON `tax_returns_other_income` (`_order`);
CREATE INDEX `tax_returns_other_income_parent_id_idx` ON `tax_returns_other_income` (`_parent_id`);
CREATE UNIQUE INDEX `tax_returns_year_idx` ON `tax_returns` (`year`);
CREATE INDEX `tax_returns_updated_at_idx` ON `tax_returns` (`updated_at`);
CREATE INDEX `tax_returns_created_at_idx` ON `tax_returns` (`created_at`);
CREATE INDEX `tax_returns_rels_order_idx` ON `tax_returns_rels` (`order`);
CREATE INDEX `tax_returns_rels_parent_idx` ON `tax_returns_rels` (`parent_id`);
CREATE INDEX `tax_returns_rels_path_idx` ON `tax_returns_rels` (`path`);
CREATE INDEX `tax_returns_rels_admins_id_idx` ON `tax_returns_rels` (`admins_id`);
CREATE INDEX `_tax_returns_v_version_other_income_order_idx` ON `_tax_returns_v_version_other_income` (`_order`);
CREATE INDEX `_tax_returns_v_version_other_income_parent_id_idx` ON `_tax_returns_v_version_other_income` (`_parent_id`);
CREATE INDEX `_tax_returns_v_parent_idx` ON `_tax_returns_v` (`parent_id`);
CREATE INDEX `_tax_returns_v_version_version_year_idx` ON `_tax_returns_v` (`version_year`);
CREATE INDEX `_tax_returns_v_version_version_updated_at_idx` ON `_tax_returns_v` (`version_updated_at`);
CREATE INDEX `_tax_returns_v_version_version_created_at_idx` ON `_tax_returns_v` (`version_created_at`);
CREATE INDEX `_tax_returns_v_created_at_idx` ON `_tax_returns_v` (`created_at`);
CREATE INDEX `_tax_returns_v_updated_at_idx` ON `_tax_returns_v` (`updated_at`);
CREATE INDEX `_tax_returns_v_rels_order_idx` ON `_tax_returns_v_rels` (`order`);
CREATE INDEX `_tax_returns_v_rels_parent_idx` ON `_tax_returns_v_rels` (`parent_id`);
CREATE INDEX `_tax_returns_v_rels_path_idx` ON `_tax_returns_v_rels` (`path`);
CREATE INDEX `_tax_returns_v_rels_admins_id_idx` ON `_tax_returns_v_rels` (`admins_id`);
CREATE INDEX `payload_locked_documents_rels_order_idx` ON `payload_locked_documents_rels` (`order`);
CREATE INDEX `payload_locked_documents_rels_parent_idx` ON `payload_locked_documents_rels` (`parent_id`);
CREATE INDEX `payload_locked_documents_rels_path_idx` ON `payload_locked_documents_rels` (`path`);
CREATE INDEX `payload_locked_documents_rels_admins_id_idx` ON `payload_locked_documents_rels` (`admins_id`);
CREATE INDEX `payload_locked_documents_rels_media_id_idx` ON `payload_locked_documents_rels` (`media_id`);
CREATE INDEX `payload_locked_documents_rels_financial_accounts_id_idx` ON `payload_locked_documents_rels` (`financial_accounts_id`);
CREATE INDEX `payload_locked_documents_rels_expense_categories_id_idx` ON `payload_locked_documents_rels` (`expense_categories_id`);
CREATE INDEX `payload_locked_documents_rels_statements_id_idx` ON `payload_locked_documents_rels` (`statements_id`);
CREATE INDEX `payload_locked_documents_rels_transactions_id_idx` ON `payload_locked_documents_rels` (`transactions_id`);
CREATE INDEX `payload_locked_documents_rels_holdings_id_idx` ON `payload_locked_documents_rels` (`holdings_id`);
CREATE INDEX `payload_locked_documents_rels_holding_balances_id_idx` ON `payload_locked_documents_rels` (`holding_balances_id`);
CREATE INDEX `payload_locked_documents_rels_tax_returns_id_idx` ON `payload_locked_documents_rels` (`tax_returns_id`);
INSERT INTO payload_migrations (name, batch, updated_at, created_at) VALUES ('20261025_222655_initial', 1, '2026-12-18T21:30:11.892Z', '2026-12-18T21:30:11.890Z');
INSERT INTO payload_migrations (name, batch, updated_at, created_at) VALUES ('20261025_225650_add_admin_name', 1, '2026-12-18T21:30:11.907Z', '2026-12-18T21:30:11.907Z');
INSERT INTO payload_migrations (name, batch, updated_at, created_at) VALUES ('20261026_041947_add_bank_category', 1, '2026-12-18T21:30:11.914Z', '2026-12-18T21:30:11.914Z');
INSERT INTO payload_migrations (name, batch, updated_at, created_at) VALUES ('20261028_025311_net_worth_holdings', 1, '2026-12-18T21:30:12.001Z', '2026-12-18T21:30:12.001Z');
INSERT INTO payload_migrations (name, batch, updated_at, created_at) VALUES ('20261028_061322_tax_returns', 1, '2026-12-18T21:30:12.060Z', '2026-12-18T21:30:12.059Z');
