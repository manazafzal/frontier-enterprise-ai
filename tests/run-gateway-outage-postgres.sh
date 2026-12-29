#!/usr/bin/env bash
# Stop/restart a freshly initialized disposable loopback cluster only.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d "${TMPDIR:-/tmp}/gateway-outage.XXXXXXXX")"
data="$work/data"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
admin=gateway_outage_admin
runtime=gateway_outage_backend
database=gateway_outage_test
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username="$admin" >/dev/null
marker="$(node -p 'require("node:crypto").randomUUID()')"
printf '%s\n' "$marker" > "$work/disposable-marker"
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U "$admin" -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_outage_test' >/dev/null
"${psql[@]}" -d "$database" -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d "$database" -c 'CREATE ROLE gateway_outage_backend LOGIN IN ROLE agent_gateway_runtime' >/dev/null
GATEWAY_OUTAGE_ADMIN_URL="postgresql://$admin@127.0.0.1:$port/$database" \
GATEWAY_OUTAGE_RUNTIME_URL="postgresql://$runtime@127.0.0.1:$port/$database" \
GATEWAY_OUTAGE_DATA="$data" GATEWAY_OUTAGE_CTL="${bin}pg_ctl" GATEWAY_OUTAGE_MARKER="$marker" \
node --test tests/gateway-outage.integration.mjs
