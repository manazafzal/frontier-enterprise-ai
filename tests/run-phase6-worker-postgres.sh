#!/usr/bin/env bash
# Disposable local PostgreSQL: no hosted Supabase, Workers AI or real customer data.
set -euo pipefail
cd "$(dirname "$0")/.."
bin=""
if [[ -n "${PG_BIN_DIR:-}" ]]; then bin="$PG_BIN_DIR/"; fi
work="$(mktemp -d)"
data="$work/data"
port="${PG_TEST_PORT:-55448}"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
cleanup() {
  "${bin}pg_ctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=phase6_worker_admin >/dev/null
"${bin}pg_ctl" -D "$data" -l "$work/postgres.log" -o "-k '' -p $port -h 127.0.0.1" start >/dev/null
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U phase6_worker_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE phase6_worker_test' >/dev/null
"${psql[@]}" -d phase6_worker_test -f migrations/chronicle-demo-v2.sql >/dev/null
"${psql[@]}" -d phase6_worker_test -f migrations/chronicle-embedding-budget.sql >/dev/null
"${psql[@]}" -d phase6_worker_test -c 'CREATE ROLE phase6_worker_backend LOGIN IN ROLE chronicle_demo_runtime, chronicle_budget_runtime' >/dev/null
PHASE6_TEST_DATABASE_URL="postgresql://phase6_worker_backend@127.0.0.1:$port/phase6_worker_test" \
node --test tests/phase6-worker-postgres.integration.mjs
