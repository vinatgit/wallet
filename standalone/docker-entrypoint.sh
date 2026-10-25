#!/bin/sh
set -eu

mkdir -p /app/data /app/uploads

if [ ! -f /app/data/wallet.db ]; then
  cp /app/template-data/wallet.db /app/data/wallet.db
fi

exec node server.js
