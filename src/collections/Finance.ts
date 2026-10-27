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

export const LiabilityAccounts: CollectionConfig = {
  slug: 'liability-accounts',
  admin: { group: 'Wallet', useAsTitle: 'nickname' },
  access: privateAccess,
  fields: [
    { name: 'nickname', type: 'text', required: true },
    { name: 'lender', type: 'text', required: true },
    {
      name: 'liabilityType',
      type: 'select',
      required: true,
      options: ['mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'other'],
      admin: { description: 'Credit cards belong in Financial Accounts, not liabilities.' },
    },
    { name: 'openedAt', type: 'date' },
    { name: 'closedAt', type: 'date' },
    { name: 'interestRate', type: 'number', min: 0 },
    { name: 'monthlyPayment', type: 'number', min: 0 },
    { name: 'status', type: 'select', defaultValue: 'active', required: true, options: ['active', 'paid-off', 'closed'] },
  ],
}

export const LiabilitySnapshots: CollectionConfig = {
  slug: 'liability-snapshots',
  admin: { group: 'Wallet', useAsTitle: 'snapshotDate' },
  access: privateAccess,
  fields: [
    { name: 'liability', type: 'relationship', relationTo: 'liability-accounts', required: true },
    { name: 'snapshotDate', type: 'date', required: true, index: true },
    { name: 'remainingPrincipal', type: 'number', required: true, min: 0 },
    { name: 'sourceStatement', type: 'relationship', relationTo: 'media' },
    { name: 'notes', type: 'textarea' },
  ],
}

export const AssetSnapshots: CollectionConfig = {
  slug: 'asset-snapshots',
  admin: { group: 'Wallet', useAsTitle: 'name' },
  access: privateAccess,
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'assetType', type: 'select', required: true, options: ['cash', 'property', 'retirement', 'investment', 'vehicle', 'other'] },
    { name: 'snapshotDate', type: 'date', required: true, index: true },
    { name: 'value', type: 'number', required: true, min: 0 },
    { name: 'notes', type: 'textarea' },
  ],
}

export const IncomeTaxRecords: CollectionConfig = {
  slug: 'income-tax-records',
  admin: { group: 'Wallet', useAsTitle: 'description' },
  access: privateAccess,
  fields: [
    { name: 'description', type: 'text', required: true },
    { name: 'date', type: 'date', required: true, index: true },
    {
      name: 'recordType',
      type: 'select',
      required: true,
      options: ['employment-income', 'interest', 'dividend', 'tax-withholding', 'estimated-tax-payment', 'other-income'],
    },
    { name: 'amount', type: 'number', required: true, min: 0 },
    { name: 'taxWithheld', type: 'number', min: 0 },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions' },
  ],
}

export const CapitalGainRecords: CollectionConfig = {
  slug: 'capital-gain-records',
  admin: { group: 'Wallet', useAsTitle: 'assetName' },
  access: privateAccess,
  fields: [
    { name: 'assetName', type: 'text', required: true },
    { name: 'saleDate', type: 'date', required: true, index: true },
    { name: 'proceeds', type: 'number', required: true, min: 0 },
    { name: 'costBasis', type: 'number', required: true, min: 0 },
    { name: 'gainType', type: 'select', required: true, options: ['short-term', 'long-term'] },
    { name: 'taxPaid', type: 'number', min: 0 },
    { name: 'brokerageStatement', type: 'relationship', relationTo: 'media' },
  ],
}
