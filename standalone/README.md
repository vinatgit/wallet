# Wallet — standalone local edition

This edition stores the SQL database and uploaded statements inside this directory.

## Build

From the `standalone` directory:

```bash
docker build -t wallet-local .
```

## Run

Create the portable data directories:

```bash
mkdir -p data uploads
```

On Linux, the container runs as user ID `1000`. If your user has a different ID,
grant that user write access to `data/` and `uploads/` before starting the container.

Run Wallet, replacing the example secret:

```bash
docker run --name wallet \
  -p 3000:3000 \
  -e PAYLOAD_SECRET="replace-with-a-long-random-secret" \
  -e DATABASE_URI="file:./data/wallet.db" \
  -e NEXT_PUBLIC_SERVER_URL="http://localhost:3000" \
  -v "$PWD/data:/app/data" \
  -v "$PWD/uploads:/app/uploads" \
  wallet-local
```

Open:

- Wallet: http://localhost:3000
- Admin: http://localhost:3000/admin

On the first visit to `/admin`, create the local administrator account.
On first startup, Wallet copies a clean initialized SQLite schema into `data/wallet.db`.

## Moving to another laptop

1. Stop the container: `docker stop wallet`.
2. Copy the complete `standalone` directory, including `data` and `uploads`.
3. Rebuild the image on the new laptop.
4. Run the same `docker run` command.

Keep the same `PAYLOAD_SECRET`; changing it invalidates existing sessions. Do not copy `node_modules` or `.next`.

## Backup

Stop the container before copying `data/wallet.db`. Back up both `data/` and `uploads/`.
