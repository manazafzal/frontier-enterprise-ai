#!/usr/bin/env bash
# Disposable local PostgreSQL plus actual MCP HTTP/SDK and modern Chromium.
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
  --auth=trust --username=gateway_http_admin >/dev/null
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U gateway_http_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_http_test' >/dev/null
"${psql[@]}" -d gateway_http_test -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d gateway_http_test -c 'CREATE ROLE gateway_http_backend LOGIN IN ROLE agent_gateway_runtime' >/dev/null
AGENT_GATEWAY_TEST_DATABASE_URL="postgresql://gateway_http_backend@127.0.0.1:$port/gateway_http_test" \
node --test tests/gateway-http.integration.mjs
