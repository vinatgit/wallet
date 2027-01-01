import type { Migration } from '../migrate'

// The months a moved or split charge counts in (see src/lib/month-split.ts). Empty for every
// existing transaction, so each keeps counting in the month it was paid.
export const countedIn: Migration = {
  name: '0009_counted_in',
  up: async tx => {
    await tx.execute('ALTER TABLE `transactions` ADD `counted_in` text')
  },
}
