import type { Migration } from '../migrate'

// How much of a purchase was paid back to you, so spending counts only your share. Empty for
// every existing transaction, so nothing you already have changes.
export const reimbursed: Migration = {
  name: '0002_reimbursed',
  up: async tx => {
    await tx.execute('ALTER TABLE `transactions` ADD `reimbursed` numeric')
  },
}
