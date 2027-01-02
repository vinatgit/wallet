import { defineConfig, devices } from '@playwright/test'

// End-to-end tests: the built app (pnpm build) in a real browser, on a fresh database.
// Run with `pnpm test:e2e`. Set CHROMIUM_PATH to use a Chromium that's already installed.
const port = 3123
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one database and build on each other (first sign-up, then imports).
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /phone/ },
    { name: 'phone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' }, testMatch: /phone/, dependencies: ['desktop'] },
  ],
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: `${baseURL}/api/health`,
    // Bank sync talks to a stand-in for Plaid that bank-sync.spec.ts runs on this port.
    env: { PORT: String(port), WALLET_PLAID_URL: 'http://127.0.0.1:3124', WALLET_SECRETS_KEY: 'ab'.repeat(32) },
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
