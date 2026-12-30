#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bin="${PG_BIN_DIR:+$PG_BIN_DIR/}"
work="$(mktemp -d)"
data="$work/data"
args=()
if [[ -n "${PG_SHARE_DIR:-}" ]]; then args=(-L "$PG_SHARE_DIR"); fi
source tests/disposable-postgres.sh
"${bin}initdb" -D "$data" "${args[@]}" --locale=C.UTF-8 --encoding=UTF8 \
  --auth=trust --username=gateway_http_admin >/dev/null
pg_fixture_start
psql=("${bin}psql" -X -h 127.0.0.1 -p "$port" -U gateway_http_admin -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE DATABASE gateway_human_test' >/dev/null
"${psql[@]}" -d gateway_human_test -f migrations/agent-gateway.sql >/dev/null
"${psql[@]}" -d gateway_human_test -c 'CREATE ROLE gateway_http_backend LOGIN IN ROLE agent_gateway_runtime' >/dev/null
export AGENT_GATEWAY_TEST_DATABASE_URL="postgresql://gateway_http_backend@127.0.0.1:$port/gateway_human_test"
node "${1:-tests/gateway-human-scenarios.mjs}"
if [[ "${1:-tests/gateway-human-scenarios.mjs}" == tests/gateway-human-scenarios.mjs ]]; then
  evidence="${GATEWAY_HUMAN_EVIDENCE:-evidence/gateway-human-local}"
  "${psql[@]}" -At -d gateway_human_test -c '
    SELECT json_build_object(
      '\''rows'\'',count(*),
      '\''distinct_scopes'\'',count(DISTINCT (tenant,actor,idempotency_key)),
      '\''by_actor'\'', (SELECT json_object_agg(actor,n) FROM
        (SELECT actor,count(*) AS n FROM agent_gateway_private.reservations GROUP BY actor) a)
    ) FROM agent_gateway_private.reservations' > "$evidence/db-reservations.json"
  python3 - "$evidence" <<'PY'
import json, pathlib, sys
from collections import Counter
base=pathlib.Path(sys.argv[1])
rows=[json.loads(v) for v in (base/'cases.jsonl').read_text().splitlines()]
observed=json.loads((base/'db-reservations.json').read_text())
want=Counter()
for row in rows:
    actor='human-scenario-'+str(int(row['id'].split('-')[1])-1)
    if row['dispatches']:
        want[actor]+=row['dispatches']
assert observed['rows']==observed['distinct_scopes']==sum(want.values()), observed
assert observed['by_actor']==dict(want), observed
print('Native PostgreSQL: all local dispatch counts match durable reservation rows, by actor and unique scope')
PY
fi
