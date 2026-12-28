#!/usr/bin/env bash
# checks that a deployed site works: ./scripts/smoke-test.sh https://example.com
set -euo pipefail

site="${1%/}"

check() {
  local path="$1" expected="$2" body
  # a new address can take a few minutes to start working, so keep trying
  body=$(curl --fail --silent --show-error --max-time 10 \
    --retry "${RETRIES:-20}" --retry-delay 10 --retry-all-errors "$site$path")

  if [[ "$body" != *"$expected"* ]]; then
    echo "$path didn't contain: $expected"
    exit 1
  fi
  echo "$path works"
}

check / "vishesh gupta"
check /api/health '"ok":true'
check /api/live '"updatedAt"'
check /api/photos "["
