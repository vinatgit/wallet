import type { Migration } from '../migrate'

// Marks the transactions whose category you chose yourself, and adds a place for preferences.
//
// Until now "chosen by you" was a guess: any row saved again more than five seconds after it was
// imported. That guess is carried over once, here, so what the app has learned so far is kept;
// from now on the mark is set only when you pick a category.
export const categoryRules: Migration = {
  name: '0004_category_rules',
  up: async tx => {
    await tx.execute('ALTER TABLE `transactions` ADD `hand_set` integer')
    await tx.execute("UPDATE `transactions` SET `hand_set` = 1 WHERE (julianday(`updated_at`) - julianday(`created_at`)) * 86400 > 5 AND (`category_id` IS NOT NULL OR `kind` IN ('transfer', 'income'))")
    await tx.execute('CREATE TABLE `settings` (`key` text PRIMARY KEY NOT NULL, `value` text NOT NULL)')
  },
}
