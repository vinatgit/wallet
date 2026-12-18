import os from 'node:os'
import { expect, test } from '@playwright/test'
import { signIn, user } from './helpers'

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

  // The account icon in the top bar opens Profile and Sign out, inside the screen.
  await page.getByRole('button', { name: 'Account menu' }).click()
  const menu = page.getByRole('menu', { name: 'Account menu' })
  await expect(menu.getByRole('menuitem', { name: 'Profile' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible()
  const box = await menu.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(await overflow()).toBeLessThanOrEqual(1)
})

test('the page can be added to the home screen', async ({ page }) => {
  await page.goto('/login')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest\.webmanifest/)
  // iPhones also fetch /apple-touch-icon.png on their own (checked in app.spec.ts).
})

// A phone on the same Wi-Fi opens Wallet at this computer's network address over plain http, not
// at localhost. Sign-in must work there: no Secure-only cookie, and nothing that depends on the
// address being localhost or on headers browsers leave out for plain-http sites.
const networkAddress = Object.values(os.networkInterfaces()).flat().find(address => address && address.family === 'IPv4' && !address.internal)?.address

test('signing in and saving work at the computer\'s network address over plain http', async ({ page, context, baseURL }) => {
  test.skip(!networkAddress, 'This computer has no network address')
  const origin = `http://${networkAddress}:${new URL(baseURL!).port}`
  await context.clearCookies()
  await page.goto(`${origin}/`)
  await expect(page).toHaveURL(`${origin}/login`)
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${origin}/`)

  const [cookie] = (await context.cookies(origin)).filter(c => c.name === 'wallet-session')
  expect(cookie).toMatchObject({ domain: networkAddress, secure: false, httpOnly: true, sameSite: 'Lax' })

  // A later request that changes data (a server action) is still signed in.
  await page.reload()
  await expect(page).toHaveURL(`${origin}/`)
  if (!(await page.getByRole('button', { name: 'Manage' }).isVisible())) await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await page.getByRole('button', { name: 'Manage' }).click()
  await page.getByPlaceholder('New category name').fill('From the phone')
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByLabel('Rename From the phone')).toBeVisible()
})

// Pull to refresh: the Home Screen app on iPhone has none of its own, so Wallet adds one.
async function pullDown(page: import('@playwright/test').Page, from = { x: 190, y: 160 }, by = 320) {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x, y }] })
  await touch('touchStart', from.y)
  for (let step = 1; step <= 10; step++) await touch('touchMove', from.y + (by * step) / 10)
  await touch('touchEnd', from.y + by)
}

test('pulling down in the Home Screen app reloads the data', async ({ page, context }) => {
  // iPhone Safari sets navigator.standalone when Wallet is opened from the Home Screen.
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await signIn(page)
  if (!(await page.getByRole('button', { name: 'Manage' }).isVisible())) await page.getByRole('button', { name: 'Overview', exact: true }).click()

  // Add a category from another tab: this one doesn't know about it yet.
  const other = await context.newPage()
  await other.goto('/')
  if (!(await other.getByRole('button', { name: 'Manage' }).isVisible())) await other.getByRole('button', { name: 'Overview', exact: true }).click()
  await other.getByRole('button', { name: 'Manage' }).click()
  await other.getByPlaceholder('New category name').fill('Added on another device')
  await other.getByRole('button', { name: 'Add category' }).click()
  await expect(other.getByLabel('Rename Added on another device')).toBeVisible()
  await other.close()

  await page.bringToFront()
  const refreshed = page.waitForRequest(request => request.url().endsWith('/') || request.headers()['rsc'] === '1')
  await pullDown(page)
  await refreshed
  await expect(page.getByRole('status', { name: /refresh/i })).toBeHidden()
  await page.getByRole('button', { name: 'Manage' }).click()
  await expect(page.getByLabel('Rename Added on another device')).toBeVisible()
})

test('pulling down in a browser tab leaves the page alone', async ({ page }) => {
  await signIn(page)
  let refreshes = 0
  page.on('request', request => { if (request.headers()['rsc'] === '1') refreshes++ })
  await pullDown(page)
  await page.waitForTimeout(500)
  expect(refreshes).toBe(0)
  await expect(page.getByRole('status', { name: /refresh/i })).toHaveCount(0)
})
