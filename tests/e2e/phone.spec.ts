import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

// The phone layout: runs after the desktop tests (which create the account and import a statement),
// on an iPhone-sized screen.

test('every view fits the phone screen without sideways scrolling', async ({ page }) => {
  await signIn(page)
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBeLessThanOrEqual(1)
  for (const view of ['Transactions', 'Accounts', 'Net worth', 'Overview']) {
    const button = page.getByRole('button', { name: view, exact: true })
    if (!(await button.isVisible())) await page.getByRole('button', { name: /menu/i }).first().click()
    await button.click()
    expect(await overflow(), `${view} is wider than the screen`).toBeLessThanOrEqual(1)
  }
})

test('the page can be added to the home screen', async ({ page }) => {
  await page.goto('/admin/login')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest\.webmanifest/)
  // iPhones also fetch /apple-touch-icon.png on their own (checked in app.spec.ts).
})
