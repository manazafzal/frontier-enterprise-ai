#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
B="${PG_BIN_DIR:-$(pg_config --bindir)}"
S="${PG_SHARE_DIR:-$(pg_config --sharedir)}"
W=$(mktemp -d /tmp/register-v3-XXXXXXXX)
PORT=$(python - <<'PY'
import socket
with socket.socket() as s:
 s.bind(('127.0.0.1',0));print(s.getsockname()[1])
PY
)
cleanup(){ "$B/pg_ctl" -D "$W/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$W"; }
trap cleanup EXIT
"$B/initdb" -D "$W/data" -L "$S" --auth=trust --locale=C.UTF-8 --encoding=UTF8 --username=registry_admin >/dev/null
"$B/pg_ctl" -D "$W/data" -l "$W/postgres.log" -o "-h 127.0.0.1 -p $PORT -k ''" -w start >/dev/null
PSQL=("$B/psql" -X -h 127.0.0.1 -p "$PORT" -U registry_admin -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c 'CREATE DATABASE register_v3_test;'
"${PSQL[@]}" -d register_v3_test <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
-- Test-only stand-in for verified Supabase JWT identity; local trusted harness sets subject.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
SQL
"${PSQL[@]}" -d register_v3_test -f migration.sql >/dev/null
"${PSQL[@]}" -d register_v3_test -f utf8/002_utf8.sql >/dev/null
REGISTER_V3_TEST_URL="postgresql://registry_admin@127.0.0.1:$PORT/register_v3_test" node --test utf8/utf8.test.mjs
REGISTER_V3_TEST_URL="postgresql://registry_admin@127.0.0.1:$PORT/register_v3_test" node --test tests/register-v3.test.mjs
