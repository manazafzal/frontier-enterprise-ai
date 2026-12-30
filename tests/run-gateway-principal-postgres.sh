#!/usr/bin/env bash
# Fresh disposable, loopback-only PostgreSQL plus two single-credential HTTP fixtures.
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
data="$work/data"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=gateway_principal_admin >/dev/null
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U gateway_principal_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_principal_test' >/dev/null
"${psql[@]}" -d gateway_principal_test -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d gateway_principal_test \
  -c 'CREATE ROLE gateway_principal_backend LOGIN IN ROLE agent_gateway_runtime' >/dev/null
PRINCIPAL_TEST_ADMIN_URL="postgresql://gateway_principal_admin@127.0.0.1:$port/gateway_principal_test" \
PRINCIPAL_TEST_RUNTIME_URL="postgresql://gateway_principal_backend@127.0.0.1:$port/gateway_principal_test" \
node --test tests/gateway-principal-postgres.integration.mjs
