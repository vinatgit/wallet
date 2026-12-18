import { defineConfig } from 'vitest/config'

export default defineConfig({
  // @/… and @payload-config, as in tsconfig.json.
  resolve: { tsconfigPaths: true },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts', 'tests/desktop/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        // Real Payload instances on throwaway SQLite databases: slower, and each file gets its own database.
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
})
