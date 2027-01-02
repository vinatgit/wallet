import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// The app's tables, described for Drizzle exactly as they already exist in wallet.db (they were
// created by the migrations in src/migrations). Nothing here changes the database: column names,
// types and nullability mirror what is on disk, so an existing wallet.db works as is.
//
// Dates and timestamps are ISO 8601 strings (e.g. 2026-01-02T12:00:00.000Z). updated_at is bumped
// on every update.

const now = () => new Date().toISOString()

const timestamps = {
  updatedAt: text('updated_at').notNull().$defaultFn(now).$onUpdateFn(now),
  createdAt: text('created_at').notNull().$defaultFn(now),
}

export const ACCOUNT_TYPES = ['checking', 'savings', 'credit-card', 'cash', 'brokerage'] as const
export const HOLDING_TYPES = [
  'checking', 'savings', 'cash', 'brokerage', 'retirement', 'crypto', 'property', 'vehicle',
  'credit-card', 'mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'other',
] as const

export const financialAccounts = sqliteTable('financial_accounts', {
  id: integer('id').primaryKey(),
  nickname: text('nickname').notNull(),
  institution: text('institution').notNull(),
  accountType: text('account_type', { enum: ACCOUNT_TYPES }).notNull(),
  lastFour: text('last_four'),
  currency: text('currency').notNull().default('USD'),
  /** false once the account is closed; its history still counts. */
  active: integer('active', { mode: 'boolean' }).default(true),
  /** YYYY-MM-DD: you said there was no new activity up to this day, so the account isn't behind. */
  noActivityThrough: text('no_activity_through'),
  /** No longer used (it held back a suggestion to close the account); kept so existing databases match. */
  keepOpenUntil: text('keep_open_until'),
  ...timestamps,
})

export const expenseCategories = sqliteTable('expense_categories', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#80969b'),
  active: integer('active', { mode: 'boolean' }).default(true),
  ...timestamps,
})

/** A saved upload: the original CSV of a statement import, kept in the uploads folder. */
export const media = sqliteTable('media', {
  id: integer('id').primaryKey(),
  alt: text('alt').notNull(),
  url: text('url'),
  filename: text('filename'),
  mimeType: text('mime_type'),
  filesize: real('filesize'),
  originalFilename: text('original_filename'),
  originalUrl: text('original_url'),
  originalMimeType: text('original_mime_type'),
  originalFilesize: real('original_filesize'),
  ...timestamps,
})

export const statements = sqliteTable('statements', {
  id: integer('id').primaryKey(),
  displayName: text('display_name').notNull(),
  accountId: integer('account_id').notNull(),
  fileId: integer('file_id').notNull(),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  status: text('status', { enum: ['pending', 'review', 'imported', 'failed'] }).notNull().default('pending'),
  importedCount: real('imported_count').default(0),
  skippedCount: real('skipped_count').default(0),
  ...timestamps,
})

export const transactions = sqliteTable('transactions', {
  id: integer('id').primaryKey(),
  accountId: integer('account_id').notNull(),
  statementId: integer('statement_id'),
  date: text('date').notNull(),
  description: text('description').notNull(),
  merchant: text('merchant'),
  amount: real('amount').notNull(),
  direction: text('direction', { enum: ['debit', 'credit'] }).notNull(),
  kind: text('kind', { enum: ['expense', 'income', 'transfer', 'refund', 'fee'] }).notNull(),
  categoryId: integer('category_id'),
  /** The category from the bank's export, as imported. */
  bankCategory: text('bank_category'),
  transferAccountId: integer('transfer_account_id'),
  transferPairKey: text('transfer_pair_key'),
  /** The duplicate-detection key: account id, date, direction, cents, description and occurrence. */
  externalId: text('external_id'),
  notes: text('notes'),
  /** How much of a purchase or fee was paid back to you (e.g. by your employer); null if none. Spending counts only the rest. */
  reimbursed: real('reimbursed'),
  /** The months a moved or split charge counts in, as JSON (MonthShare[] in src/lib/month-split.ts); null counts it when it was paid. */
  countedIn: text('counted_in'),
  /** true when you chose this row's category yourself. Only these rows teach the app how to categorize imports. */
  handSet: integer('hand_set', { mode: 'boolean' }),
  /** 'plaid' when a bank sync brought it in, even after that bank is disconnected; null for statement imports. */
  source: text('source', { enum: ['plaid'] }),
  /** Plaid's id for it, while its account is synced. */
  plaidId: text('plaid_id'),
  ...timestamps,
})

/** A bank login connected through Plaid (Plaid calls it an Item). See src/lib/bank-sync.ts. */
export const plaidBanks = sqliteTable('plaid_banks', {
  id: integer('id').primaryKey(),
  itemId: text('item_id').notNull(),
  institutionId: text('institution_id'),
  name: text('name').notNull(),
  /** Encrypted (see src/lib/secrets.ts). */
  accessToken: text('access_token').notNull(),
  /** How far Plaid's list of changes has been read; null starts from the beginning. */
  cursor: text('cursor'),
  /** 'active', or why it stopped (see BankStatus in src/lib/bank-sync.ts). */
  status: text('status', { enum: ['active', 'login', 'gone', 'keys', 'unreadable', 'stale'] }).notNull().default('active'),
  /** false while Plaid is still collecting older transactions. */
  historyReady: integer('history_ready', { mode: 'boolean' }).notNull().default(false),
  attemptedAt: text('attempted_at'),
  syncedAt: text('synced_at'),
  /** When Plaid last got new data from the bank, which can be earlier than the last sync. */
  dataThrough: text('data_through'),
  consentExpiresAt: text('consent_expires_at'),
  ...timestamps,
})

/** An account at a connected bank, and the Wallet account it syncs into (null: not synced). */
export const plaidAccounts = sqliteTable('plaid_accounts', {
  id: integer('id').primaryKey(),
  bankId: integer('bank_id').notNull(),
  plaidAccountId: text('plaid_account_id').notNull(),
  name: text('name').notNull(),
  lastFour: text('last_four'),
  accountType: text('account_type', { enum: ACCOUNT_TYPES }).notNull(),
  currency: text('currency'),
  accountId: integer('account_id'),
  /** YYYY-MM-DD: only transactions posted from this day on are brought in; null for all of them. */
  startDate: text('start_date'),
  ...timestamps,
})

/** A transaction Plaid sent that matches one already in Wallet, so it isn't added. */
export const plaidHeld = sqliteTable('plaid_held', {
  plaidId: text('plaid_id').primaryKey(),
  accountId: integer('account_id').notNull(),
  /** The transaction it matches. */
  transactionId: integer('transaction_id').notNull(),
  /** 'review' until you've looked at it; 'skipped' when it's the same one. */
  status: text('status', { enum: ['review', 'skipped'] }).notNull(),
  /** What Plaid sent (PlaidRow in src/lib/plaid-rows.ts), as JSON. */
  data: text('data').notNull(),
  ...timestamps,
})

/**
 * A rule you set yourself in Category rules: always use this category (a pin), or, with no
 * choice, never fill a category in (off). For one merchant, or one merchant and exact amount.
 * These win over what the app learns from your choices, and learning never changes them.
 */
export const categoryRules = sqliteTable('category_rules', {
  id: integer('id').primaryKey(),
  /** The merchant key (see merchantKey in src/lib/similar.ts), e.g. "costco whse" or "venmo"; '' for everything else on an account. */
  merchant: text('merchant').notNull(),
  /** Only for transactions in this account, or null for every account. */
  accountId: integer('account_id'),
  /** With an amount: money out (debit) or in (credit). */
  direction: text('direction', { enum: ['debit', 'credit'] }),
  /** The exact amount in cents, or null for the merchant in general. */
  amountCents: integer('amount_cents'),
  /** A category id, kind:transfer or kind:income; null turns the rule off. */
  choice: text('choice'),
  ...timestamps,
})

/**
 * Merchant groups (see src/lib/merchant-groups.ts): several bank names shown as one merchant,
 * one row per bank name. Rows with the same name form a group. An empty name keeps a merchant
 * on its own, out of a built-in group. Groups only change how merchants are shown and added up;
 * category rules never use them.
 */
export const merchantGroups = sqliteTable('merchant_groups', {
  /** The merchant key (see merchantKey in src/lib/similar.ts), e.g. "costco gas". */
  merchant: text('merchant').primaryKey(),
  /** The group's name, e.g. "Costco"; '' to keep this merchant on its own. */
  name: text('name').notNull(),
  ...timestamps,
})

/** Your preferences, one row each (e.g. the amount above which Venmo-style payments are left for you to categorize). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

/** Something you own or owe, tracked for net worth. */
export const holdings = sqliteTable('holdings', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  side: text('side', { enum: ['asset', 'liability'] }).notNull(),
  holdingType: text('holding_type', { enum: HOLDING_TYPES }).notNull(),
  institution: text('institution'),
  /** The imported bank or card account this tracks, if any. */
  accountId: integer('account_id'),
  closed: integer('closed', { mode: 'boolean' }).default(false),
  notes: text('notes'),
  ...timestamps,
})

/** A holding's value for one year: the year-end value, or the latest value for the current year. */
export const holdingBalances = sqliteTable('holding_balances', {
  id: integer('id').primaryKey(),
  holdingId: integer('holding_id').notNull(),
  year: integer('year').notNull(),
  asOf: text('as_of').notNull(),
  /** Always positive; liabilities are subtracted in net worth. */
  value: real('value').notNull(),
  ...timestamps,
})

export const taxReturns = sqliteTable('tax_returns', {
  id: integer('id').primaryKey(),
  year: integer('year').notNull(),
  wages: real('wages'),
  interestIncome: real('interest_income'),
  /** Net gain, or a loss as a negative number. */
  capitalGains: real('capital_gains'),
  taxPaid: real('tax_paid'),
  notes: text('notes'),
  ...timestamps,
})

/** A tax return's other income lines, in order. */
export const taxReturnsOtherIncome = sqliteTable('tax_returns_other_income', {
  order: integer('_order').notNull(),
  parentId: integer('_parent_id').notNull(),
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  amount: real('amount').notNull(),
})

/** The person who signs in. The app has one account, created on first launch. */
export const admins = sqliteTable('admins', {
  id: integer('id').primaryKey(),
  name: text('name'),
  email: text('email').notNull(),
  /** PBKDF2-SHA256 of the password (see src/lib/auth.ts). */
  hash: text('hash'),
  salt: text('salt'),
  /** The home currency every amount is shown in (see src/lib/money.ts). Set once, when the account is created. */
  currency: text('currency').notNull().default('USD'),
  loginAttempts: real('login_attempts').default(0),
  lockUntil: text('lock_until'),
  ...timestamps,
})
