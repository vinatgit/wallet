# Wallet

Private personal finance, expenditure and net worth tracker. Runs locally in Docker;
the database and uploaded statements live in this project folder.

- `data/wallet.db`: the SQLite database
- `uploads/`: uploaded statement files

Both are gitignored so your financial data is never committed.

## Quick start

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

## Requirements

A Docker engine, the `docker` CLI and `docker-compose`. On macOS with Homebrew:

```bash
brew install docker docker-compose colima
colima start --cpu 4 --memory 6     # the Next.js build needs a few GB of memory
brew services start colima          # optional: start Colima automatically at login
```

Docker Desktop or OrbStack work too; they bundle all three.

## First-time setup

1. Create your `.env` and set a secret:

   ```bash
   cp .env.example .env
   echo "PAYLOAD_SECRET=$(openssl rand -hex 32)" >> .env
   ```

   Keep this secret the same from now on; changing it signs you out.

2. Build and start the app. The database is created on first start, and the
   migrations in `src/migrations/` set up its tables.

   ```bash
   docker-compose up -d --build
   ```

3. Point the app's name at your computer (one time):

   ```bash
   echo "127.0.0.1 wallet.localhost  # Wallet app" | sudo tee -a /etc/hosts
   ```

4. Open http://wallet.localhost/admin and create your administrator account, including
   your name (the dashboard greets you by it, and imports use it to recognise transfers
   between your own accounts). After the first account exists, sign-up is closed. The
   dashboard at http://wallet.localhost uses the same login.

## Everyday use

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

To open Wallet on your phone over Tailscale (HTTPS, private to your own devices, data
stays on the Mac), see [docs/phone-access.md](docs/phone-access.md).

## Using the app

The dashboard has four tabs.

### Overview and Transactions

Spending for a year or month: totals, the biggest change against the previous period, the
most frequent merchant, monthly and yearly charts, and a breakdown by category. Click a
category in the breakdown to see its transactions.

On **Transactions**, filter by category and account, search, and set each transaction's
category. When you categorize one, Wallet offers to apply the same category to similar
transactions. It also remembers your choices and suggests them for future imports.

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
  Use **+ Add tax return**, or click a value to edit that year.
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
plus any rows that will be skipped and why (pending, incomplete, balance lines). Imports
never create categories. The original file is kept in `uploads/`, and rows already imported
for the same account are skipped, so overlapping statements are safe to import.

## Changing the data model

After editing anything in `src/collections/`:

```bash
docker-compose run --rm --build tools pnpm payload migrate:create <short-description>
docker-compose run --rm tools pnpm payload generate:types
docker-compose up -d --build
```

Pending migrations run automatically when the app starts.

**Check a generated migration before starting the app.** On SQLite, Payload sometimes drops
tables in an order that breaks foreign keys ("FOREIGN KEY constraint failed", or "table …
already exists" on the next start, because a half-run migration isn't rolled back). Make
`` await db.run(sql`PRAGMA foreign_keys=OFF;`) `` the first statement of `up()`, and check that
any `INSERT … SELECT` copying a table doesn't select a column the old table lacks. Back up
`data/wallet.db` first.

## Disk space

Images and build cache live inside the Docker engine's VM, not in this folder. Rebuilds
leave old layers behind; clear them occasionally with:

```bash
docker image prune
```

This never touches `data/` or `uploads/`.

## Backup and moving to another computer

Stop the app first (`docker-compose down`), then copy `data/` and `uploads/`
(and your `.env`). A copy of `data/wallet.db` is the whole database. On the new computer, clone the repo, put those back, and run
`docker-compose up -d --build`.
