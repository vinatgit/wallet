import type { Migration } from '../migrate'

// "No new activity" and "Keep open" on accounts that are behind or look unused
// (see src/lib/account-freshness.ts). Existing accounts start with neither set.
export const accountFreshness: Migration = {
  name: '0007_account_freshness',
  up: async tx => {
    await tx.execute('ALTER TABLE `financial_accounts` ADD `no_activity_through` text')
    await tx.execute('ALTER TABLE `financial_accounts` ADD `keep_open_until` text')
  },
}
