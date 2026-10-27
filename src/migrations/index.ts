import * as migration_20261025_222655_initial from './20261025_222655_initial';
import * as migration_20261025_225650_add_admin_name from './20261025_225650_add_admin_name';

export const migrations = [
  {
    up: migration_20261025_222655_initial.up,
    down: migration_20261025_222655_initial.down,
    name: '20261025_222655_initial',
  },
  {
    up: migration_20261025_225650_add_admin_name.up,
    down: migration_20261025_225650_add_admin_name.down,
    name: '20261025_225650_add_admin_name'
  },
];
