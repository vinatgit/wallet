#!/usr/bin/env bash
# Sets up and starts Wallet at http://wallet.localhost on macOS (set WALLET_HOST in .env for another name).
# Safe to run any time: it only installs what's missing, never overwrites your secret
# or data, and rebuilds only what changed. Opens the app in your browser when it's ready.
set -euo pipefail

cd "$(dirname "$0")"

case "${1:-}" in
  "") ;;
  -h|--help) sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Unknown option: $1 (usage: ./start.sh)" >&2; exit 1 ;;
esac

STAGE=""
step() { STAGE="$*"; printf '\n\033[1m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
fail() { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
confirm() {
  local reply
  read -r -p "    $1 [Y/n] " reply || reply=n
  [[ -z "$reply" || "$reply" =~ ^[Yy] ]]
}

# Cancelled (Ctrl+C, the Terminal window closed, or `kill`): undo everything with ./stop.sh,
# which stops the app and removes the /etc/hosts line. `kill -9` can't be caught by any
# script; after one, run ./stop.sh yourself (the next ./start.sh clears the stale lock).
TMP_ENV=""
UP_LOG=""
LOCK_DIR=".start.lock"
HAVE_LOCK=0
cleanup() {
  [[ -n "$TMP_ENV" ]] && rm -f "$TMP_ENV"
  [[ -n "$UP_LOG" ]] && rm -f "$UP_LOG"
  ((HAVE_LOCK)) && rm -rf "$LOCK_DIR"
  HAVE_LOCK=0
  return 0
}
# Whether /etc/hosts points NAME at this Mac (dots in NAME matched literally).
hosts_has_name() {
  local name="${1//./\\.}"
  grep -Eq "^[[:space:]]*127\.0\.0\.1[[:space:]]+([^#]*[[:space:]])?${name}([[:space:]]|\$)" /etc/hosts
}
on_cancel() {
  # Ignore further interrupts so a second Ctrl+C can't cut the cleanup short.
  trap '' INT TERM HUP
  printf '\n\n\033[33mCancelled\033[0m during: %s. Stopping Wallet…\n' "${STAGE:-startup}" >&2
  # Release the lock first: stop.sh refuses to run while a start holds it.
  cleanup
  # Run through bash so it works even if stop.sh has lost its executable flag.
  bash ./stop.sh || info "Cleanup didn't finish. Run ./stop.sh to finish it."
  exit 130
}
trap on_cancel INT TERM HUP
trap cleanup EXIT

# One run at a time: a second terminal would race the first over .env, /etc/hosts and the
# container. mkdir is atomic, so only one run can create the lock; a lock left by a run that
# no longer exists (e.g. the Mac restarted mid-run) is taken over.
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  other="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
  if [[ -n "$other" ]] && kill -0 "$other" 2>/dev/null; then
    printf 'start.sh is already running in another terminal (process %s). Let it finish, then run this again if needed.\n' "$other" >&2
    exit 1
  fi
  rm -rf "$LOCK_DIR"
  mkdir "$LOCK_DIR" || { echo "Couldn't create $LOCK_DIR. Run this again." >&2; exit 1; }
fi
HAVE_LOCK=1
echo $$ > "$LOCK_DIR/pid"

[[ "$(uname -s)" == Darwin ]] || fail "This script is for macOS. See the README for the manual steps."

# ---------- 1. Docker tools and engine ----------

step "Checking Docker"
if ! have brew; then
  info "Homebrew is needed to install Docker tools (https://brew.sh)."
  confirm "Install Homebrew now?" || fail "Install Homebrew, then run this script again."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  # Put brew on PATH for the rest of this run (Apple silicon and Intel locations).
  for prefix in /opt/homebrew /usr/local; do
    [[ -x "$prefix/bin/brew" ]] && eval "$("$prefix/bin/brew" shellenv)"
  done
  have brew || fail "Homebrew installed but isn't on PATH. Open a new terminal and run this again."
fi

missing=()
have docker || missing+=(docker)
have docker-compose || missing+=(docker-compose)
have colima || missing+=(colima)
if ((${#missing[@]})); then
  info "Installing with Homebrew: ${missing[*]}"
  brew install "${missing[@]}"
else
  info "docker, docker-compose and colima are installed."
fi

if docker info >/dev/null 2>&1; then
  info "Docker engine is running."
else
  info "Starting Colima (the Next.js build needs a few GB of memory)…"
  colima start --cpu 4 --memory 6
  if ! brew services list 2>/dev/null | grep -q '^colima.*started'; then
    if confirm "Start Colima automatically when you log in?"; then brew services start colima; fi
  fi
  docker info >/dev/null 2>&1 || fail "The Docker engine didn't start. Check 'colima status'."
fi

# ---------- 2. Configuration ----------

step "Checking configuration"
mkdir -p data uploads
if [[ ! -f .env ]]; then
  cp .env.example .env
  info "Created .env from .env.example."
fi

# Read KEY from .env (last uncommented value), or print the default.
env_get() { local v; v="$(grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true)"; printf '%s' "${v:-$2}"; }
# Set KEY=VALUE in .env. The new file is written beside it and swapped in with one rename,
# so an interrupt leaves either the old .env or the new one, never a half-written file.
env_set() {
  TMP_ENV="$(mktemp .env.XXXXXX)"
  if grep -q "^$1=" .env; then
    sed "s|^$1=.*|$1=$2|" .env > "$TMP_ENV"
  else
    { cat .env; printf '%s=%s\n' "$1" "$2"; } > "$TMP_ENV"
  fi
  mv "$TMP_ENV" .env
  TMP_ENV=""
}
url_for() { if [[ "$2" == 80 ]]; then printf 'http://%s' "$1"; else printf 'http://%s:%s' "$1" "$2"; fi; }

# PAYLOAD_SECRET is the same secret under its old name, from before Wallet stopped using Payload.
if [[ -z "$(env_get WALLET_SECRET '')" && -z "$(env_get PAYLOAD_SECRET '')" ]]; then
  env_set WALLET_SECRET "$(openssl rand -hex 32)"
  info "Generated WALLET_SECRET in .env. Keep it; changing it signs you out."
else
  info ".env is set up."
fi

HOST="$(env_get WALLET_HOST wallet.localhost)"
PORT="$(env_get WALLET_PORT 80)"
env_set WALLET_HOST "$HOST"
env_set WALLET_PORT "$PORT"
env_set WALLET_URL "$(url_for "$HOST" "$PORT")"

# ---------- 3. Local name ----------

step "Pointing $HOST at this Mac"
if hosts_has_name "$HOST"; then
  info "/etc/hosts already has $HOST."
else
  info "Adding '127.0.0.1 $HOST' to /etc/hosts (asks for your Mac password)."
  printf '127.0.0.1 %s  # Wallet app\n' "$HOST" | sudo tee -a /etc/hosts >/dev/null
  sudo dscacheutil -flushcache 2>/dev/null || true
  sudo killall -HUP mDNSResponder 2>/dev/null || true
fi

# ---------- 4. Build and run ----------

use_port_3000() {
  PORT=3000
  env_set WALLET_PORT "$PORT"
  env_set WALLET_URL "$(url_for "$HOST" "$PORT")"
}

step "Building and starting Wallet"
UP_LOG="$(mktemp)"
if ! docker-compose up -d --build 2>&1 | tee "$UP_LOG"; then
  # Fall back to port 3000 only when port 80 itself is the problem.
  if [[ "$PORT" != 80 ]] || ! grep -Eqi 'port is already allocated|address already in use|bind.*:80|:80.*bind' "$UP_LOG"; then
    fail "Couldn't start the app. The error is above."
  fi
  info "Port 80 is in use on this Mac; trying port 3000."
  use_port_3000
  docker-compose up -d --build || fail "Couldn't start the app. The error is above."
fi

step "Waiting for the app"
# Ready inside the container (independent of the port on the Mac).
app_ready() {
  docker-compose exec -T wallet node -e \
    "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
    >/dev/null 2>&1
}
# Reachable from this Mac on the chosen port.
host_ready() { curl -fsS -o /dev/null -H "Host: $HOST" "http://127.0.0.1:$PORT/api/health" 2>/dev/null; }

unreachable=0
for _ in $(seq 1 120); do
  if host_ready; then
    URL="$(url_for "$HOST" "$PORT")"
    printf '\n\033[32mWallet is running at %s\033[0m\n' "$URL"
    info "First time? $URL asks you to create your account."
    info "Logs: docker-compose logs -f wallet    Stop: ./stop.sh"
    open "$URL"
    exit 0
  fi
  if ! docker-compose ps --status running --services 2>/dev/null | grep -qx wallet; then
    docker-compose logs --tail 40 wallet || true
    fail "The app stopped while starting. The log is above."
  fi
  # The app is up but port 80 can't be reached from the Mac: switch to 3000.
  if app_ready; then
    unreachable=$((unreachable + 1))
    if ((unreachable >= 8)) && [[ "$PORT" == 80 ]]; then
      info "Port 80 isn't available on this Mac; using port 3000 instead."
      use_port_3000
      docker-compose up -d
      unreachable=0
    fi
  fi
  sleep 2
done
docker-compose logs --tail 40 wallet || true
fail "The app didn't respond at $(url_for "$HOST" "$PORT") within 4 minutes. The log is above."
