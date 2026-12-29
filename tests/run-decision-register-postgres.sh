#!/usr/bin/env bash
# Local disposable PostgreSQL only. Never touches existing or hosted databases.
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
port="${PG_TEST_PORT:-55456}"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
cleanup() {
  "${bin}pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
"${bin}initdb" -D "$work/data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=decision_register_admin >/dev/null
"${bin}pg_ctl" -D "$work/data" -l "$work/postgres.log" \
  -o "-k '' -p $port -h 127.0.0.1" start >/dev/null
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U decision_register_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE decision_register_test' >/dev/null
"${psql[@]}" -d decision_register_test -f migrations/decision-register.sql >/dev/null
"${psql[@]}" -d decision_register_test -c \
  'CREATE ROLE decision_register_backend LOGIN IN ROLE decision_register_runtime' >/dev/null
DECISION_REGISTER_TEST_DATABASE_URL="postgresql://decision_register_backend@127.0.0.1:$port/decision_register_test" \
DECISION_REGISTER_TEST_ADMIN_URL="postgresql://decision_register_admin@127.0.0.1:$port/decision_register_test" \
node --test tests/decision-register-workflow.integration.mjs
