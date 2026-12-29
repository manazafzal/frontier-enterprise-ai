#!/usr/bin/env bash
# Disposable loopback demo: destroys this fresh database at shutdown.
# No real actors, personal data, hosted database, paid service, or external actions.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
dbport="${DECISION_REGISTER_DB_PORT:-55458}"
httpport="${DECISION_REGISTER_PORT:-8798}"
for port in "$dbport" "$httpport"; do
  if ! [[ "$port" =~ ^[0-9]{4,5}$ ]] || (( 10#$port < 1024 || 10#$port > 65535 )); then
    echo 'Invalid loopback port' >&2; exit 1
  fi
done
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
cleanup() {
  "${bin}pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
node --input-type=module - "$work" <<'JS'
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
for (const name of ['admin-pw','runtime-pw']) {
  writeFileSync(process.argv[2]+'/'+name,randomBytes(32).toString('hex')+'\n',{mode:0o600});
}
JS
"${bin}initdb" -D "$work/data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth-host=scram-sha-256 --auth-local=scram-sha-256 --username=decision_register_admin \
  --pwfile="$work/admin-pw" >/dev/null
"${bin}pg_ctl" -D "$work/data" -l "$work/postgres.log" \
  -o "-k '' -p $dbport -h 127.0.0.1" start >/dev/null
psql=("${bin}psql" -X -h 127.0.0.1 -p "$dbport" -U decision_register_admin -v ON_ERROR_STOP=1)
read -r admin_pw < "$work/admin-pw"
read -r runtime_pw < "$work/runtime-pw"
setup_psql() { PGPASSWORD="$admin_pw" "${psql[@]}" "$@"; }
setup_psql -d postgres -c 'CREATE DATABASE decision_register_demo' >/dev/null
setup_psql -d decision_register_demo -f migrations/decision-register.sql >/dev/null
printf "CREATE ROLE decision_register_backend LOGIN PASSWORD '%s' IN ROLE decision_register_runtime;\n" "$runtime_pw" | \
  setup_psql -d decision_register_demo >/dev/null
# Refuse to proceed if an unrelated TCP client can connect without a password.
for role in decision_register_admin decision_register_backend; do
  if env -u PGPASSWORD "${bin}psql" -X -w -h 127.0.0.1 -p "$dbport" -U "$role" \
     -d decision_register_demo -c 'SELECT 1' >/dev/null 2>&1; then
    echo 'Passwordless database connection unexpectedly succeeded; refusing demo' >&2; exit 1
  fi
done
node --input-type=module - "$work/actors.json" <<'JS'
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const actor = (id,roles) => ({id,workspace:'fictional-leasing',roles,token:randomBytes(32).toString('base64url')});
writeFileSync(process.argv[2],JSON.stringify([actor('demo-author',['author']),actor('demo-reviewer',['reviewer'])]),
  {mode:0o600});
JS
export DECISION_REGISTER_DATABASE_URL="postgresql://decision_register_backend:$runtime_pw@127.0.0.1:$dbport/decision_register_demo"
unset admin_pw runtime_pw
rm -f "$work/admin-pw" "$work/runtime-pw"
export DECISION_REGISTER_ACTORS="$(cat "$work/actors.json")"
export DECISION_REGISTER_PORT="$httpport"
echo "Disposable fictional actor tokens (local operator only): $work/actors.json"
node decision-register-local.mjs
