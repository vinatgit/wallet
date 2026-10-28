import type { CollectionConfig } from 'payload'

const privateAccess = {
  create: ({ req }: { req: { user: unknown } }) => Boolean(req.user),
  delete: ({ req }: { req: { user: unknown } }) => Boolean(req.user),
  read: ({ req }: { req: { user: unknown } }) => Boolean(req.user),
  update: ({ req }: { req: { user: unknown } }) => Boolean(req.user),
}

export const FinancialAccounts: CollectionConfig = {
  slug: 'financial-accounts',
  admin: { group: 'Wallet', useAsTitle: 'nickname' },
  access: privateAccess,
  fields: [
    { name: 'nickname', type: 'text', required: true },
    { name: 'institution', type: 'text', required: true },
    {
      name: 'accountType',
      type: 'select',
      required: true,
      options: [
        { label: 'Checking', value: 'checking' },
        { label: 'Savings', value: 'savings' },
        { label: 'Credit card', value: 'credit-card' },
        { label: 'Cash', value: 'cash' },
        { label: 'Brokerage', value: 'brokerage' },
      ],
    },
    { name: 'lastFour', type: 'text', maxLength: 4 },
    { name: 'currency', type: 'text', defaultValue: 'USD', required: true },
    { name: 'active', type: 'checkbox', defaultValue: true },
  ],
}

export const ExpenseCategories: CollectionConfig = {
  slug: 'expense-categories',
  admin: { group: 'Wallet', useAsTitle: 'name' },
  access: { ...privateAccess, read: () => true },
  fields: [
    { name: 'name', type: 'text', required: true, unique: true },
    { name: 'color', type: 'text', required: true, defaultValue: '#80969b' },
    { name: 'active', type: 'checkbox', defaultValue: true },
  ],
}

export const Statements: CollectionConfig = {
  slug: 'statements',
  admin: { group: 'Wallet', useAsTitle: 'displayName' },
  access: privateAccess,
  fields: [
    { name: 'displayName', type: 'text', required: true },
    { name: 'account', type: 'relationship', relationTo: 'financial-accounts', required: true },
    { name: 'file', type: 'relationship', relationTo: 'media', required: true },
    { name: 'periodStart', type: 'date', required: true },
    { name: 'periodEnd', type: 'date', required: true },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'pending',
      required: true,
      options: ['pending', 'review', 'imported', 'failed'],
    },
    { name: 'importedCount', type: 'number', min: 0, defaultValue: 0 },
    { name: 'skippedCount', type: 'number', min: 0, defaultValue: 0 },
  ],
}

export const Transactions: CollectionConfig = {
  slug: 'transactions',
  admin: { group: 'Wallet', useAsTitle: 'description' },
  access: privateAccess,
  hooks: {
    beforeValidate: [
      ({ data }) => {
        // Transfers move money between your own accounts, so they never carry a spending category.
        // The other account is optional because an imported statement often only shows one side.
        if (data?.kind === 'transfer') data.category = null
        return data
      },
    ],
  },
  fields: [
    { name: 'account', type: 'relationship', relationTo: 'financial-accounts', required: true },
    { name: 'statement', type: 'relationship', relationTo: 'statements' },
    { name: 'date', type: 'date', required: true, index: true },
    { name: 'description', type: 'text', required: true },
    { name: 'merchant', type: 'text' },
    { name: 'amount', type: 'number', required: true, min: 0 },
    {
      name: 'direction',
      type: 'select',
      required: true,
      options: [
        { label: 'Money out', value: 'debit' },
        { label: 'Money in', value: 'credit' },
      ],
    },
    {
      name: 'kind',
      type: 'select',
      required: true,
      options: [
        { label: 'Expense', value: 'expense' },
        { label: 'Income', value: 'income' },
        { label: 'Transfer', value: 'transfer' },
        { label: 'Refund', value: 'refund' },
        { label: 'Fee', value: 'fee' },
      ],
    },
    { name: 'category', type: 'relationship', relationTo: 'expense-categories' },
    {
      name: 'bankCategory',
      type: 'text',
      admin: { readOnly: true, description: "The category from the bank's export, as imported. Used to learn how bank labels map to your categories." },
    },
    {
      name: 'transferAccount',
      type: 'relationship',
      relationTo: 'financial-accounts',
      admin: { description: 'The other account in a transfer (for example, the card a bank payment went to), if known.' },
    },
    {
      name: 'transferPairKey',
      type: 'text',
      index: true,
      admin: { description: 'Shared by both sides of a matched transfer to prevent double counting.' },
    },
    { name: 'externalId', type: 'text', index: true },
    { name: 'notes', type: 'textarea' },
  ],
}

const HOLDING_TYPES = [
  // Assets
  { label: 'Checking', value: 'checking' },
  { label: 'Savings', value: 'savings' },
  { label: 'Cash', value: 'cash' },
  { label: 'Brokerage', value: 'brokerage' },
  { label: 'Retirement', value: 'retirement' },
  { label: 'Crypto', value: 'crypto' },
  { label: 'Property', value: 'property' },
  { label: 'Vehicle', value: 'vehicle' },
  // Liabilities
  { label: 'Credit card', value: 'credit-card' },
  { label: 'Mortgage', value: 'mortgage' },
  { label: 'Auto loan', value: 'auto-loan' },
  { label: 'Student loan', value: 'student-loan' },
  { label: 'Personal loan', value: 'personal-loan' },
  // Either
  { label: 'Other', value: 'other' },
]

/** Something you own or owe, tracked for net worth: a bank or card account, an investment account, a home, a loan. */
export const Holdings: CollectionConfig = {
  slug: 'holdings',
  admin: { group: 'Wallet', useAsTitle: 'name', defaultColumns: ['name', 'side', 'holdingType', 'institution'] },
  access: privateAccess,
  fields: [
    { name: 'name', type: 'text', required: true },
    {
      name: 'side',
      type: 'select',
      required: true,
      options: [
        { label: 'Asset', value: 'asset' },
        { label: 'Liability', value: 'liability' },
      ],
    },
    { name: 'holdingType', type: 'select', required: true, options: HOLDING_TYPES },
    { name: 'institution', type: 'text' },
    {
      name: 'account',
      type: 'relationship',
      relationTo: 'financial-accounts',
      admin: { description: 'The imported bank or card account this tracks, if any.' },
    },
    { name: 'closed', type: 'checkbox', defaultValue: false, admin: { description: 'Sold, paid off or closed. Its history is kept.' } },
    { name: 'notes', type: 'textarea' },
  ],
}

/** A holding's value for one year: the year-end value, or the latest value for the current year. */
export const HoldingBalances: CollectionConfig = {
  slug: 'holding-balances',
  admin: { group: 'Wallet', useAsTitle: 'year', defaultColumns: ['holding', 'year', 'value', 'asOf'] },
  access: privateAccess,
  fields: [
    { name: 'holding', type: 'relationship', relationTo: 'holdings', required: true, index: true },
    { name: 'year', type: 'number', required: true, index: true },
    { name: 'asOf', type: 'date', required: true },
    { name: 'value', type: 'number', required: true, min: 0, admin: { description: 'Always positive; liabilities are subtracted in net worth.' } },
  ],
}

export const TaxReturns: CollectionConfig = {
  slug: 'tax-returns',
  admin: { group: 'Wallet', useAsTitle: 'year', defaultColumns: ['year', 'wages', 'interestIncome', 'capitalGains', 'taxPaid'] },
  access: privateAccess,
  fields: [
    { name: 'year', type: 'number', required: true, unique: true, index: true },
    { name: 'wages', type: 'number', min: 0, admin: { description: 'W-2 wages (box 1)' } },
    { name: 'interestIncome', type: 'number', min: 0 },
    { name: 'capitalGains', type: 'number', admin: { description: 'Net capital gain or loss; can be negative' } },
    { name: 'taxPaid', type: 'number', min: 0, admin: { description: 'Total income tax for the year' } },
    {
      name: 'otherIncome',
      type: 'array',
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'amount', type: 'number', required: true },
      ],
    },
    { name: 'notes', type: 'textarea' },
  ],
}
