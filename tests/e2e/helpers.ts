import { expect, type Page } from '@playwright/test'

export const user = { email: 'tester@example.com', password: 'correct horse battery', name: 'Jane Tester' }

/** Signs in on the login page, as you would. */
export async function signIn(page: Page) {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(url => url.pathname === '/')
}
