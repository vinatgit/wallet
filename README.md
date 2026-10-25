# Wallet

Private personal finance, expenditure and net worth tracker. Runs locally in Docker;
the database and uploaded statements live in this project folder.

- `data/wallet.db`: the SQLite database
- `uploads/`: uploaded statement files

Both are gitignored so your financial data is never committed.

## First-time setup

Requires Docker Desktop.

1. Create your `.env` and set a secret:

   ```bash
   cp .env.example .env
   echo "PAYLOAD_SECRET=$(openssl rand -hex 32)" >> .env
   ```

   Keep this secret the same from now on; changing it signs you out of the admin panel.

2. Generate the initial database migration (one time only). This writes files into
   `src/migrations/`; commit them to git.

   ```bash
   docker compose run --rm --build tools pnpm payload migrate:create initial
   ```

3. Build and start the app:

   ```bash
   docker compose up -d --build
   ```

4. Open http://localhost:3000. Go to http://localhost:3000/admin and create your
   administrator account; after the first account exists, sign-up is closed.

## Everyday use

```bash
docker compose up -d     # start (it also restarts automatically with Docker Desktop)
docker compose down      # stop
docker compose logs -f   # view logs
```

The app is bound to `127.0.0.1`, so it is reachable only from this computer.
To use a different port, set `WALLET_PORT` in `.env`.

## Changing the data model

After editing anything in `src/collections/`:

```bash
docker compose run --rm --build tools pnpm payload migrate:create <short-description>
docker compose run --rm tools pnpm payload generate:types
docker compose up -d --build
```

Pending migrations run automatically when the app starts.

## Backup and moving to another computer

Stop the app first (`docker compose down`), then copy `data/` and `uploads/`
(and your `.env`). On the new computer, clone the repo, put those back, and run
`docker compose up -d --build`.
