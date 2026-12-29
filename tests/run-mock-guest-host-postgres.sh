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
admin=artifact_proof_admin
runtime=artifact_proof_backend
database=artifact_proof_test
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8   --auth=trust --username="$admin" >/dev/null
# The trust-authenticated disposable cluster accepts only loopback connections
# during this test, and never accesses a remote host.
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U "$admin" -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE artifact_proof_test' >/dev/null
"${psql[@]}" -d "$database" -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d "$database" -f migrations/mock-workflow-audit.sql >/dev/null
"${psql[@]}" -d "$database" -f migrations/mock-guest-host.sql >/dev/null
"${psql[@]}" -d "$database" -c 'CREATE ROLE artifact_proof_backend LOGIN IN ROLE agent_gateway_runtime;
  CREATE ROLE gateway_replay_untrusted NOLOGIN;' >/dev/null
"${psql[@]}" -d "$database" -c "CREATE ROLE mock_guest_test LOGIN IN ROLE mock_guest_runtime;" >/dev/null
MOCK_GUEST_TEST_URL="postgresql://mock_guest_test@127.0.0.1:$port/$database" \
ARTIFACT_GATEWAY_TEST_ADMIN_URL="postgresql://$admin@127.0.0.1:$port/$database" \
AGENT_GATEWAY_TEST_DATABASE_URL="postgresql://$runtime@127.0.0.1:$port/$database" \
node --test tests/mock-guest-host.integration.mjs
