import path from 'node:path'
import { expect, test } from '@playwright/test'
import { signIn, user } from './helpers'

// The built app on a brand-new database, in a real browser: what a first launch looks like.

const statements = path.resolve(import.meta.dirname, '..', 'fixtures', 'statements')

test.describe.configure({ mode: 'serial' })

test('the server has run every migration and serves its app metadata', async ({ request }) => {
  // No account yet on a fresh database.
  const health = await request.get('/api/health')
  expect(health.ok()).toBe(true)
  expect(await health.json()).toEqual({ ok: true, hasAccount: false })
  // The admin panel is gone.
  expect((await request.get('/admin')).status()).toBe(404)

  const manifest = await request.get('/manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect(await manifest.json()).toMatchObject({ name: 'Wallet', display: 'standalone', start_url: '/' })

  for (const size of ['192', '512']) {
    const icon = await request.get(`/app-icon/${size}`)
    expect(icon.ok()).toBe(true)
    expect(icon.headers()['content-type']).toBe('image/png')
  }
  expect((await request.get('/apple-touch-icon.png')).ok()).toBe(true)
})

test('on first launch the dashboard asks you to create the account', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/create-account/)
  await page.goto('/login')
  await expect(page).toHaveURL(/\/create-account/)

  await page.getByLabel('Name').fill(user.name)
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByLabel('Confirm password').fill('something else')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('.auth-error')).toHaveText('The two passwords don’t match.')

  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByLabel('Confirm password').fill(user.password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.waitForURL(url => url.pathname === '/')
  await expect(page.getByText(user.name)).toBeVisible()

  // Signing out goes to the login page, and the account can't be created twice.
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.goto('/create-account')
  await expect(page).toHaveURL(/\/login/)
})

test('a wrong password is refused', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('.auth-error')).toHaveText('That email or password is incorrect.')
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
})

test('signing in shows an empty dashboard that offers an import', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('button', { name: 'Import a statement' }).first()).toBeVisible()
})

test('a statement can be previewed and imported into a new account', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Import a statement' }).first().click()
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles(path.join(statements, 'chase-card.csv'))

  // The preview is worked out in the browser before anything is saved.
  await expect(dialog).toContainText('chase-card.csv')
  await expect(dialog).toContainText('Chase credit card · Feb 1, 2026 – Feb 9, 2026')
  await expect(dialog).toContainText('6 new transactions')

  await dialog.getByPlaceholder('e.g. Everyday Visa').fill('Test card')
  await dialog.getByPlaceholder('e.g. Chase').fill('Chase')
  await dialog.getByRole('button', { name: 'Import 6 transactions' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Imported 6 transactions.')).toBeVisible()

  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  for (const description of ['STARBUCKS STORE 00001', 'SHELL OIL 12345', 'LATE FEE']) await expect(page.getByText(description).first()).toBeVisible()
})

test('importing the same file again adds nothing', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Add data' }).click()
  await page.getByRole('button', { name: /Bank statement/ }).click()
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles(path.join(statements, 'chase-card.csv'))
  await dialog.locator('select').first().selectOption({ label: 'Test card' })
  await expect(dialog.getByRole('button', { name: 'Nothing new to import' })).toBeDisabled()
})

test('an unreadable file is explained, not imported', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Add data' }).click()
  await page.getByRole('button', { name: /Bank statement/ }).click()
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('Foo,Bar\n1,2\n') })
  await expect(dialog.locator('.import-error')).toContainText('not recognized yet')
})

test('the other views open', async ({ page }) => {
  await signIn(page)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('button', { name: 'Accounts', exact: true }).click()
  await expect(page.getByText('Test card').first()).toBeVisible()
  await page.getByRole('button', { name: 'Net worth', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Net worth', exact: true })).toHaveClass(/active/)
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(page.getByText('STARBUCKS STORE 00001').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('an account can be renamed, and your details opened, from the dashboard', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Accounts', exact: true }).click()
  await page.getByRole('button', { name: 'Edit Test card' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit Test card' })
  await dialog.getByLabel('Nickname').fill('Sapphire')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Sapphire' })).toBeVisible()

  await page.getByRole('button', { name: 'Your details' }).click()
  const details = page.getByRole('dialog', { name: 'Your details' })
  await expect(details.getByLabel('Name')).toHaveValue(user.name)
  await details.getByRole('button', { name: 'Done' }).click()
  await expect(details).toBeHidden()
})
