import { expect, test, type Page } from '@playwright/test'
import { user } from './helpers'

// The Mac app's Touch ID sign-in, as the login page sees it. The desktop app's preload script is
// replaced by a stand-in window.walletDesktop that records calls; desktop/main.cjs itself is
// tested in tests/desktop. Runs after the desktop tests, which create the account.

type Calls = Array<[string, ...unknown[]]>

async function fakeDesktop(page: Page, { saved, passTouchId = true }: { saved: { email: string; password: string } | null; passTouchId?: boolean }) {
  await page.addInitScript(({ saved, passTouchId }) => {
    const calls: Array<unknown[]> = []
    ;(window as unknown as { desktopCalls: unknown[] }).desktopCalls = calls
    const record = (name: string, value: unknown = undefined) => (...args: unknown[]) => { calls.push([name, ...args]); return Promise.resolve(value) }
    ;(window as unknown as { walletDesktop: unknown }).walletDesktop = {
      touchId: {
        status: record('status', { available: true, savedEmail: saved?.email ?? null }),
        unlock: record('unlock', passTouchId ? saved : null),
        stage: record('stage'),
        commit: record('commit', true),
        discard: record('discard'),
        forget: record('forget'),
      },
    }
  }, { saved, passTouchId })
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { desktopCalls: Calls }).desktopCalls)

test('signing in with a password offers Touch ID, and saves the sign-in once it works', async ({ page, context }) => {
  await context.clearCookies()
  await fakeDesktop(page, { saved: null })
  await page.goto('/login')
  const checkbox = page.getByLabel('Use Touch ID to sign in next time')
  await expect(checkbox).toBeChecked()

  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('.auth-error')).toHaveText('That email or password is incorrect.')
  expect(await calls(page)).toEqual(expect.arrayContaining([['stage', user.email, 'wrong password'], ['discard']]))

  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(url => url.pathname === '/')
  await expect.poll(() => calls(page)).toContainEqual(['commit'])
})

test('with a saved sign-in, the login page asks for Touch ID and signs in', async ({ page, context }) => {
  await context.clearCookies()
  await fakeDesktop(page, { saved: { email: user.email, password: user.password } })
  await page.goto('/login')
  await page.waitForURL(url => url.pathname === '/')
})

test('cancelling Touch ID leaves the form, with a button to try again', async ({ page, context }) => {
  await context.clearCookies()
  await fakeDesktop(page, { saved: { email: user.email, password: user.password }, passTouchId: false })
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Sign in with Touch ID' })).toBeVisible()
  await expect(page.getByLabel('Use Touch ID to sign in next time')).toHaveCount(0)
  expect(page.url()).toMatch(/\/login$/)
})

test('a saved sign-in that no longer works is forgotten', async ({ page, context }) => {
  await context.clearCookies()
  await fakeDesktop(page, { saved: { email: user.email, password: 'an old password' } })
  await page.goto('/login')
  await expect(page.locator('.auth-error')).toContainText('no longer works')
  expect(await calls(page)).toContainEqual(['forget'])
  await expect(page.getByLabel('Use Touch ID to sign in next time')).toBeChecked()
})

test('in a browser there is no Touch ID option', async ({ page, context }) => {
  await context.clearCookies()
  await page.goto('/login')
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByText('Touch ID')).toHaveCount(0)
})
