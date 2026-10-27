import * as migration_20261025_222655_initial from './20261025_222655_initial';
import * as migration_20261025_225650_add_admin_name from './20261025_225650_add_admin_name';
import * as migration_20261026_041947_add_bank_category from './20261026_041947_add_bank_category';

export const migrations = [
  {
    up: migration_20261025_222655_initial.up,
    down: migration_20261025_222655_initial.down,
    name: '20261025_222655_initial',
  },
  {
    up: migration_20261025_225650_add_admin_name.up,
    down: migration_20261025_225650_add_admin_name.down,
    name: '20261025_225650_add_admin_name',
  },
  {
    up: migration_20261026_041947_add_bank_category.up,
    down: migration_20261026_041947_add_bank_category.down,
    name: '20261026_041947_add_bank_category'
  },
];
