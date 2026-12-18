#!/bin/sh
set -eu

mkdir -p /app/data /app/uploads

# PAYLOAD_SECRET is the same secret under its old name (before Wallet stopped using Payload).
if [ -z "${WALLET_SECRET:-}" ] && [ -z "${PAYLOAD_SECRET:-}" ]; then
  echo "WALLET_SECRET is not set. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

# The database is created or brought up to date when the server starts (src/instrumentation.ts),
# after saving a copy in data/backups/ if it already has data.
exec node server.js
