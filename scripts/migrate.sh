#!/usr/bin/env bash
# brings the database that the latest build uses up to date. add --local for your own computer
set -euo pipefail

build=.cloudflare/output/v1/workers/default/worker.config.json
database=$(jq --exit-status --raw-output .env.DB.id "$build")

pnpm exec cf d1 migrations apply "$database" "$@"
