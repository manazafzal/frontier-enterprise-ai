#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
data="$work/data"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 --auth=trust --username=fixture_admin >/dev/null
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U fixture_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_outbox_test' >/dev/null
"${psql[@]}" -d gateway_outbox_test -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d gateway_outbox_test -c \
  'CREATE ROLE gateway_fixture_runtime LOGIN IN ROLE agent_gateway_runtime' >/dev/null
export GATEWAY_OUTBOX_TEST_ADMIN_URL="postgresql://fixture_admin@127.0.0.1:$port/gateway_outbox_test"
export GATEWAY_OUTBOX_TEST_RUNTIME_URL="postgresql://gateway_fixture_runtime@127.0.0.1:$port/gateway_outbox_test"
if [[ "${1:-}" == red ]]; then node tests/gateway-outbox-red.mjs; exit; fi
"${psql[@]}" -d gateway_outbox_test -f migrations/agent-gateway-outbox.sql >/dev/null
"${psql[@]}" -d gateway_outbox_test -c \
  'CREATE ROLE gateway_fixture_issuer LOGIN IN ROLE agent_gateway_receipt_worker' >/dev/null
export GATEWAY_OUTBOX_TEST_ISSUER_URL="postgresql://gateway_fixture_issuer@127.0.0.1:$port/gateway_outbox_test"
node --test tests/gateway-outbox.integration.mjs
