import { expect, test, type Locator, type Page } from '@playwright/test'
import { FakeBank, FakePlaid } from '../helpers/fake-plaid'
import { signIn } from './helpers'

// Bank sync in a real browser, against a stand-in for Plaid (tests/helpers/fake-plaid.ts).

test.describe.configure({ mode: 'serial' })

const plaid = new FakePlaid()
const testbank = new FakeBank('Testbank', [
  { account_id: 'card', name: 'Testbank Platinum', mask: '7788', type: 'credit', subtype: 'credit card' },
  { account_id: 'savings', name: 'Testbank Savings', mask: '9900', type: 'depository', subtype: 'savings' },
])
testbank.add(
  { transaction_id: 'a', account_id: 'card', date: '2026-12-29', name: 'PINE STREET BOOKS', amount: 18.5 },
  { transaction_id: 'b', account_id: 'card', date: '2026-12-30', name: 'HARBOR BISTRO', amount: 42 },
)
test.beforeAll(() => plaid.start(3124))
test.afterAll(() => plaid.stop())

const openAccounts = (page: Page) => page.getByRole('navigation').getByRole('button', { name: 'Accounts' }).click()

/** Opens the bank's page the dialog starts, and signs in there. */
async function signInAtBank(page: Page, start: Locator) {
  const popup = page.waitForEvent('popup')
  await start.click()
  const bankPage = await popup
  await bankPage.getByRole('button', { name: 'Sign in and share' }).click()
  await expect(bankPage.getByText('You can close this page')).toBeVisible()
  await bankPage.close()
}

test('a bank is connected with your own keys, and syncs into the accounts you choose', async ({ page }) => {
  plaid.next = testbank
  await signIn(page)
  await openAccounts(page)
  await expect(page.getByLabel('Connected banks')).toHaveCount(0)
  await page.getByRole('button', { name: 'Connect a bank' }).click()

  const setup = page.getByRole('dialog', { name: 'Set up Plaid' })
  await setup.getByLabel('Client ID').fill(plaid.clientId)
  await setup.getByLabel('Production secret').fill('the sandbox one')
  await setup.getByRole('button', { name: 'Check and save keys' }).click()
  await expect(setup.getByRole('alert')).toContainText('Production secret, not the Sandbox one')
  await setup.getByLabel('Production secret').fill(plaid.secret)
  await signInAtBank(page, setup.getByRole('button', { name: 'Check and save keys' }))

  const match = page.getByRole('dialog', { name: 'Match your accounts' })
  await match.getByRole('button', { name: 'Wallet account for Testbank Platinum •• 7788' }).click()
  await page.getByRole('option', { name: '+ New account' }).click()
  await expect(match.getByText('all the history Plaid has')).toBeVisible()
  await expect(match.getByRole('button', { name: 'Choose an account for •• 9900' })).toBeDisabled()
  await match.getByLabel('Sync Testbank Savings •• 9900').uncheck()
  await match.getByRole('button', { name: 'Save and sync' }).click()

  await expect(page.getByRole('status')).toContainText('Brought in 2 new transactions from Testbank')
  await expect(page.getByLabel('Connected banks')).toContainText('Up to date')
  await expect(page.locator('.account-card', { hasText: 'Testbank Platinum' })).toContainText('Synced by Plaid')
})

test('statements can\'t go into a synced account', async ({ page }) => {
  await signIn(page)
  await openAccounts(page)
  await page.getByRole('button', { name: 'Import a statement' }).click()
  await page.getByLabel('Upload CSV statement').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n2026-12-31,Corner Shop,5.00\n') })
  await expect(page.locator('#import-account option', { hasText: 'Testbank Platinum' })).toBeDisabled()
})

test('when the bank wants a new sign-in, statements work until you do, without duplicates', async ({ page }) => {
  testbank.error = 'ITEM_LOGIN_REQUIRED'
  await signIn(page)
  await openAccounts(page)
  await page.getByRole('button', { name: 'Sync now' }).click()
  const check = page.getByLabel('Accounts to check').getByRole('listitem').filter({ hasText: 'Testbank' })
  await expect(check).toContainText('Sign in again')

  await check.getByRole('button', { name: 'Import statement' }).click()
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles({ name: 'platinum.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n2026-12-31,Harbor Bistro Seattle WA,42.00\n2026-12-31,Lakeside Cinema,15.00\n') })
  await expect(dialog.locator('.import-not-importing')).toContainText('1 row won\'t be imported: 1 possible duplicate')
  await dialog.getByRole('button', { name: 'Import 1 transaction' }).click()
  await expect(page.locator('.wallet-notice')).toContainText('skipped 1 possible duplicate from Plaid')

  // Back again: what you imported meanwhile isn't brought in twice.
  testbank.add({ transaction_id: 'c', account_id: 'card', date: '2027-01-02', name: 'LSC 0042', amount: 15 })
  await signInAtBank(page, check.getByRole('button', { name: 'Sign in again' }))
  await expect(page.locator('.wallet-notice')).toContainText('1 possible duplicate to review')
  await page.getByRole('button', { name: 'Review' }).click()
  const review = page.getByRole('dialog', { name: 'Possible duplicates' })
  await expect(review).toContainText('Lakeside Cinema')
  await review.getByRole('button', { name: 'Import anyway' }).click()
  await review.getByRole('button', { name: 'Import 1' }).click()
  await expect(page.locator('.wallet-notice')).toContainText('Imported 1 transaction.')
})

test('disconnecting can take the bank\'s transactions with it', async ({ page }) => {
  await signIn(page)
  await openAccounts(page)
  await page.getByRole('button', { name: 'Disconnect Testbank' }).click()
  const dialog = page.getByRole('dialog', { name: 'Disconnect Testbank?' })
  await expect(dialog).toContainText('doesn’t give the connection back')
  await dialog.getByLabel('Also delete the 3 transactions').check()
  await dialog.getByRole('button', { name: 'Disconnect and delete 3' }).click()
  await expect(page.locator('.wallet-notice')).toContainText('Disconnected Testbank.')
  expect(testbank.removed).toBe(true)
  await expect(page.locator('.account-card', { hasText: 'Testbank Platinum' })).not.toContainText('Plaid')
})
