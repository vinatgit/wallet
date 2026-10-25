# Wallet

Private personal finance, expenditure and net worth tracker. Runs locally in Docker;
the database and uploaded statements live in this project folder.

- `data/wallet.db`: the SQLite database
- `uploads/`: uploaded statement files

Both are gitignored so your financial data is never committed.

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

2. Generate the initial database migration (one time only). This writes files into
   `src/migrations/`; commit them to git.

   ```bash
   docker-compose run --rm --build tools pnpm payload migrate:create initial
   ```

3. Build and start the app:

   ```bash
   docker-compose up -d --build
   ```

4. Open http://localhost:3000/admin and create your administrator account; after the
   first account exists, sign-up is closed. The dashboard at http://localhost:3000
   uses the same login.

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

You usually don't need to start it by hand: the container restarts automatically
whenever the Docker engine starts (unless you stopped it with `docker-compose down`).

The app is bound to `127.0.0.1`, so it is reachable only from this computer.
To use a different port, set `WALLET_PORT` in `.env`.

## Importing statements

Use **Add data → Bank statement** in the dashboard. Supported CSV exports: Chase checking,
Chase credit card, American Express, and any file with Date, Description and Amount
columns. The original file is kept in `uploads/`, and rows already imported for the same
account are skipped, so overlapping statements are safe to import.

## Changing the data model

After editing anything in `src/collections/`:

```bash
docker-compose run --rm --build tools pnpm payload migrate:create <short-description>
docker-compose run --rm tools pnpm payload generate:types
docker-compose up -d --build
```

Pending migrations run automatically when the app starts.

## Disk space

Images and build cache live inside the Docker engine's VM, not in this folder. Rebuilds
leave old layers behind; clear them occasionally with:

```bash
docker image prune
```

This never touches `data/` or `uploads/`.

## Backup and moving to another computer

Stop the app first (`docker-compose down`), then copy `data/` and `uploads/`
(and your `.env`). On the new computer, clone the repo, put those back, and run
`docker-compose up -d --build`.
