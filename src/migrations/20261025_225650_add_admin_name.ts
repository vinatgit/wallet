import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`admins\` ADD \`name\` text;`)
  await db.run(sql`ALTER TABLE \`_admins_v\` ADD \`version_name\` text;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`admins\` DROP COLUMN \`name\`;`)
  await db.run(sql`ALTER TABLE \`_admins_v\` DROP COLUMN \`version_name\`;`)
}
