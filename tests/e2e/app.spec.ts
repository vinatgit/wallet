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
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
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
  await page.clock.install()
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
  const notice = page.locator('.wallet-notice', { hasText: 'Imported 6 transactions.' })
  await expect(notice).toBeVisible()
  // A confirmation goes away by itself after a few seconds.
  await page.clock.fastForward(7000)
  await expect(notice).toBeHidden()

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

test('an import asks which account the statement is for', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Add data' }).click()
  await page.getByRole('button', { name: /Bank statement/ }).click()
  const dialog = page.locator('.import-modal')
  const upload = dialog.getByLabel('Upload CSV statement')
  await upload.setInputFiles(path.join(statements, 'chase-card.csv'))

  // Nothing is chosen for you, and the import waits for it.
  const account = dialog.getByLabel('Which account is this statement for?')
  await expect(account).toHaveValue('')
  await expect(dialog).toContainText('6 transactions')
  await expect(dialog.getByRole('button', { name: 'Choose an account to import' })).toBeDisabled()

  // The file says it's from Chase, so the Chase card is one tap away.
  await expect(dialog).toContainText('Looks like Chase:')
  await dialog.getByRole('button', { name: 'Test card' }).click()
  await expect(dialog.getByLabel('Importing into').locator('option:checked')).toHaveText('Test card')
  await expect(dialog.getByRole('button', { name: 'Nothing new to import' })).toBeDisabled()

  // Another file asks again; one from a bank you have no account with suggests nothing.
  await upload.setInputFiles(path.join(statements, 'wells-fargo.csv'))
  await expect(account).toHaveValue('')
  await expect(dialog).not.toContainText('Looks like')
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

test('a purchase can be marked reimbursed, in full or in part, and spending counts only the rest', async ({ page }) => {
  await signIn(page)
  const spending = page.locator('.metric-card.featured h2')
  // 6.45 + 29.99 − 29.99 (returned) + 39.00 + 41.10
  await expect(spending).toHaveText('$87')
  // Nothing is reimbursed yet, so there's no filter for it.
  await expect(page.getByRole('button', { name: 'Reimbursed', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'More for SHELL OIL 12345' }).click()
  await page.getByRole('menuitem', { name: 'Mark as reimbursed' }).click()
  const dialog = page.getByRole('dialog', { name: 'Reimbursement' })
  await expect(dialog.getByRole('radio', { name: /Full reimbursement/ })).toBeChecked()
  await expect(dialog).toContainText('Counts as $0.00 in spending instead of $41.10.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(spending).toHaveText('$45')
  const row = page.locator('tr', { hasText: 'SHELL OIL 12345' })
  await expect(row.locator('.reimbursed-tag')).toHaveText('Reimbursed $41.10')

  await page.getByRole('button', { name: 'More for SHELL OIL 12345' }).click()
  await page.getByRole('menuitem', { name: 'Edit reimbursement' }).click()
  await dialog.getByRole('radio', { name: /Custom amount/ }).check()
  await dialog.getByLabel('Amount reimbursed').fill('50')
  await expect(dialog).toContainText('That’s more than the $41.10 purchase.')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByLabel('Amount reimbursed').fill('20')
  await expect(dialog).toContainText('Counts as $21.10 in spending instead of $41.10.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(spending).toHaveText('$67')
  await expect(row.locator('.reimbursed-tag')).toHaveText('Reimbursed $20.00')
  await expect(row.locator('.amount-original')).toHaveText('$41.10')

  // The filter lists only reimbursed expenses, with their total.
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  await page.getByRole('button', { name: 'Reimbursed', exact: true }).click()
  await expect(page.locator('.transaction-panel tbody tr')).toHaveCount(1)
  await expect(page.locator('.table-footer')).toContainText('$20.00 reimbursed')

  // With the filter on, Overview adds up what was paid back instead of what you spent.
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(page.locator('.metric-card.featured p')).toHaveText('2026 reimbursed')
  await expect(spending).toHaveText('$20')
  await expect(page.getByRole('heading', { name: 'Reimbursed over time' })).toBeVisible()
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()

  // Removing it puts the whole purchase back in spending.
  await page.getByRole('button', { name: 'More for SHELL OIL 12345' }).click()
  await page.getByRole('menuitem', { name: 'Edit reimbursement' }).click()
  await dialog.getByRole('button', { name: 'Remove reimbursement' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Reimbursed', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(spending).toHaveText('$87')
})

test('a charge can be moved to another month or split over several, and counts only there', async ({ page }) => {
  await signIn(page)
  const spending = page.locator('.metric-card.featured h2')
  const reporting = page.locator('[aria-label="Reporting period"]')
  const rows = page.locator('.transaction-panel tbody tr', { hasText: 'SHELL OIL 12345' })
  const dialog = page.getByRole('dialog', { name: 'Move/split charge' })
  const pick = async (label: string, option: RegExp | string) => {
    // These menus close when the page scrolls, so start from the top, where the filters are.
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(async () => {
      if (!(await page.getByRole('listbox').isVisible())) await page.locator(`.wallet-dropdown-trigger[aria-label="${label}"]`).click({ timeout: 1000 })
      await page.getByRole('option').filter({ hasText: option }).click({ timeout: 1000 })
    }).toPass()
  }
  const open = async () => {
    await rows.first().getByRole('button', { name: 'More for SHELL OIL 12345' }).click()
    await page.getByRole('menuitem', { name: 'Move/split charge' }).click()
  }

  // Paid on Feb 9 and moved to March: February goes down by 41.10, and the year stays the same.
  await open()
  await expect(dialog.getByRole('radio', { name: /Move to another month/ })).toBeChecked()
  await expect(dialog).toContainText('Counts as $41.10 in March 2026, instead of in February 2026.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(rows).toHaveCount(1)
  await expect(rows.locator('.split-tag')).toHaveText('Moved to Mar')
  await expect(spending).toHaveText('$87')
  await reporting.getByRole('button', { name: 'Month' }).click()
  await pick('Month', 'February')
  await expect(spending).toHaveText('$45')
  await pick('Month', 'March')
  await expect(spending).toHaveText('$41')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Mar 1, 2026')
  await expect(rows).toContainText('Paid Feb 9')
  await expect(page.locator('.spend-panel').getByRole('img', { name: 'Day 1: $41' })).toBeVisible()

  // Split evenly, from the share's own menu: each month lists its share, and the charge itself stays in February.
  await open()
  await dialog.getByRole('radio', { name: /Split evenly/ }).check()
  await dialog.getByLabel('Number of months').fill('3')
  await expect(dialog).toContainText('Counts as $13.70 a month from February 2026 to April 2026')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(spending).toHaveText('$14')
  await expect(rows).toContainText('$13.70 of $41.10 · paid Feb 9')
  await pick('Month', 'February')
  await expect(rows).toHaveCount(2)
  await expect(rows.locator('.split-tag')).toHaveText('Split Feb–Apr')
  await expect(spending).toHaveText('$59')
  // Only the charge itself can be selected.
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  await expect(rows.getByRole('checkbox')).toHaveCount(1)

  // Custom amounts can be saved once they add up.
  await open()
  await expect(dialog.getByRole('radio', { name: /Split evenly/ })).toBeChecked()
  await dialog.getByRole('radio', { name: /custom amounts/ }).check()
  await dialog.getByLabel('Amount 1').fill('40')
  await expect(dialog).toContainText('$1.10 left to place')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByLabel('Amount 2').fill('2')
  await expect(dialog).toContainText('$0.90 too much')
  await dialog.getByLabel('Amount 2').fill('1.10')
  await expect(dialog).toContainText('Adds up to $41.10')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(rows.locator('.split-tag')).toHaveText('Split Feb–Mar')

  await open()
  await dialog.getByRole('button', { name: 'Undo move/split' }).click()
  await expect(dialog).toBeHidden()
  await expect(rows).toHaveCount(1)
  await expect(page.locator('.split-tag')).toHaveCount(0)
  await page.getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(spending).toHaveText('$87')
})

test('the spending chart shows the level below what is selected: years, months or days', async ({ page }) => {
  await signIn(page)
  const chart = page.locator('.spend-panel')
  const spending = page.locator('.metric-card.featured')
  const reporting = page.locator('[aria-label="Reporting period"]')
  await expect(chart.getByRole('heading', { name: 'Spending over time' })).toBeVisible()

  // A year shows its months; clicking one opens that month, which shows its days.
  await expect(chart.locator('.section-label')).toHaveText('WITHIN 2026')
  await expect(chart.locator('.spend-column')).toHaveCount(12)
  await chart.getByRole('button', { name: /^Feb: \$87/ }).click()
  await expect(spending.locator('p')).toHaveText('Feb 2026 expenditure')
  await expect(chart.locator('.section-label')).toHaveText('FEBRUARY 2026')
  await expect(chart.locator('.spend-column')).toHaveCount(28)
  await expect(chart.getByRole('img', { name: 'Day 9: $41' })).toBeVisible()
  // The bars need no comparison: Compare is only for the category charts of a month.
  await expect(chart.getByRole('button', { name: 'Compare with' })).toHaveCount(0)
  await chart.getByRole('button', { name: 'By category' }).click()
  await expect(chart.getByRole('button', { name: 'Compare with' })).toContainText('Previous month')
  await expect(chart.locator('.spend-card').first()).toContainText('Uncategorized')
  // Hovering a category chart shows what was spent up to that day, and in the month compared.
  const spark = chart.locator('.spend-spark').first()
  const box = (await spark.boundingBox())!
  await page.mouse.move(box.x + box.width * ((4 + (8 * 292) / 27) / 300), box.y + box.height / 2)
  await expect(chart.locator('.spend-hover-label')).toContainText(/Feb 1–9 \$\d+.*Jan 1–9 \$0/)
  await page.mouse.move(0, 0)
  await expect(chart.locator('.spend-hover-label')).toHaveCount(0)
  await chart.getByRole('button', { name: 'Total' }).click()

  // All shows one bar per year and all-time numbers; a year bar opens that year.
  await reporting.getByRole('button', { name: 'All' }).click()
  await expect(spending.locator('p')).toHaveText('All-time expenditure')
  await expect(spending.locator('.delta')).toHaveText('Feb 2026 first transaction')
  await expect(page.locator('button[aria-label="Year"]')).toHaveCount(0)
  await expect(chart.locator('.section-label')).toHaveText('LONG-TERM VIEW')
  await chart.getByRole('button', { name: /^2026: / }).click()
  await expect(spending.locator('p')).toHaveText('2026 expenditure')
  await expect(chart.locator('.spend-column')).toHaveCount(12)
})

test('rows on a page can be selected and given a category together, then undone', async ({ page }) => {
  await signIn(page)
  const spending = page.locator('.metric-card.featured h2')
  await expect(spending).toHaveText('$87')
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  const rows = page.locator('.transaction-panel tbody tr')
  const count = await rows.count()
  const before = await page.getByRole('button', { name: /^Category for / }).allTextContents()

  await page.getByRole('checkbox', { name: /^Select SHELL OIL 12345/ }).check()
  await expect(page.getByRole('region', { name: 'Selected transactions' })).toContainText('1 selected')
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check()
  const bar = page.getByRole('region', { name: 'Selected transactions' })
  await expect(bar).toContainText(`${count} selected`)

  await bar.getByRole('button', { name: 'Set category for selected' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await expect(bar).toContainText(`Set ${count} transactions to Transfer.`)
  await expect(page.getByRole('button', { name: /^Category for / }).first()).toHaveText('Transfer')
  await expect(page.getByRole('checkbox', { name: 'Select all on this page' })).not.toBeChecked()

  // Undo puts every row back the way it was, and that is saved too.
  await bar.getByRole('button', { name: 'Undo' }).click()
  await expect(bar).toBeHidden()
  await expect(page.getByRole('button', { name: /^Category for / })).toHaveText(before)
  await page.reload()
  await expect(spending).toHaveText('$87')
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Category for / })).toHaveText(before)
})

test('the category filter can leave categories out', async ({ page }) => {
  await signIn(page)
  const spending = page.locator('.metric-card.featured h2')
  await expect(spending).toHaveText('$87')
  await page.getByRole('button', { name: 'Filter by category' }).click()
  await page.getByRole('button', { name: 'Exclude Uncategorized' }).click()
  await expect(page.getByRole('button', { name: 'Filter by category' })).toHaveText('All except Uncategorized')
  await expect(spending).toHaveText('$0')
  // Clicking the row again stops leaving it out.
  await page.getByRole('option', { name: /Uncategorized/ }).click()
  await expect(page.getByRole('button', { name: 'Filter by category' })).toHaveText('All categories')
  await expect(spending).toHaveText('$87')
})

test('Top merchants opens one merchant, and the merchant filter can be searched', async ({ page }) => {
  await signIn(page)
  const merchants = page.getByRole('region', { name: 'Top merchants' })
  await expect(merchants.getByRole('row', { name: /Shell Oil/ })).toContainText('$41')
  await merchants.getByRole('row', { name: /Shell Oil/ }).click()
  await expect(page.getByRole('button', { name: 'Filter by merchant' })).toHaveText('Shell Oil')
  await expect(page.locator('.metric-card.featured h2')).toHaveText('$41')
  await expect(page.getByRole('article', { name: 'Shell Oil details' })).toContainText('Usual category')
  await expect(merchants).toHaveCount(0)
  // Back to every merchant, then find one by typing.
  await page.getByRole('button', { name: 'Filter by merchant' }).click()
  await page.getByRole('button', { name: 'All merchants' }).click()
  await page.getByRole('searchbox', { name: 'Search filter by merchant' }).fill('star')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: 'Starbucks' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.metric-card.featured h2')).toHaveText('$6')
})

test('a merchant group shows bank names as one merchant, and can be ungrouped', async ({ page }) => {
  await signIn(page)
  const openGroups = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Merchant groups' }).click()
    return page.getByRole('dialog', { name: 'Merchant groups' })
  }
  let dialog = await openGroups()
  await expect(dialog).toContainText('No groups yet')
  await dialog.getByRole('button', { name: 'New group' }).click()
  await dialog.getByLabel('Group name').fill('Fuel')
  await dialog.getByRole('button', { name: 'Add a bank name' }).click()
  await page.getByRole('searchbox', { name: 'Search add a bank name' }).fill('shell')
  await page.getByRole('option', { name: 'Shell Oil' }).click()
  await dialog.getByRole('button', { name: 'Save group' }).click()
  await expect(dialog.getByRole('row', { name: /Fuel/ })).toContainText('Shell Oil')
  await dialog.getByRole('button', { name: 'Done' }).click()
  // The group stands in for the bank name on the Overview.
  const merchants = page.getByRole('region', { name: 'Top merchants' })
  await expect(merchants.getByRole('row', { name: /Fuel/ })).toContainText('$41')
  await expect(merchants.getByRole('row', { name: /Shell Oil/ })).toHaveCount(0)
  dialog = await openGroups()
  await dialog.getByRole('button', { name: 'Ungroup Fuel' }).click()
  await expect(dialog).toContainText('No groups yet')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(merchants.getByRole('row', { name: /Shell Oil/ })).toHaveCount(1)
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

  await page.getByRole('button', { name: 'Account menu' }).click()
  const menu = page.getByRole('menu', { name: 'Account menu' })
  await expect(menu.getByText(user.email)).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Profile' }).click()
  await expect(menu).toBeHidden()
  const details = page.getByRole('dialog', { name: 'Your details' })
  await expect(details.getByLabel('Name')).toHaveValue(user.name)
  await details.getByRole('button', { name: 'Done' }).click()
  await expect(details).toBeHidden()
})

test('the card view shows each card’s result, and takes a benefits estimate', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Accounts', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Do your cards pay for themselves?' })
  await expect(panel).toContainText('Sapphire')
  await expect(panel).toContainText('No fees or credits found')
  await panel.getByRole('button', { name: 'Add benefits for Sapphire' }).click()
  await panel.getByLabel('Yearly benefits for Sapphire').fill('150')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.locator('.card-verdict')).toHaveText(/^Ahead by \$150/)
  await expect(page.locator('.account-card', { hasText: 'Sapphire' })).toContainText(/Ahead by \$150/)
  // Clearing it puts the card back.
  await panel.getByRole('button', { name: 'Change benefits for Sapphire' }).click()
  await panel.getByLabel('Yearly benefits for Sapphire').fill('')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.locator('.card-verdict')).toHaveText('No fees or credits found')
})

test('past net worth balances stay locked until you unlock them', async ({ page }) => {
  const lastYear = new Date().getFullYear() - 1
  await signIn(page)
  await page.getByRole('button', { name: 'Net worth', exact: true }).click()

  // Filling a past year that has no value yet is allowed while locked.
  await page.getByRole('button', { name: '+ Add balance' }).click()
  const dialog = page.locator('.import-modal')
  await dialog.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('option', { name: /New asset/ }).click()
  await dialog.getByLabel('Name').fill('Index fund')
  await dialog.getByRole('button', { name: 'Year', exact: true }).click()
  await page.getByRole('option', { name: `Dec 31, ${lastYear}` }).click()
  await dialog.getByLabel('Balance').fill('1000')
  await dialog.getByRole('button', { name: 'Save balance' }).click()
  await expect(dialog).toBeHidden()

  // With a balance but no tax return yet, the projection says what it's waiting for instead of guessing.
  await expect(page.locator('.projection-panel')).toContainText('Wallet works this out on its own once it has a tax return')

  const row = page.getByRole('row', { name: /Index fund/ })
  const pastCell = row.locator(`[title*="Dec 31, ${lastYear}"]`)
  await expect(pastCell).toHaveText('$1,000')
  await expect(pastCell).toHaveClass(/locked/)
  await pastCell.click()
  await expect(page.getByLabel(`Index fund value for ${lastYear}`)).toHaveCount(0)

  // Replacing that value from the dialog asks you to unlock first.
  await page.getByRole('button', { name: '+ Add balance' }).click()
  await dialog.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('option', { name: /Index fund/ }).click()
  await dialog.getByRole('button', { name: 'Year', exact: true }).click()
  await page.getByRole('option', { name: `Dec 31, ${lastYear}` }).click()
  await expect(dialog.getByText(`Dec 31, ${lastYear} already has a value`)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save balance' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Unlock past years' }).click()
  await expect(dialog.getByRole('button', { name: 'Save balance' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // Unlocked, a past value changes only on Enter: clicking away drops the edit, says so, and offers it back.
  const input = page.getByLabel(`Index fund value for ${lastYear}`)
  const note = row.getByRole('status')
  await pastCell.click()
  await expect(row.locator('.nw-tip')).toHaveText('Enter to saveEsc to cancel')
  await page.getByRole('heading', { name: 'What you own and owe' }).click()
  await expect(input).toHaveCount(0)
  await expect(note).toHaveCount(0)
  await pastCell.click()
  await input.fill('5000')
  await page.getByRole('heading', { name: 'What you own and owe' }).click()
  await expect(pastCell).toHaveText('$1,000')
  await expect(note).toContainText('$5,000 wasn’t saved')
  await note.getByRole('button', { name: 'Dismiss' }).click()
  await expect(note).toHaveCount(0)
  await expect(pastCell).toHaveText('$1,000')
  await pastCell.click()
  await input.fill('4000')
  await input.press('Tab')
  await note.getByRole('button', { name: 'Save it' }).click()
  await expect(pastCell).toHaveText('$4,000')
  await expect(note).toHaveCount(0)
  // Esc is a deliberate cancel, so it needs no note.
  await pastCell.click()
  await input.fill('4500')
  await input.press('Escape')
  await expect(pastCell).toHaveText('$4,000')
  await expect(note).toHaveCount(0)
  await pastCell.click()
  await input.fill('5000')
  await input.press('Enter')
  await expect(pastCell).toHaveText('$5,000')

  await page.getByRole('button', { name: 'Lock past years' }).click()
  await expect(pastCell).toHaveClass(/locked/)
  await expect(pastCell).toHaveText('$5,000')
})

test('categories can be changed in the import preview, and large Venmo payments are left alone', async ({ page }) => {
  await signIn(page)
  const venmo = 'Date,Description,Amount\n05/01/2026,VENMO PAYMENT 1001 WEB ID: 1,72.00\n05/02/2026,VENMO PAYMENT 1002 WEB ID: 1,260.00\n05/03/2026,CORNER BAKERY,8.00\n'
  const dialog = page.locator('.import-modal')
  const open = async () => {
    await page.getByRole('button', { name: 'Add data' }).click()
    await page.getByRole('button', { name: /Bank statement/ }).click()
    await dialog.getByLabel('Upload CSV statement').setInputFiles({ name: 'may.csv', mimeType: 'text/csv', buffer: Buffer.from(venmo) })
  }

  await open()
  await expect(dialog).toContainText('$340.00 spending')
  // Above the default limit, a Venmo payment says why it has no category.
  await expect(dialog.locator('tr', { hasText: 'VENMO PAYMENT 1002' })).toContainText('over $100')
  await expect(dialog.locator('tr', { hasText: 'VENMO PAYMENT 1001' })).not.toContainText('over')

  await dialog.getByRole('button', { name: 'Category for VENMO PAYMENT 1002 WEB ID: 1' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await expect(dialog.getByRole('button', { name: 'Category for VENMO PAYMENT 1002 WEB ID: 1' })).toHaveText('Transfer')
  await expect(dialog).toContainText('$80.00 spending')
  await expect(dialog.getByRole('tab', { name: /Transfers/ })).toContainText('1')
  await dialog.getByRole('button', { name: 'Close' }).click()

  // The limit is yours to set.
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Category rules' }).click()
  const rules = page.getByRole('dialog', { name: 'Category rules' })
  await rules.getByLabel('Amount limit for payment apps').fill('50')
  await rules.getByRole('button', { name: 'Save' }).click()
  await expect(rules.getByRole('button', { name: 'Save' })).toBeDisabled()
  await rules.getByRole('button', { name: 'Done' }).click()
  await expect(rules).toBeHidden()
  await open()
  await expect(dialog.locator('tr', { hasText: 'VENMO PAYMENT 1001' })).toContainText('over $50')
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Category rules' }).click()
  await rules.getByLabel('Amount limit for payment apps').fill('100')
  await rules.getByRole('button', { name: 'Save' }).click()
  await expect(rules.getByRole('button', { name: 'Save' })).toBeDisabled()
  await rules.getByRole('button', { name: 'Done' }).click()
  await expect(rules).toBeHidden()
})

test('an import counts uncategorized rows and sets a category for several at once', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Add data' }).click()
  await page.getByRole('button', { name: /Bank statement/ }).click()
  const dialog = page.locator('.import-modal')
  const csv = 'Date,Description,Amount\n05/01/2026,QFC #101,20.00\n05/02/2026,LOCAL DINER,15.00\n05/03/2026,QFC #205,30.00\n05/04/2026,ONLINE PAYMENT THANK YOU,-50.00\n'
  await dialog.getByLabel('Upload CSV statement').setInputFiles({ name: 'bulk.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  const uncategorized = dialog.getByRole('tab', { name: /Uncategorized/ })
  const bar = dialog.getByRole('region', { name: 'Selected rows' })
  const rows = dialog.locator('.wallet-import-table tbody tr')

  // The payment is a transfer, so it isn't counted. A merchant's rows sit together.
  await expect(uncategorized).toHaveText('Uncategorized 3')
  await uncategorized.click()
  await expect(rows).toHaveCount(3)
  await expect(rows).toContainText(['LOCAL DINER', 'QFC #101', 'QFC #205'])

  await dialog.getByRole('checkbox', { name: /^Select QFC #101/ }).check()
  await dialog.getByRole('checkbox', { name: /^Select QFC #205/ }).check()
  await expect(bar).toContainText('2 selected')
  await bar.getByRole('button', { name: 'Set category for selected' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await expect(bar).toContainText('Set 2 transactions to Transfer.')
  await expect(uncategorized).toHaveText('Uncategorized 1')
  await expect(rows).toHaveCount(1)

  await bar.getByRole('button', { name: 'Undo' }).click()
  await expect(bar).toBeHidden()
  await expect(uncategorized).toHaveText('Uncategorized 3')

  // Select all covers the rows shown, and the choices are what gets imported.
  await dialog.getByRole('checkbox', { name: 'Select all rows shown' }).check()
  await bar.getByRole('button', { name: 'Set category for selected' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await expect(dialog).toContainText('Every row has a category.')
  await dialog.getByRole('tab', { name: /^All/ }).click()
  await expect(dialog.getByRole('button', { name: 'Category for QFC #205' })).toHaveText('Transfer')
  await expect(dialog).toContainText('$0.00 spending')
  await dialog.getByRole('button', { name: 'Close' }).click()
})

test('an import skips declined charges and points out statuses it doesn’t know', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Accounts' }).click()
  await page.getByRole('button', { name: /Import a statement/i }).click()
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles({
    name: 'statuses.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'Date,Time,Cardholder,Amount,Points,Balance,Status,Type,Merchant,Description',
      '2026-09-01,10:00:00,Jane Tester,25.00,0,,Posted,Purchase,Local Diner,Local Diner',
      '2026-09-02,10:00:00,Jane Tester,310.00,0,,Declined,Purchase,Concert Tickets,Concert Tickets',
      '2026-09-03,10:00:00,Jane Tester,50.00,0,,Other,Fee,Annual Subscription,Annual Subscription',
      '2026-09-04,10:00:00,Jane Tester,76.20,0,,Reversed,Purchase,Book Fair,Book Fair',
      '2026-09-06,10:00:00,Jane Tester,-76.20,0,,Posted,Refund,Book Fair,Book Fair',
      '2026-09-08,10:00:00,Jane Tester,41.00,0,,Reversed,Purchase,Toy Shop,Toy Shop',
    ].join('\n')),
  })
  const tab = (name: RegExp) => dialog.getByRole('tab', { name })
  const rows = dialog.locator('.wallet-import-table tbody tr')
  await expect(tab(/^All/)).toHaveText('All 6')
  // Every row is listed, in the file's order. Only what isn't plain gets a note.
  await expect(rows.nth(1)).toContainText('Concert TicketsNot importing: declined')
  await expect(rows.nth(2)).not.toContainText('Status')
  await expect(rows.nth(3)).toContainText('Reversed, cancelled out by the refund on Sep 6, 2026')
  await expect(rows.nth(5)).toContainText('Toy ShopNot importing: reversed')
  // The reason is summed up first, then given row by row.
  await expect(dialog).toContainText('2 rows won\'t be imported: 1 declined, 1 reversed.')
  await dialog.getByRole('button', { name: 'See why' }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Concert Tickets')
  await expect(rows.first()).toContainText('The bank says this charge didn’t go through')
  await tab(/Check status/).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Status: Other. No refund or repeat of it in this file')

  // Say what "Other" means at this bank, then take it back.
  const other = dialog.getByRole('group', { name: 'Rows marked Other' })
  await other.getByRole('button', { name: 'Always skip' }).click()
  await expect(other).toContainText('Always skipped')
  await expect(tab(/Not importing/)).toHaveText('Not importing 3')
  await other.getByRole('button', { name: 'Undo' }).click()
  await other.getByRole('button', { name: 'Always import' }).click()
  await expect(other).toContainText('Always imported')
  await tab(/^All/).click()
  await expect(rows).toHaveCount(6)
  await expect(tab(/Check status/)).toBeHidden()

  // You can choose not to import a row.
  await dialog.locator('#import-account').selectOption('new')
  await dialog.getByLabel('Nickname').fill('Status card')
  await dialog.getByLabel('Institution').fill('Robinhood')
  await dialog.getByRole('checkbox', { name: /^Select Local Diner/ }).check()
  await dialog.getByRole('button', { name: 'Don\'t import', exact: true }).click()
  await expect(dialog.getByRole('row', { name: /Local Diner/ })).toContainText('Not importing: you chose not to import this')
  await expect(tab(/Not importing/)).toHaveText('Not importing 3')
  await dialog.getByRole('button', { name: 'Import 3 transactions' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Imported 3 transactions, skipped 1 you chose not to import, skipped 1 reversed/)).toBeVisible()

  // The choice is listed with the category rules, where it can be removed.
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Category rules' }).click()
  const statuses = page.getByRole('region', { name: 'Bank statuses' })
  await expect(statuses).toContainText('“Other” from Robinhood')
  await statuses.getByRole('button', { name: /^Remove your choice/ }).click()
  await expect(statuses).toBeHidden()
})

test('a rule you add in Category rules can update past transactions, and be removed', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Category rules' }).click()
  const rules = page.getByRole('dialog', { name: 'Category rules' })
  await rules.getByRole('button', { name: 'Add a rule' }).click()
  await rules.getByPlaceholder('e.g. Costco or Venmo').fill('Shell Oil')
  await rules.getByRole('button', { name: 'Category for the new rule' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await rules.getByRole('button', { name: 'Add rule' }).click()

  // It offers to update the transactions the rule covers, showing them first.
  const apply = page.getByRole('dialog', { name: 'Update existing transactions' })
  await expect(apply).toContainText('SHELL OIL 12345')
  await apply.getByRole('button', { name: 'Update 1 transaction' }).click()
  await expect(apply).toBeHidden()

  // Back in the list, the rule is yours.
  const row = rules.locator('tr', { hasText: 'Shell Oil' })
  await expect(row).toContainText('Set by you')
  await expect(rules.getByRole('button', { name: 'Category for Shell Oil' })).toHaveText('Transfer')
  await rules.getByRole('button', { name: 'Remove your rule for Shell Oil' }).click()
  // The transaction you updated is now your own choice, so the same rule is learned from it.
  await expect(row).toContainText('Learned')
  await expect(row).toContainText('1 of 1 of your choices')
  await rules.getByRole('button', { name: 'Done' }).click()

  // Put the transaction back as it was for the tests that follow.
  await page.getByRole('button', { name: 'Transactions', exact: true }).click()
  await page.getByRole('button', { name: /^Category for SHELL OIL 12345/ }).first().click()
  await page.getByRole('option', { name: /Uncategorized/ }).click()
  await expect(page.getByRole('button', { name: /^Category for SHELL OIL 12345/ }).first()).toHaveText('Uncategorized')
})

test('a rule can cover everything else on one account', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Category rules' }).click()
  const rules = page.getByRole('dialog', { name: 'Category rules' })
  await rules.getByRole('button', { name: 'Add a rule' }).click()
  await rules.getByRole('button', { name: 'Account for the new rule' }).click()
  // The card imported earlier (renamed by an earlier test).
  const card = page.getByRole('option').nth(1)
  const cardName = (await card.textContent())!.trim()
  await card.click()
  // With an account and no merchant, the rule is for everything else on it, so there's no amount.
  await expect(rules.getByLabel('Exact amount')).toBeDisabled()
  await rules.getByRole('button', { name: 'Category for the new rule' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await rules.getByRole('button', { name: 'Add rule' }).click()

  const apply = page.getByRole('dialog', { name: 'Update existing transactions' })
  await expect(apply).toContainText(`everything else on ${cardName}`)
  await apply.getByRole('button', { name: 'Only future imports' }).click()

  const row = rules.locator('tr', { hasText: `Everything else on ${cardName}` })
  await expect(row).toContainText('Set by you')
  await rules.getByRole('button', { name: `Remove your rule for everything else on ${cardName}` }).click()
  await expect(row).toHaveCount(0)
  await rules.getByRole('button', { name: 'Done' }).click()
})

test('after an import, new recurring charges are listed to review until you say Got it', async ({ page }) => {
  await signIn(page)
  // Two months of a new subscription on a new card, and a bill with three monthly charges.
  const csv = [
    'Date,Description,Amount',
    '10/25/2026,HLU*HULUPLUS HULU.COM/BILL,13.25',
    '11/25/2026,HLU*HULUPLUS HULU.COM/BILL,13.25',
    '10/08/2026,CLASSPASS,79.00',
    '11/08/2026,CLASSPASS,139.00',
    '12/08/2026,CLASSPASS,99.00',
    '12/10/2026,TRADER JOES #552,31.20',
  ].join('\n')
  const importFile = async (name: string, source: string) => {
    await page.getByRole('button', { name: 'Add data' }).click()
    await page.getByRole('button', { name: /Bank statement/ }).click()
    await page.locator('.import-modal').getByLabel('Upload CSV statement').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(`${source}\n`) })
  }
  await importFile('recurring.csv', csv)
  const dialog = page.locator('.import-modal')
  await dialog.locator('select').first().selectOption({ label: '+ New account' })
  await dialog.getByPlaceholder('e.g. Everyday Visa').fill('Streaming card')
  await dialog.getByPlaceholder('e.g. Chase').fill('Chase')
  await dialog.getByRole('button', { name: 'Import 6 transactions' }).click()

  // The dialog stays open on its last step.
  const review = dialog.getByRole('region', { name: 'Recurring charges to review' })
  await expect(review).toBeVisible()
  await expect(page.getByText('Imported 6 transactions.')).toBeVisible()
  const hulu = review.locator('li', { hasText: 'Hlu Huluplus' })
  await expect(hulu).toContainText('New · Monthly')
  await expect(hulu).toContainText('$13.25 a month since Oct 25, 2026, 2 charges so far. About $159 a year.')
  await expect(hulu).toContainText('Streaming card')
  const classpass = review.locator('li', { hasText: 'Classpass' })
  await expect(classpass).toContainText('New bill · Monthly')
  await expect(classpass).toContainText('$79 to $139 a month')

  // See charges lists them in place.
  await hulu.getByRole('button', { name: 'See charges' }).click()
  await expect(hulu.getByRole('table', { name: 'Charges from Hlu Huluplus' }).locator('tr')).toHaveCount(2)

  // Got it hides one. Done closes; the other comes back at the next import.
  await hulu.getByRole('button', { name: 'Got it' }).click()
  await expect(review.locator('li')).toHaveCount(1)
  await review.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('region', { name: 'Recurring charges to review' })).toHaveCount(0)

  await importFile('december.csv', 'Date,Description,Amount\n12/12/2026,TRADER JOES #552,12.00')
  await dialog.locator('select').first().selectOption({ label: 'Streaming card' })
  await dialog.getByRole('button', { name: 'Import 1 transaction' }).click()
  await expect(review.locator('li')).toHaveCount(1)
  await expect(review.locator('li')).toContainText('Classpass')
  await review.getByRole('button', { name: 'Got it' }).click()
  await expect(review).toContainText('All reviewed.')
  await review.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()

  // The import message is still there once the dialog closes, and goes away on moving to another page.
  const notice = page.locator('.wallet-notice', { hasText: 'Imported 1 transaction' })
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Net worth', exact: true }).click()
  await expect(notice).toHaveCount(0)
})

test('a merge suggestion can leave out names that don’t belong', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Add data' }).click()
  await page.getByRole('button', { name: /Bank statement/ }).click()
  const csv = 'Date,Description,Amount\n12/14/2026,SEATTLE CITY LIGHT,80.00\n12/15/2026,SEATTLE PARKING 22,12.00\n12/16/2026,SEATTLE THAI KITCHEN,30.00\n'
  const dialog = page.locator('.import-modal')
  await dialog.getByLabel('Upload CSV statement').setInputFiles({ name: 'seattle.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await dialog.locator('select').first().selectOption({ label: 'Streaming card' })
  await dialog.getByRole('button', { name: 'Import 3 transactions' }).click()
  const review = page.getByRole('region', { name: 'Recurring charges to review' })
  if (await review.count()) await review.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Merchant groups' }).click()
  const groups = page.getByRole('dialog', { name: 'Merchant groups' })
  const suggestion = groups.getByRole('region', { name: 'Suggested groups' })
  await expect(suggestion).toContainText('Seattle Thai')
  await suggestion.getByRole('checkbox', { name: /Seattle Thai/ }).uncheck()
  await expect(suggestion).toContainText('Merge 2 of 3')
  await suggestion.getByRole('textbox').fill('City of Seattle')
  await suggestion.getByRole('button', { name: 'Merge' }).click()
  const row = groups.getByRole('row', { name: /City of Seattle/ })
  await expect(row).toContainText('Seattle City')
  await expect(row).toContainText('Seattle Parking')
  await expect(row).not.toContainText('Seattle Thai')
  // One name left on its own isn't a suggestion any more.
  await expect(suggestion).toHaveCount(0)
  await groups.getByRole('button', { name: 'Ungroup City of Seattle' }).click()
  await groups.getByRole('button', { name: 'Done' }).click()
})

test('re-checking past imports lists what would change, and applies only what you keep', async ({ page }) => {
  await signIn(page)
  const importFile = async (name: string, rows: string[], account: 'new' | string) => {
    await page.getByRole('button', { name: 'Accounts' }).click()
    await page.getByRole('button', { name: /Import a statement/i }).click()
    const dialog = page.locator('.import-modal')
    await dialog.getByLabel('Upload CSV statement').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(['Date,Description,Amount', ...rows].join('\n')) })
    await dialog.locator('#import-account').selectOption(account === 'new' ? 'new' : { label: account })
    if (account === 'new') {
      await dialog.getByLabel('Nickname').fill('Re-check card')
      await dialog.getByLabel('Institution').fill('Test Bank')
    }
    await dialog.getByRole('button', { name: /^Import \d+ transaction/ }).click()
    await expect(dialog).toBeHidden()
  }
  const rows = ['07/01/2026,HARBOR BOOKS,20.00', '07/02/2026,CITY MUSEUM,15.00']
  await importFile('first.csv', rows, 'new')
  await importFile('second.csv', [...rows, '07/03/2026,GARDEN SHOP,30.00'], 'Re-check card')

  const row = (name: string) => page.locator('.import-row').filter({ hasText: name })
  const dialog = page.locator('.import-modal')
  // Everything matches, so there's nothing to do.
  await row('second.csv').getByRole('button', { name: 'Re-check' }).click()
  await expect(dialog).toContainText('Nothing to change.')
  await dialog.getByRole('button', { name: 'Done' }).click()

  // Undoing the first import takes the two shared rows with it, though the second file has them too.
  await row('first.csv').getByRole('button', { name: 'Undo' }).click()
  await page.locator('.modal-backdrop').getByRole('button', { name: /^(Undo|Remove|Delete)/ }).click()
  await expect(row('first.csv')).toBeHidden()

  await row('second.csv').getByRole('button', { name: 'Re-check' }).click()
  await expect(dialog.getByRole('tab', { name: /^All/ })).toHaveText('All 2')
  await expect(dialog).toContainText('Spending up $35.00')
  await dialog.getByRole('button', { name: /^Don’t add: CITY MUSEUM/ }).click()
  await expect(dialog.getByRole('row', { name: /CITY MUSEUM/ })).toContainText('Won’t be added')
  await expect(dialog.getByRole('tab', { name: /Not changing/ })).toHaveText('Not changing 1')
  await expect(dialog).toContainText('Spending up $20.00')
  await dialog.getByRole('checkbox', { name: /^Select HARBOR BOOKS/ }).check()
  await dialog.getByRole('button', { name: 'Set category for selected' }).click()
  await page.getByRole('option', { name: /Transfer/ }).click()
  await expect(dialog).toContainText('Spending stays the same')
  await dialog.getByRole('button', { name: 'Apply 1 change' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Re-checked your imports: 1 added.')).toBeVisible()
  await expect(row('second.csv')).toContainText('2 transactions')
})
