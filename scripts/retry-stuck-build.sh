#!/usr/bin/env bash
# Re-runs the unfinished jobs of a workflow run when all that went wrong is that GitHub never
# found a machine for them. Used by .github/workflows/retry-desktop-release.yml.
# Needs gh, GH_TOKEN, GITHUB_REPOSITORY and RUN_ID. A real build failure is never retried.
set -euo pipefail

api="repos/$GITHUB_REPOSITORY/actions/runs/$RUN_ID"
retries="${RETRIES:-5}"
wait_seconds="${WAIT_SECONDS:-600}" # between tries; GitHub itself also looks for about 15 minutes
poll_seconds="${POLL_SECONDS:-60}"

run() { gh api "$api" --jq "$1"; }

# True when at least one job stopped, and every job that did was never given a machine.
only_missing_machines() {
  local ids id
  ids="$(gh api "$api/jobs?per_page=100" --jq '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped") | .id')"
  [[ -n "$ids" ]] || return 1
  for id in $ids; do
    gh api "repos/$GITHUB_REPOSITORY/check-runs/$id/annotations" --jq '.[].message' |
      grep 'was not acquired by Runner' >/dev/null || return 1
  done
}

# On main a newer merge replaces an older beta, and re-running the older one would cancel it.
replaced_by_newer() {
  [[ "$(run .head_branch)" == main ]] || return 1
  local newest
  newest="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$(run .workflow_id)/runs?branch=main&event=push&per_page=1" --jq '.workflow_runs[0].id')"
  [[ "$newest" != "$RUN_ID" ]]
}

for ((try = 1; ; try++)); do
  while [[ "$(run .status)" != completed ]]; do sleep "$poll_seconds"; done
  conclusion="$(run .conclusion)"
  if [[ "$conclusion" == success ]]; then echo 'The build passed.'; exit 0; fi
  if ! only_missing_machines; then echo "The build ended as '$conclusion' for another reason, so it isn't retried."; exit 0; fi
  if ((try > retries)); then echo "GitHub still had no machine after $retries retries. Re-run it by hand later." >&2; exit 1; fi

  attempt="$(run .run_attempt)"
  echo "GitHub had no machine free. Retry $try of $retries in $wait_seconds seconds."
  sleep "$wait_seconds"
  if replaced_by_newer; then echo 'A newer build of main has replaced this one, so it stops here.'; exit 0; fi
  # Someone may have re-run it by hand meanwhile; then just follow that try.
  if [[ "$(run .run_attempt)" == "$attempt" ]]; then gh api -X POST "$api/rerun-failed-jobs" --silent; fi
  sleep "$poll_seconds"
done
