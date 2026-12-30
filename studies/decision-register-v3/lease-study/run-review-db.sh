#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
B="${PG_BIN_DIR:-$(pg_config --bindir)}"
S="${PG_SHARE_DIR:-$(pg_config --sharedir)}"
W=$(mktemp -d /tmp/notice-research-XXXXXXXX)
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
"$B/psql" -X -h 127.0.0.1 -p "$PORT" -U registry_admin -v ON_ERROR_STOP=1 -d postgres \
-c 'CREATE DATABASE notice_research_test;'
NOTICE_TEST_URL="postgresql://registry_admin@127.0.0.1:$PORT/notice_research_test" node --test review-db.test.mjs
