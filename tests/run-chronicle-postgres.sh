#!/usr/bin/env bash
# Disposable localhost database only. Never connects to a hosted database.
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
port="${PG_TEST_PORT:-55442}"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
cleanup() {
  "${bin}pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
"${bin}initdb" -D "$work/data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=chronicle_admin >/dev/null
"${bin}pg_ctl" -D "$work/data" -l "$work/postgres.log" \
  -o "-k '' -p $port -h 127.0.0.1" start >/dev/null
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U chronicle_admin -d postgres -v ON_ERROR_STOP=1)
"${psql[@]}" -c 'CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;' >/dev/null
"${psql[@]}" -f migrations/chronicle-demo-v2.sql >/dev/null
rows() {
  "${psql[@]}" -At -c "SET ROLE $1; SELECT coalesce(jsonb_agg(t ORDER BY t.id),'[]'::jsonb) FROM public.frontier_chronicle_demo_v2_fetch('$2','$3','$4') AS t;" | tail -n 1
}
rows chronicle_demo_runtime public 2026-12-28 2026-12-28 > "$work/public.json"
rows chronicle_demo_runtime leasing 2026-12-28 2026-12-28 > "$work/leasing.json"
rows chronicle_demo_runtime compliance 2026-12-28 2026-12-28 > "$work/compliance.json"
rows chronicle_demo_runtime compliance 2026-12-28 2026-03-01 > "$work/prior.json"
rows chronicle_demo_runtime public 2026-12-09 2026-12-28 > "$work/pre.json"
rows chronicle_demo_runtime finance 2026-12-28 2026-12-28 > "$work/invalid.json"
rows service_role public 2026-12-28 2026-12-28 > "$work/service.json"
for role in chronicle_demo_runtime service_role anon authenticated; do
  if "${psql[@]}" -c "SET ROLE $role; SELECT * FROM chronicle_demo_private.evidence" >/dev/null 2>&1; then
    echo "FAIL: $role can read table" >&2; exit 1
  fi
done
for role in anon authenticated; do
  if rows "$role" public 2026-12-28 2026-12-28 >/dev/null 2>&1; then
    echo "FAIL: $role can execute RPC" >&2; exit 1
  fi
done
WORK="$work" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixtures,eligible,run} from './apps/chronicle-v2.mjs';
import {resolveDemoRole} from './chronicle-demo.mjs';
const get=(name)=>JSON.parse(readFileSync(process.env.WORK+'/'+name+'.json','utf8'));
for (const [name,role,v,k] of [
 ['public','public','2026-12-28','2026-12-28'],
 ['leasing','leasing','2026-12-28','2026-12-28'],
 ['compliance','compliance','2026-12-28','2026-12-28'],
 ['prior','compliance','2026-12-28','2026-03-01'],
 ['pre','public','2026-12-09','2026-12-28'],
 ['service','public','2026-12-28','2026-12-28'],
]) {
 const data=get(name);
 const expected=fixtures.filter(d=>eligible(d,resolveDemoRole(role),v,k)).sort((a,b)=>a.id.localeCompare(b.id));
 assert.deepEqual(data,expected);
 console.log('PASS scoped SQL exact fixture parity '+name+': '+data.length+' rows');
}
assert.deepEqual(get('invalid'),[]);
const result=await run({demoRole:'compliance',mode:'live',query:'overnight hotel accommodation reimbursement cap'},
 {chronicleSearchV2:async()=>get('compliance')});
assert.equal(result.decision,'EVIDENCE');
assert.match(result.summary,/240/);
assert.equal((await run({demoRole:'public',mode:'live',query:'overnight hotel accommodation reimbursement cap'},
 {chronicleSearchV2:async()=>get('public')})).decision,'ABSTAIN');
console.log('PASS invalid role, current corrected cite, compliance→public, table and RPC grant boundaries');
JS
