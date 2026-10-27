import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`transactions\` ADD \`bank_category\` text;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` ADD \`version_bank_category\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`transactions\` DROP COLUMN \`bank_category\`;`)
  await db.run(sql`ALTER TABLE \`_transactions_v\` DROP COLUMN \`version_bank_category\`;`)
}
