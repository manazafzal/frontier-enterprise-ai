#!/usr/bin/env bash
# Disposable local PostgreSQL: no hosted Supabase, Workers AI or real customer data.
set -euo pipefail
cd "$(dirname "$0")/.."
bin=""
if [[ -n "${PG_BIN_DIR:-}" ]]; then bin="$PG_BIN_DIR/"; fi
work="$(mktemp -d)"
data="$work/data"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=phase6_worker_admin >/dev/null
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U phase6_worker_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE phase6_worker_test' >/dev/null
"${psql[@]}" -d phase6_worker_test -f migrations/chronicle-demo-v2.sql >/dev/null
"${psql[@]}" -d phase6_worker_test -f migrations/chronicle-embedding-budget.sql >/dev/null
"${psql[@]}" -d phase6_worker_test -c 'CREATE ROLE phase6_worker_backend LOGIN IN ROLE chronicle_demo_runtime, chronicle_budget_runtime' >/dev/null
PHASE6_TEST_DATABASE_URL="postgresql://phase6_worker_backend@127.0.0.1:$port/phase6_worker_test" \
node --test tests/phase6-worker-postgres.integration.mjs
