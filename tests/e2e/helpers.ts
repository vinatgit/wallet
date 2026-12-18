import { expect, type Page } from '@playwright/test'

export const user = { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' }

/** Signs in through Payload's login page, as you would. */
export async function signIn(page: Page) {
  await page.goto('/')
  await expect(page).toHaveURL(/\/admin\/login/)
  await page.locator('#field-email').fill(user.email)
  await page.locator('#field-password').fill(user.password)
  await page.getByRole('button', { name: /log ?in/i }).click()
  await page.waitForURL(url => !url.pathname.startsWith('/admin/login'))
  if (new URL(page.url()).pathname !== '/') await page.goto('/')
}
