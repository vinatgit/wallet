# Wallet

Private personal finance, expenditure and net worth tracker. It runs on your own computer,
either as a desktop app (Wallet.app) or in Docker. Your financial data never goes into the repo.

## Desktop app

Wallet.app runs the app's server inside itself, reachable only from your computer
(`127.0.0.1`), and shows it in its own window. Quitting Wallet stops the server. There's no Docker,
no `/etc/hosts` entry and no password prompt.

### Build and install

You need Node 24 and pnpm 10, only to build the app. [mise](https://mise.jdx.dev) installs the
versions pinned in `.mise.toml` (`mise install`), or install them any way you like.

```bash
pnpm install
pnpm desktop:build     # builds the app and, on macOS, a disk image into dist-desktop/
```

Then install it either way:

- Open `dist-desktop/Wallet-<arch>.dmg` and drag Wallet into Applications, or
- run `pnpm desktop:install`, which copies Wallet.app into /Applications for you.

Open Wallet from Applications, Launchpad or Spotlight, and keep it in the Dock. On first launch it
creates an empty database and asks you to create your account. After pulling new code, run
`pnpm desktop:build` and `pnpm desktop:install` again (quit Wallet first); your data is untouched.

`pnpm desktop` builds and runs the app without packaging it, which is handy while changing code.

The app is signed ad hoc, not with an Apple Developer ID. A disk image you build opens normally on
your own Mac. If you give the image to someone else, macOS blocks the app the first time they
open it; they can allow it under System Settings → Privacy & Security → Open Anyway, or build
their own from the repo. A Windows installer is built the same way (`pnpm desktop:build` on a
Windows PC), but the easy way is the prebuilt one below. Linux builds must be made on Linux and
are untested.

### Prebuilt downloads (Mac and Windows)

The **Desktop release** workflow builds the macOS disk image on GitHub's Mac runners and the
Windows installer on its Windows runners, so you don't need Node or pnpm at all. Push a tag
(`git tag v1.0.0 && git push origin v1.0.0`) to publish both on the repo's Releases page, or run
the workflow by hand from the Actions tab and download them from the run (run downloads need a
GitHub login and expire after 7 days).

The latest release's files always have the same links, which you can share (release downloads
need no GitHub account when the repo is public):

- Mac (Apple silicon): `https://github.com/vinatgit/wallet/releases/latest/download/Wallet-arm64.dmg`
- Windows (64-bit Intel/AMD): `https://github.com/vinatgit/wallet/releases/latest/download/Wallet-Setup-x64.exe`

Each run's summary shows the commit it built and each file's SHA-256; check a download matches
with `shasum -a 256 Wallet-*.dmg` on a Mac, or `Get-FileHash Wallet-Setup-x64.exe` in PowerShell.

Because the app isn't signed with an Apple Developer ID, macOS blocks it the first time you open
a downloaded copy: choose System Settings → Privacy & Security → **Open Anyway**. You only do this
once per install.

On Windows, open `Wallet-Setup-x64.exe`. It isn't signed with a code-signing certificate, so
SmartScreen says "Windows protected your PC" the first time: choose **More info → Run anyway**.
It installs for your user only (no admin rights) with Start menu and desktop shortcuts, and
Wallet opens. You sign in with your password; Touch ID is Mac-only. Uninstalling (Settings →
Apps) keeps your data in `%APPDATA%\Wallet`. If you turn on phone access, Windows Firewall asks
once whether Wallet may accept connections; allow it on private networks.

### Updates

When Wallet starts, and every 6 hours while it's open, it asks GitHub for the latest release. If
there's a newer version it shows **Wallet x.y.z is available**. **Later** waits until the next
launch to ask again about that version, **Skip This Version** stops the prompt for it altogether,
and **Wallet → Check for Updates…** (**Help → Check for Updates…** on Windows) checks at any time.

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

Only the app built from a release tag knows its version, so builds from a manual workflow run or
`pnpm desktop:build` report 1.0.0 and will always see the latest release as newer. If you build
from a fork, change `RELEASES_REPO` in `desktop/main.cjs` to point at your own releases, or set
`WALLET_UPDATE_URL=off` to stop checking.

### Where your data lives

Your data is in a folder of its own, outside the app and the repo:

| System  | Data folder                             |
| ------- | --------------------------------------- |
| macOS   | `~/Library/Application Support/Wallet`  |
| Windows | `%APPDATA%\Wallet`                      |
| Linux   | `~/.config/Wallet`                      |

It holds `wallet.db` (the database), `uploads/` (your statement files), `payload-secret` (signs
your login; the name is from when Wallet used Payload), `backups/` (a copy of the database saved
before each update that changes it) and `logs/server.log`. Rebuilding or deleting the app never touches it. Chromium's own
files (cache, cookies) are kept apart in the `Browser` subfolder.

- **File → Open Data Folder** shows it, for backups.
- **File → Choose Data Folder…** moves Wallet to another folder, such as one in iCloud Drive, and
  offers to copy your data there.
- Set `WALLET_DATA_DIR` to use another folder for one run, e.g. for testing.

To back up, quit Wallet and copy the data folder.

### Signing in with Touch ID

On a Mac with Touch ID, the sign-in page offers **Use Touch ID to sign in next time**. Once that
sign-in works, Wallet saves it encrypted with a key macOS keeps in your login Keychain ("Wallet
Safe Storage"), in this Mac's app folder (`touch-id-login`, never in a chosen data folder). Next
time, the sign-in page asks for your fingerprint and signs you in. If you change your password,
the saved sign-in stops working; Wallet forgets it and offers to save the new one. **File →
Forget Touch ID Sign-in** removes it.

On a phone, the sign-in page is an ordinary login form, so Safari offers to save the password to
iCloud Keychain and fills it in with Face ID or Touch ID next time.

### Moving from the Docker setup

Stop Docker's copy (`./stop.sh`), then copy your data into the desktop app's folder before its
first launch:

```bash
DATA="$HOME/Library/Application Support/Wallet"
mkdir -p "$DATA"
cp data/wallet.db "$DATA/"
cp -R uploads "$DATA/uploads"
# Optional: keep your current login secret so you stay signed in.
grep -E '^(WALLET|PAYLOAD)_SECRET=' .env | tail -n 1 | cut -d= -f2- > "$DATA/payload-secret"
```

## Docker

The Docker setup keeps the database and uploaded statements in this project folder:

- `data/wallet.db`: the SQLite database
- `uploads/`: uploaded statement files

Both are gitignored so your financial data is never committed.

### Quick start

```bash
./start.sh
```

On macOS, it installs whatever is missing (Homebrew, `docker`, `docker-compose` and
Colima), starts Colima, creates `.env` with a generated secret, adds `wallet.localhost` to
`/etc/hosts` (asks for your Mac password), then builds and starts the app and opens
http://wallet.localhost in your browser. If port 80 isn't available it uses
http://wallet.localhost:3000 instead and remembers that in `.env`. It's safe to re-run any time,
for example after pulling new code: it never overwrites your secret or your data.

To stop it:

```bash
./stop.sh
```

This shuts the app down cleanly (`docker-compose down`) and removes the `/etc/hosts` line that
`start.sh` added. Your data is untouched, and Colima keeps running. Because the line is
added and removed each time, both scripts ask for your Mac password.

The sections below describe the same steps by hand.

### Requirements

A Docker engine, the `docker` CLI and `docker-compose`. On macOS with Homebrew:

```bash
brew install docker docker-compose colima
colima start --cpu 4 --memory 6     # the Next.js build needs a few GB of memory
brew services start colima          # optional: start Colima automatically at login
```

Docker Desktop or OrbStack work too; they bundle all three.

### First-time setup

1. Create your `.env` and set a secret:

   ```bash
   cp .env.example .env
   echo "WALLET_SECRET=$(openssl rand -hex 32)" >> .env
   ```

   Keep this secret the same from now on; changing it signs you out.

2. Build and start the app. The database is created on first start (see
   [Changing the data model](#changing-the-data-model)).

   ```bash
   docker-compose up -d --build
   ```

3. Point the app's name at your computer (one time):

   ```bash
   echo "127.0.0.1 wallet.localhost  # Wallet app" | sudo tee -a /etc/hosts
   ```

4. Open http://wallet.localhost and create your account, including your name (imports use it
   to recognise transfers between your own accounts). After the account exists, sign-up is
   closed. Change your name, email or password later from the menu next to your name.

### Everyday use

```bash
docker-compose up -d --build   # start, rebuilding the image if the code changed
docker-compose down            # stop
docker-compose logs -f wallet  # follow the logs (Ctrl+C stops following, not the app)
docker-compose ps              # check whether it's running
```

`--build` is cheap when nothing has changed: Docker reuses its cached layers and only
rebuilds what's affected. Without it, `up` keeps running the old image even after you
edit or pull new code.

`up -d --build` replaces the running container when the image changed, so there's no need
to run `down` first. Your data stays put either way: it lives in `data/` and `uploads/`.

You usually don't need to start it by hand: the container restarts automatically
whenever the Docker engine starts (unless you stopped it with `docker-compose down`).
With Colima, the engine itself needs `colima start` after a reboot unless you ran
`brew services start colima`.

The app is bound to `127.0.0.1`, so it is reachable only from this computer. It's served at
http://wallet.localhost (and http://localhost also works). To change the name or port, set
`WALLET_HOST`, `WALLET_PORT` and `WALLET_URL` in `.env` (see `.env.example`), or just set
`WALLET_HOST` and run `./start.sh`, which fills in the rest and updates `/etc/hosts`.

## Phone access

To open Wallet on your phone while it runs on your Mac (same Wi-Fi, data stays on the Mac),
see [docs/phone-access.md](docs/phone-access.md). In the desktop app it's hidden unless you start
it with `WALLET_PHONE_ACCESS_FEATURE=on`.

## Using the app

The dashboard has four tabs.

### Overview and Transactions

Spending for a year or month: totals, the biggest change against the previous period, the
most frequent merchant, monthly and yearly charts, and a breakdown by category. Click a
category in the breakdown to see its transactions.

On **Transactions**, filter by category and account, search, and set each transaction's
category. When you categorize one, Wallet offers to apply the same category to similar
transactions.

Imports learn from the categories you choose yourself, and fill one in only when your choices
are clear: a merchant and exact amount you've categorized the same way at least twice (a
regular $79.99 charge), or a merchant where at least three in four of your choices agree.
Mixed choices leave the row uncategorized. Venmo, Zelle, PayPal, Cash App and UPI payments
only ever match on the exact amount, and above an amount you set under **Category rules** in
the account menu ($100 to start with) they are always left for you.

**Category rules** also lists every rule, highest priority first: the ones you set, then
learned, mixed and off. You can pin a category for a merchant or a merchant and exact amount
(a pinned Zelle rent applies above the limit too), turn a rule off so it never fills anything
in, or add your own. Learning never changes a rule you set. When you pin one, Wallet offers to
update the existing transactions it covers, showing them first.

**Transfer** and **Income** aren't spending: card payments, moves between your own
accounts, investing and tax payments are recognised as transfers on import and left out of
totals. Refunds and cash back reduce spending.

### Accounts

Bank accounts and credit cards, in separate sections, created as you import statements.
Each account has **View transactions** and **Close account**. Closed accounts move to a
**Closed accounts** section and drop out of filters and import choices; their transactions
still count.

**Recent imports** lists each statement file; an import can be moved to another account or
undone.

### Net worth

- **Balances**: every bank account, investment account, asset and liability with its value
  at the end of each year (Dec 31) and today. Click a value to edit it, or use
  **+ Add balance**, which can also create a new account. A year left blank carries the
  previous value forward. **+ Earlier year** adds years before your first import. Credit
  cards are left out, since they're paid off in full; add one as a liability if you carry
  a balance. Closed items move to a collapsed **Closed** group, and their past values still
  count.
- **Tax returns**: one column per tax year with W-2 wages, interest income, capital gains,
  any other income lines you add, tax paid, the effective tax rate and after-tax income.
  Use **+ Add tax return**, or click a value to edit that year. In a rupee (INR) Wallet the
  section follows India instead: financial years (FY 2025–26, April to March), gross salary
  from Form 16, and tax paid as TDS, advance and self-assessment tax from Form 26AS / AIS.
- Charts of assets, liabilities and net worth, and of income and tax by year. Hover a year
  for its figures.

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

Before anything is saved, a preview shows every row with its type and suggested category,
which you can change there,
plus any rows that will be skipped and why (pending, incomplete, balance lines). Imports
never create categories. The original file is kept in `uploads/`, and rows already imported
for the same account are skipped, so overlapping statements are safe to import.

## Changing the data model

The tables are described for [Drizzle](https://orm.drizzle.team) in `src/db/schema.ts`, and
created or changed by the migrations listed in `src/db/migrate.ts`. When the server starts it runs
any migration that hasn't run yet, each in a transaction (a failed one changes nothing), and
records it in the `wallet_migrations` table. Before changing a database that already has data, it
saves a copy in `backups/` next to the database.

To change a table:

1. Edit `src/db/schema.ts`.
2. Add a migration in `src/db/migrations/` that makes the same change in SQL, and add it to the
   list in `src/db/migrate.ts`. Don't edit a migration that has already run on someone's data.
3. Run `pnpm test`. The database tests build a new database from the migrations and check that
   every column in `schema.ts` exists in it, and that a database from the Payload versions of
   Wallet upgrades to the same shape.

The first migration, `0001_baseline`, creates every table on a new database. On a database from
the versions of Wallet that used Payload (1.0.x), it keeps your data as it is and drops Payload's
own tables (its history of every save, sessions, preferences and migration log). A database from
before Wallet 1.0.1's last Payload migration is refused: open it with 1.0.1 first.

## Tests

```bash
pnpm typecheck   # TypeScript
pnpm test        # unit, database (on throwaway SQLite files) and desktop app tests
pnpm build && pnpm test:e2e   # the built app in a real browser, on a fresh database
```

The tests never touch your data: each run makes its own temporary database and folders. Bank
exports used by the tests are small made-up files in `tests/fixtures/statements/`, one per
supported format. GitHub Actions runs all of the above on every pull request (`.github/workflows/tests.yml`).
For the browser tests, run `pnpm exec playwright install chromium` once.

## Disk space

Images and build cache live inside the Docker engine's VM, not in this folder. Rebuilds
leave old layers behind; clear them occasionally with:

```bash
docker image prune
```

This never touches `data/` or `uploads/`.

## Backup and moving to another computer

For the desktop app, copy its data folder (see above). For Docker, stop the app first
(`docker-compose down`), then copy `data/` and `uploads/`
(and your `.env`). A copy of `data/wallet.db` is the whole database. On the new computer, clone the repo, put those back, and run
`docker-compose up -d --build`.
