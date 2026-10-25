#!/bin/sh
set -eu

mkdir -p /app/data /app/uploads

if [ -z "${PAYLOAD_SECRET:-}" ]; then
  echo "PAYLOAD_SECRET is not set. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

# Pending database migrations run automatically when the app starts (prodMigrations).
exec node server.js
