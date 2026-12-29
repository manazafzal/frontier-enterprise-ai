#!/usr/bin/env bash
# Local disposable PostgreSQL test only; never uses a hosted DB.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${PG_BIN_DIR:-}" ]]; then
  bin="$PG_BIN_DIR/"
else
  bin=""
fi
work="$(mktemp -d)"
data="$work/data"
admin=gateway_replay_admin
runtime=gateway_replay_backend
database=gateway_replay_test
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8   --auth=trust --username="$admin" >/dev/null
# The trust-authenticated disposable cluster accepts only loopback connections
# during this test, and never accesses a remote host.
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U "$admin" -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_replay_test' >/dev/null
"${psql[@]}" -d "$database" -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d "$database" -c 'CREATE ROLE gateway_replay_backend LOGIN IN ROLE agent_gateway_runtime;
  CREATE ROLE gateway_replay_untrusted NOLOGIN;' >/dev/null
GATEWAY_TEST_ADMIN_URL="postgresql://$admin@127.0.0.1:$port/$database" \
GATEWAY_TEST_RUNTIME_URL="postgresql://$runtime@127.0.0.1:$port/$database" \
node --test tests/gateway-postgres.integration.mjs
