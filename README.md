# Wallet

A private desktop app for tracking your spending and net worth. You import the statement files
your banks and cards already give you, or connect US banks through your own Plaid account, and
Wallet shows where the money goes, year by year and month by month. It runs entirely on your own
computer: there is no Wallet cloud service and no Wallet account to sign up for. Your data stays in
a folder on your disk.

![Overview of a year: totals, spending by month and by category](docs/screenshots/spending-chart/3-year-total.png)

## What it does

- **Imports bank and card statements** (CSV) from Chase, American Express, Bank of America,
  Wells Fargo, Citi, Bilt, Robinhood and any file with date, description and amount columns.
  Overlapping statements are safe: rows already imported are skipped.
- **Syncs US banks, if you want it to**, with your own free [Plaid](https://plaid.com) keys: new
  transactions come in by themselves, account by account, next to the ones you import. See
  [Bank sync](#bank-sync).
- **Shows your spending** for all time, a year or a month: totals, averages, the biggest change,
  the fastest-growing category, and one chart you can view in total or per category against the
  previous period.
- **Breaks spending down by merchant**: what you spent where, how often and the average bill,
  which merchants moved a category, and price changes on subscriptions and fixed bills.
- **Learns your categories** from the choices you make, and leaves a transaction uncategorized
  when it isn't sure, instead of guessing. Every rule is listed, and you can pin one, turn it
  off or add your own.
- **Handles the things that aren't spending**: card payments and moves between your own accounts
  are recognised as transfers, refunds reduce spending, and expenses someone paid you back for
  can be marked reimbursed, in full or in part.
- **Counts a charge in the months it belongs to**: move rent paid on Dec 30 to January, or split a
  yearly insurance bill over 12 months.
- **Spots new recurring charges** when you import: a subscription or bill that just started
  repeating, or a subscription whose price went up, with one tap to say you've seen it.
- **Points out accounts that need a look**: one whose data stops well before today
  (a statement you forgot to import), with a note if you haven't used it for a year and what it
  still costs in fees.
- **Shows whether each credit card pays for itself**: the fees it charged against the credits
  and cash back you filed under fees, with room for benefits a statement never shows.
- **Tracks net worth**: accounts, investments, assets and liabilities at the end of each year and
  today, plus income and tax for each tax year.
- **Works in US dollars or Indian rupees**, chosen when you create your account. Tax returns
  follow the country: calendar years and W-2 wages in dollars, financial years and Form 16
  salary in rupees.
- **Keeps itself up to date** from this repo's releases, on Mac and Windows.

## Download

| System                     | Download                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| Mac (Apple silicon)        | [Wallet-arm64.dmg](https://github.com/vinatgit/wallet/releases/latest/download/Wallet-arm64.dmg)         |
| Windows (64-bit Intel/AMD) | [Wallet-Setup-x64.exe](https://github.com/vinatgit/wallet/releases/latest/download/Wallet-Setup-x64.exe) |

These links always point at the latest release. Wallet isn't signed with a paid Apple or
Microsoft certificate, so each system asks you to confirm once:

- **Mac**: open the disk image and drag Wallet into Applications. The first time you open it,
  macOS blocks it: choose System Settings → Privacy & Security → **Open Anyway**.
- **Windows**: open the installer. SmartScreen says "Windows protected your PC": choose
  **More info → Run anyway**. It installs for your user only (no admin rights), with Start menu
  and desktop shortcuts.

On first launch Wallet creates an empty database and asks you to create your account: your name
(imports use it to recognise transfers between your own accounts), email, password and home
currency. There is one account per copy of Wallet; after it exists, sign-up is closed.

To check a download, compare its SHA-256 with `SHA256SUMS.txt` on the
[release page](https://github.com/vinatgit/wallet/releases/latest): `shasum -a 256 Wallet-arm64.dmg`
on a Mac, or `Get-FileHash Wallet-Setup-x64.exe` in PowerShell.

## Using the app

The dashboard has four tabs: **Overview**, **Transactions**, **Accounts** and **Net worth**. The
account icon opens a menu with **Profile** (name, email, password), **Category rules** and
**Sign out**.

### Overview

Pick **All**, **Year** or **Month** at the top, and narrow it by category and by merchant
(include or exclude either) and by account. The merchant filter has a search box.

- **Cards** show the total for the period, the average (per month, or per full year in All), the
  biggest change against the previous period (and the merchant that moved it most), the most
  frequent merchant and, in All, the fastest-growing category.
- **Spending over time** shows one level below what you picked: years in All, months in a year,
  days in a month. Click a bar to go into it. Switch from **Total** to **By category** for a
  small chart per category, each compared with the previous year, or in Month with the previous
  month or the same month last year.
- **By category** lists each category's amount and share. Click one to see its transactions, and
  use **Manage** to add or delete categories.
- **Top merchants** lists each merchant's visits, average bill and spend, and its change against
  the previous period. Sort it **By spend** or **By change**. Filter to one category and it opens
  sorted by change, so it shows which merchants drove that category up or down, including new
  ones and ones you stopped using. Click a merchant to see it on its own.
- **One merchant**: pick a single merchant and the cards show its visits and average bill, the
  chart shows its spending, and a panel in place of **By category** shows its usual category,
  first and last purchase, the cards you paid with, and either its price changes (for a charge
  that repeats at one amount, like a subscription) or its average bill by year.
- **Merchant groups** (account menu) show several bank names as one merchant, with one total:
  COSTCO WHSE and COSTCO GAS as Costco, say. Delivery and ride apps (DoorDash, Grubhub,
  Instacart, Lyft, Uber, Uber Eats) are grouped for you. Names that start with the same word are
  suggested: untick any name that doesn't belong, then **Merge** the rest or **Keep separate**. A group of one name renames a
  merchant. Groups never change categories: category rules still use each bank name on its
  own, so Costco gas can stay Transport while the warehouse stays Groceries.

![Spending over time, by category](docs/screenshots/spending-chart/4-year-by-category.png)

![One merchant: price changes on a subscription](docs/screenshots/merchants/5-netflix-price-changes.png)

### Transactions

Search, filter by category and account, and set each transaction's category. **Export** saves
the rows you're looking at as a CSV file.

- When you categorize a transaction, Wallet offers to apply the same category to similar ones.
- Tick several rows on a page to set their category together, with **Undo**.
- The **•••** menu on an expense has **Mark as reimbursed**, in full or for a custom amount.
  Totals then count only what you paid, and a **Reimbursed** filter shows what was paid back.
- **Move/split charge**, in the same menu, changes the months an expense counts in: move it to
  another month, split it evenly over several, or choose the amount for each. Totals, averages and
  charts use those months, with each share on the 1st. The transaction keeps its real date and
  amount, with a tag such as "Split Jan–Dec", and each month lists its share. Shares for later
  months count once those months arrive.

![A month with a split charge and its share](docs/screenshots/move-split/5-january-list.png)

**Transfer** and **Income** aren't spending: card payments, moves between your own accounts,
investing and tax payments are recognised as transfers on import and left out of totals. Refunds
and cash back reduce spending.

### How categories are learned

Imports learn from the categories you choose yourself, and fill one in only when your choices
are clear: a merchant and exact amount you've categorized the same way at least twice (a regular
$79.99 charge), or a merchant where at least three in four of your choices agree. Mixed choices
leave the row uncategorized. Venmo, Zelle, PayPal, Cash App and UPI payments only ever match on
the exact amount, and above a limit you set under **Category rules** ($100 or ₹10,000 to start
with) they are always left for you.

Only your most recent choices count: the latest 20 for each merchant (or merchant and amount),
and the latest 50 for each account. When your habit changes, a few corrections leave the
merchant uncategorized, and about 15 make the new category the rule.

When nothing is known about a merchant, the account is a last resort: if at least 90% of your
choices on a card (5 or more) agree, new merchants on that card get that category.

**Category rules** also lists every rule, highest priority first: the ones you set, then
learned, mixed and off. You can pin a category for a merchant or a merchant and exact amount
(a pinned Zelle rent applies above the limit too), turn a rule off so it never fills anything
in, or add your own. A rule can be limited to one account ("Costco on the Citi card"), or cover
everything else on an account ("anything else on the Amex Gold is Dining"), which applies only
when no merchant rule does. A merchant name you type also covers longer names that start with
it, so "Costco" covers "Costco Whse". Learning never changes a rule you set. When you pin one, Wallet offers to
update the existing transactions it covers, showing them first.

### Accounts

Bank accounts and credit cards, in separate sections, created as you import statements or connect
banks. Each
account has **View transactions** and **Close account**. Closed accounts move to a **Closed
accounts** section and drop out of filters and import choices; their transactions still count.
Each card also shows **Data through**: the last day its statements or transactions cover.

**Accounts to check**, at the top of Accounts, lists accounts that are **Behind**: their data ends
more than 45 days before today. The Accounts tab then shows a count badge, in the sidebar and on
the phone's tab bar, so you see it from any tab. Each account is measured on its own, so importing
one never flags another. **Import statement** opens the import with that account chosen. If nothing
happened on the account, **No new activity** marks it up to date through today, and it stays quiet
for 45 days. An import also names any other accounts still behind. Banks that stopped syncing and
possible duplicates from [bank sync](#bank-sync) are listed here too.

An account whose data shows a year without any activity of your own (interest, fees and card
payments don't count) is tagged **Unused** on its card. That alone never puts it in the list, but
when it's behind, its row also says when you last used it and what it still charged in fees. Close
it from its card if you no longer want it.

![Accounts to check: two accounts behind, one of them unused](docs/screenshots/account-check/1-accounts-to-check.png)
![The Accounts tab's badge](docs/screenshots/account-check/3-badge.png)

**Do your cards pay for themselves?** For each open credit card, over its latest 12 months:

- **Fees**: what the card charged you, found on its own. That's anything the bank marked as a fee
  (annual fee, late fee, interest) that you left under your fees category or uncategorized, and a
  purchase you filed under fees that reads like the card's own charge ("annual", "membership",
  "renewal", "subscription"). A fee you moved to another category, such as award-flight taxes
  under Flights, is that category's spending instead. A yearly fee counts once.
- **Credits**: statement credits and cash back on the card that you filed under your fees
  category. Credits you filed in their own category (a dining credit under Dining) lower that
  spending instead; they're listed under the card but not counted. A fee and a credit of the
  same amount within 60 days, like a refunded late fee, cancel out.
- **Benefits you add** (optional): one yearly amount for what never shows on a statement, such as
  points or lounge access. It changes only the card's result, never your spending.

The result reads **Net cost $215 a year** or **Ahead by $305 a year** (or "in 3 months" for a
newer card), and also shows on the card's tile. Open a card to see each fee and credit counted.

**Recent imports** lists each statement file; an import can be moved to another account or
undone.

### Net worth

- **Balances**: every bank account, investment account, asset and liability with its value at
  the end of each year (Dec 31) and today. Click a value to edit it, or use **+ Add balance**,
  which can also create a new account. A year left blank carries the previous value forward, and
  **+ Earlier year** adds years before your first import. Past years are locked until you choose
  **Unlock past years**, and then save only when you press Enter. Credit cards are left out, since they're paid off in full; add one as a
  liability if you carry a balance. Closed items move to a collapsed **Closed** group, and their
  past values still count.
- **Tax returns**: one column per tax year with W-2 wages, interest income, capital gains, any
  other income lines you add, tax paid, the effective tax rate and after-tax income. Use
  **+ Add tax return**, or click a value to edit that year. With rupees as your home currency
  the section follows India instead: financial years (FY 2025–26, April to March), gross salary
  from Form 16, and tax paid as TDS, advance and self-assessment tax from Form 26AS / AIS.
- Charts of assets, liabilities and net worth, and of income and tax by year. Hover a year for
  its figures.

### Savings rate and projection

**Net worth** shows where you're heading, with nothing to fill in. Your savings rate for a year
is your after-tax income from that year's tax return minus what you spent. The projection grows
income and spending at your own yearly rates, and your net worth at the return your balances
have shown beyond what you saved. While your history is short, each rate is blended with a
typical figure (3% growth, 5% returns) that fades as years are added, and the likely range
around the line narrows with it. It also shows when you'd reach the next round amounts, such as
$500K or $1M. It needs a balance, a tax return and one full year of transactions.

### Home currency

You choose US dollars or Indian rupees when you create your account, and it can't be changed
afterwards. Amounts are shown in that currency throughout; rupees use Indian digit grouping
(₹1,00,000), and tax returns follow Indian financial years. Wallet doesn't convert between currencies, so import statements in your home
currency.

## Importing statements

Use **Add data → Bank statement** on Overview or Transactions, or **Import a statement** on
Accounts. Recognised CSV exports:

- Chase checking and credit cards
- American Express
- Bank of America checking and credit cards (including Alaska Airlines / Atmos)
- Wells Fargo credit cards
- Citi credit cards (including Costco and American Airlines)
- Bilt
- Robinhood credit card
- Any other file with date, description and amount columns (the sign convention is worked
  out from the rows)

Choose the file, then the account it's for. Wallet never picks the account for you: most banks'
files don't say which account they're from. When it recognises the bank, your accounts there are
offered as one-tap suggestions.

![Choosing the account for a statement](docs/screenshots/import-account/1-choose-account.png)

Before anything is saved, a preview shows every row with its type and suggested category,
which you can change there,
and says how many won't be imported. Those are greyed out with the reason, and **Not importing** lists
them on their own: declined, failed or canceled charges, pending rows, balance lines, rows that can't
be read, and ones you chose not to import. A "Reversed" charge is imported only when the file also has
the refund that cancels it out; otherwise it isn't, unless you choose **Include**. To keep other rows
out, tick them and choose **Don't import**; that's remembered for later statements for that account. **Check status** lists rows whose bank status Wallet doesn't know, such as
"Other", and what else the file shows about them, such as a matching refund. They're imported, because many are real charges, unless you choose **Always
skip**. That choice (or **Always import**) is remembered for that bank, and listed under **Category
rules**, where you can change or remove it.
**Uncategorized** counts the rows still without a category and lists them by merchant. Tick rows to
set their category together, with **Undo**; you can also import with some left uncategorized. Imports
never create categories. The original file is kept in `uploads/` in your data folder, and rows already imported
for the same account are skipped, so overlapping statements are safe to import.

![Setting a category for several rows at once](docs/screenshots/import-account/2-uncategorized.png)

**Re-check past imports**, under Accounts → Recent imports, reads your saved statement files again
with the current version of Wallet, so an import fix also reaches statements you imported earlier.
**Re-check** on one import does the same for just that file. It lists every difference (rows to
remove, such as declined charges, rows to add, and rows whose type or details change), and nothing is
saved until you apply it:

- Transactions you already have are never recategorized, even if your category rules have changed.
  Only new rows, and transfers or income that turn out to be spending, get a category from your
  rules, and each shows where it came from. **Uncategorized** lists the ones left without.
- Each row says what will happen to it (**Will be removed**, **Will be added**, **Will change**), with
  a button to keep things as they are. Declined charges are removed even if you categorized them.
- A few start under **Not changing**, with the reason: removing something you marked reimbursed,
  moved or split, or wrote a note on, and changes that would drop a category. They show what they
  are now, with the suggested change beneath. A type that differs only because of a category you chose isn't listed.
  Rows you chose not to import start there too.
- The database is copied to `backups/` first. If a file is missing or can't be read, its
  transactions stay as they are.

![Reviewing what a re-check would change](docs/screenshots/recheck/1-review.png)

**Recurring charges to review** is the import's last step, shown only when there is something to
look at. It works from what you've imported, with nothing to set up:

- A charge is **recurring** when one merchant charges on a steady rhythm (weekly, monthly,
  quarterly or yearly), about once per cycle. Groceries and takeout repeat too, but not on a
  schedule, so they're left out. A fixed amount is a subscription; a monthly charge whose amount
  changes is a **bill** (phone, utilities).
- It's **new** once a monthly or yearly subscription has charged twice (a weekly one 4 times, a
  quarterly one 3 times), or a bill 3 times. A yearly charge shows up at its second payment.
- **Price up** means a subscription's amount went up and has charged twice at the new price.
- Only what became clear in your latest 6 months of data is listed. Venmo, Zelle and other
  payment apps count only when the same amount repeats 3 times on a rhythm.
- **See charges** lists them in place. **Got it** hides the item until its price goes up;
  anything you leave comes back at your next import.

![Recurring charges to review](docs/screenshots/recurring-charges/1-after-import.png)

## Bank sync

Wallet can bring in transactions from US banks by itself, through [Plaid](https://plaid.com). It's
optional, and for Wallets in US dollars. There is no Wallet server in between, so you use your own
Plaid account and keys ("bring your own keys"): this computer talks to Plaid directly. Plaid sees
the transactions it fetches for you. You can sync some accounts and import statements for the rest.

### Setting it up

1. **Create a Plaid account** at [dashboard.plaid.com/signup](https://dashboard.plaid.com/signup)
   and confirm your email.
2. **Apply for the free Trial plan** with [Plaid's Trial form](https://dashboard.plaid.com/trial-plan).
   Describe it as a personal finance app for yourself. Plaid checks your identity, which can take a
   few days. The plan is for new Plaid accounts in the US and Canada, and covers 10 bank connections.
3. **Copy your keys** from [Developers → Keys](https://dashboard.plaid.com/developers/keys): the
   **client_id** and the **Production** secret, not the Sandbox one.
4. In Wallet, choose **Accounts → Connect a bank** and paste them. Wallet checks them with Plaid
   before saving.

![Setting up Plaid](docs/screenshots/bank-sync/1-plaid-keys.png)

### Connecting a bank

**Connect a bank** opens Plaid's page in your browser. Choose your bank, sign in and pick the accounts
to share; your bank password never reaches Wallet. Back in Wallet, match each one to an account:

- An account you already have starts **the day after its latest transaction**.
- An empty or new account gets all the history Plaid has, up to 24 months.
- **Not synced** leaves an account out.

![Matching a bank's accounts](docs/screenshots/bank-sync/2-match-accounts.png)

One connection covers every account under the same bank login. To add a card later, use **Accounts**
beside the bank under **Connected banks**, which doesn't use another connection. Disconnecting a bank
doesn't give its connection back.

### Syncing

Wallet syncs when it opens, every 4 hours while it's open, and when you choose **Sync now**. Plaid
itself checks most banks one to four times a day. Only posted transactions come in, never pending
ones. They get their type and category the same way imported rows do, and keep the category you set
even when the bank corrects an amount.

Nothing is counted twice:

- While an account is synced, statements can't be imported into it.
- A transaction with the same amount as one you already have, within 2 days, isn't brought in. Unless
  it's certainly the same one, it's listed under **Accounts to check** as a possible duplicate, where
  you can choose **Import anyway**.

When a bank stops sharing, **Accounts to check** says so. **Sign in again** repairs the connection
without using another one; most US banks ask for this about once a year. Until then you can import
statements for its accounts, and rows Plaid already brought in start left out as possible duplicates.

![Connected banks, one needing a new sign-in](docs/screenshots/bank-sync/3-accounts.png)

### Where your keys are kept

Your Plaid keys and the access each bank gave are saved in `wallet.db`, encrypted. What unlocks them
(`bank-key`, in this computer's app folder) is itself encrypted by the operating system: the login
Keychain on a Mac, your Windows sign-in, or a keyring on Linux. So a copy of your data can't be used
to reach your banks. After moving Wallet to another computer, enter your keys and connect your banks
again there; your transactions move with the data folder.

**Connected banks → Disconnect** ends Plaid's access to a bank. Its transactions stay unless you
choose to delete the ones Plaid brought in.

## Your data

Your data is in a folder of its own, outside the app:

| System  | Data folder                             |
| ------- | --------------------------------------- |
| macOS   | `~/Library/Application Support/Wallet`  |
| Windows | `%APPDATA%\Wallet`                      |
| Linux   | `~/.config/Wallet`                      |

It holds `wallet.db` (the database), `uploads/` (your statement files), `payload-secret` (the
key that signs your login), `backups/` (a copy of the database saved each time a new version of
Wallet first starts, and before an update changes the database; the newest 5 are kept) and
`logs/`. Updating, reinstalling or uninstalling Wallet never touches it.

- **File → Open Data Folder** shows it.
- **File → Show Backups** opens `backups/`. To go back to a backup, quit Wallet and copy it over
  `wallet.db`.
- **File → Choose Data Folder…** moves Wallet to another folder, such as one in iCloud Drive, and
  offers to copy your data there.
- To back up, or to move to another computer, quit Wallet and copy the data folder.

Wallet's server runs inside the app and listens only on `127.0.0.1`, so nothing else on your
network can reach it. Quitting Wallet stops it.

### Signing in with Touch ID

You sign in with your email and password. On a Mac with Touch ID, the sign-in page offers
**Use Touch ID to sign in next time**. Once that
sign-in works, Wallet saves it encrypted with a key macOS keeps in your login Keychain ("Wallet
Safe Storage"), in this Mac's app folder (`touch-id-login`, never in a chosen data folder). Next
time, the sign-in page asks for your fingerprint and signs you in. If you change your password,
the saved sign-in stops working; Wallet forgets it and offers to save the new one. **File →
Forget Touch ID Sign-in** removes it.

## Updates

When Wallet starts, and every 6 hours while it's open, it asks GitHub for the latest release. If
there's a newer version it shows **Wallet x.y.z is available**. **Later** waits until the next
launch to ask again about that version, **Skip This Version** stops the prompt for it altogether,
and **Wallet → Check for Updates…** (**Help → Check for Updates…** on Windows) checks at any time.

The version you're running, and the commit it was built from, is at the bottom of the account
menu (your initial, top right) and in **Wallet → About Wallet** (**Help → About Wallet** on
Windows).

### Beta updates

Every change merged into `main` is published as a beta, a GitHub pre-release such as
`v1.3.3-beta.42`. Betas are off unless you turn on **Wallet → Receive Beta Updates** (**Help →
Receive Beta Updates** on Windows); then Wallet offers each new beta the same way as a release,
and moves on to the release itself once it's out. Turning it off keeps the beta you have until the
next release. The download links above, and everyone else's updates, only ever see releases.

### Installing

On Windows, **Install** downloads the new installer and checks its SHA-256 against the release's
`SHA256SUMS.txt`. When you choose **Restart Now** (or the next time you quit, if you choose
**Later**), Wallet quits, the installer runs silently over the old version, and Wallet opens
again. Your data stays where it is, and SmartScreen doesn't ask again, because it only checks
files a browser downloaded. A line is added to `%APPDATA%\Wallet\logs\update.log` for each
install. If the download fails, Wallet offers to open it in your browser instead.

On a Mac, **Install** updates Wallet in place:

1. Wallet downloads the release's disk image itself and checks its SHA-256 against the
   `SHA256SUMS.txt` published with the release.
2. It copies the new Wallet.app out of the image and checks its signature and version.
3. When you choose **Restart Now** (or the next time you quit, if you choose **Later**), Wallet
   quits, the new version replaces it, and it opens again. If the copy fails, the old version is
   put back. A log is kept in `~/Library/Application Support/Wallet/logs/update.log`.

You don't need to allow the new version in Privacy & Security: macOS only asks about apps that a
browser (or another app that marks its downloads) downloaded, and Wallet doesn't mark its own. You
still allow Wallet once, the first time you install it from a browser download. After an update,
macOS may ask once whether Wallet can use "Wallet Safe Storage" in your Keychain (for Touch ID
sign-in); choose **Always Allow**.

If Wallet can't update itself (for example it isn't in a folder you can write to, or it's running
straight from Downloads), it says why and offers to download the image in your browser instead;
open it and drag Wallet into Applications. Your data is outside the app, so it stays as it is
either way.

## Phone access (experimental)

Wallet can also be opened on a phone on your home Wi-Fi while it runs on your computer, with the
data staying on the computer. It's hidden unless you start Wallet with
`WALLET_PHONE_ACCESS_FEATURE=on`, because the connection is plain HTTP. See
[docs/phone-access.md](docs/phone-access.md).

## Building from source

You need Node 24 and pnpm 10. [mise](https://mise.jdx.dev) installs the versions pinned in
`.mise.toml` (`mise install`), or install them any way you like.

```bash
pnpm install
pnpm desktop           # build and run the app without packaging it
pnpm desktop:build     # package it into dist-desktop/ (a disk image on macOS, an installer on Windows)
pnpm desktop:install   # macOS: copy the packaged Wallet.app into /Applications
```

Set `WALLET_DATA_DIR` to use another data folder for one run, so you don't touch your real data
while testing. Linux builds must be made on Linux and are untested.

Wallet is an [Electron](https://www.electronjs.org) app (`desktop/`) around a
[Next.js](https://nextjs.org) server (`src/`) with a SQLite database.

### Releases

The **Desktop release** workflow builds the Mac disk image and the Windows installer on GitHub's
runners. Push a tag (`git tag v1.2.3 && git push origin v1.2.3`) to publish both, with
`SHA256SUMS.txt`, on the Releases page. You can also run it by hand from the Actions tab and
download the files from the run (that needs a GitHub login, and they expire after 7 days).

Each push to `main` also publishes a beta pre-release, numbered after the next patch version
(`v1.3.3-beta.<run number>`); the newest 5 are kept. Once you're happy with a beta, tag the commit
named in its notes with the plain version (`git tag v1.3.3 <commit> && git push origin v1.3.3`).
That builds the same code again with the clean version number, in about 5 minutes.

GitHub sometimes has no Mac machine free and gives up on the build after about 15 minutes. The
**Retry desktop release** workflow then runs the unfinished part again, up to 5 times.

Only an app built by the workflow (from a tag or `main`) knows its version; other builds report
1.0.0 and always see the latest release as newer. If you build from a fork, change `RELEASES_REPO` in
`desktop/main.cjs` to point at your own releases, or set `WALLET_UPDATE_URL=off` to stop
checking.

### Changing the data model

The tables are described for [Drizzle](https://orm.drizzle.team) in `src/db/schema.ts`, and
created or changed by the migrations listed in `src/db/migrate.ts`. When the server starts it
runs any migration that hasn't run yet, each in a transaction (a failed one changes nothing), and
records it in the `wallet_migrations` table. Before changing a database that already has data, it
saves a copy in `backups/` next to the database.

To change a table:

1. Edit `src/db/schema.ts`.
2. Add a migration in `src/db/migrations/` that makes the same change in SQL, and add it to the
   list in `src/db/migrate.ts`. Don't edit a migration that has already run on someone's data.
3. Run `pnpm test`. The database tests build a new database from the migrations and check that
   every column in `schema.ts` exists in it.

### Tests

```bash
pnpm typecheck   # TypeScript
pnpm test        # unit, database (on throwaway SQLite files) and desktop app tests
pnpm build && pnpm test:e2e   # the built app in a real browser, on a fresh database
```

The tests never touch your data: each run makes its own temporary database and folders. Bank
exports used by the tests are small made-up files in `tests/fixtures/statements/`, one per
supported format. Bank sync is tested against a stand-in for Plaid (`tests/helpers/fake-plaid.ts`);
to try Plaid's own sandbox, set `WALLET_PLAID_URL=https://sandbox.plaid.com` and use your Sandbox
secret. Outside the desktop app, such as with `pnpm dev`, also set `WALLET_SECRETS_KEY` to 64 hex digits. GitHub Actions runs all of the above on every pull request (`.github/workflows/tests.yml`).
For the browser tests, run `pnpm exec playwright install chromium` once.
