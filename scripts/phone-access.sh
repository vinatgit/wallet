#!/bin/sh
# Turns phone access to Wallet over Tailscale on or off.
#
#   ./scripts/phone-access.sh on       share Wallet at https://<this-mac>.<tailnet>.ts.net
#   ./scripts/phone-access.sh off      stop sharing it
#   ./scripts/phone-access.sh status   show what Tailscale is serving
#
# Only devices signed in to your own tailnet can open the address; nothing is public.
# Wallet keeps listening on 127.0.0.1 only: Tailscale receives the HTTPS connection and passes it
# on to the local port. Set WALLET_LOCAL_PORT to point it at a different port (the desktop app
# uses 47321; the Docker setup uses the port in .env, usually 80 or 3000).
set -eu

PORT="${WALLET_LOCAL_PORT:-47321}"

if command -v tailscale >/dev/null 2>&1; then
  TS=tailscale
elif [ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]; then
  TS=/Applications/Tailscale.app/Contents/MacOS/Tailscale
else
  echo "Tailscale isn't installed. Install it from https://tailscale.com/download, sign in, then run this again." >&2
  exit 1
fi

address() {
  "$TS" status --json --peers=false 2>/dev/null \
    | sed -n 's/^[[:space:]]*"DNSName":[[:space:]]*"\([^"]*\)\.".*/\1/p' | head -n 1
}

case "${1:-}" in
  on)
    "$TS" serve --bg --https=443 "http://127.0.0.1:$PORT"
    NAME="$(address)"
    echo
    if [ -n "$NAME" ]; then
      echo "Wallet is shared with your tailnet at: https://$NAME"
    fi
    echo "Restart Wallet once so it accepts logins from that address."
    echo "On your phone: open the address in Safari, log in, then Share > Add to Home Screen."
    ;;
  off)
    "$TS" serve --https=443 off
    echo "Wallet is no longer shared with your tailnet."
    ;;
  status)
    "$TS" serve status
    ;;
  *)
    echo "Usage: $0 on|off|status" >&2
    exit 2
    ;;
esac
