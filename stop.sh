#!/usr/bin/env bash
# Stops Wallet on macOS: shuts the app down cleanly and removes the /etc/hosts line that
# start.sh added. Your data (data/ and uploads/) is untouched; ./start.sh brings it back.
set -euo pipefail

cd "$(dirname "$0")"

case "${1:-}" in
  "") ;;
  -h|--help) sed -n '2,3p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Unknown option: $1 (usage: ./stop.sh)" >&2; exit 1 ;;
esac

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
fail() { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

[[ "$(uname -s)" == Darwin ]] || fail "This script is for macOS."

# Don't pull the rug out from under a start that's still running in another terminal.
other="$(cat .start.lock/pid 2>/dev/null || true)"
if [[ -n "$other" ]] && kill -0 "$other" 2>/dev/null; then
  fail "start.sh is running in another terminal (process $other). Let it finish or cancel it first."
fi

TMP=""
trap '[[ -n "$TMP" ]] && rm -f "$TMP"' EXIT

# ---------- 1. Stop the app ----------

step "Stopping Wallet"
if ! have docker-compose; then
  info "docker-compose isn't installed, so there's nothing to stop."
elif ! docker info >/dev/null 2>&1; then
  info "The Docker engine isn't running, so the app isn't either."
else
  # Sends the app a stop signal and gives it up to 20 seconds to finish before forcing it.
  docker-compose down --timeout 20
  info "Stopped. Your data in data/ and uploads/ is untouched."
fi

# ---------- 2. Remove the local name ----------

step "Removing Wallet's /etc/hosts entry"
# start.sh marks every line it adds with "# Wallet app"; remove only those.
if grep -q '# Wallet app$' /etc/hosts; then
  grep '# Wallet app$' /etc/hosts | sed 's/^/    removing: /'
  TMP="$(mktemp)"
  grep -v '# Wallet app$' /etc/hosts > "$TMP" || true
  [[ -s "$TMP" ]] || fail "Refusing to write an empty /etc/hosts."
  info "(asks for your Mac password)"
  # cp rewrites the existing file, keeping its owner and permissions.
  sudo cp "$TMP" /etc/hosts
  sudo dscacheutil -flushcache 2>/dev/null || true
  sudo killall -HUP mDNSResponder 2>/dev/null || true
else
  info "No Wallet entry in /etc/hosts."
fi

printf '\n\033[32mWallet is stopped.\033[0m Run ./start.sh to start it again.\n'
info "Colima is still running for other containers; stop it with 'colima stop' if you like."
