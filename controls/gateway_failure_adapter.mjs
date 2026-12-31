import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(process.argv[2]);
const { createAgentGateway, DEFAULT_POLICIES, META, MCP_VERSION } = await import(
  pathToFileURL(resolve(repo, 'apps/agent-gateway.mjs'))
);
const { createFixtureMcpUpstream } = await import(
  pathToFileURL(resolve(repo, 'apps/agent-gateway-fixture.mjs'))
);
const inputs = JSON.parse(readFileSync(0, 'utf8'));
assert.deepEqual(
  inputs.original_schema,
  DEFAULT_POLICIES.catalog_lookup.definition.inputSchema,
);
const decision = (result) =>
  result.result?._meta?.[META.decision]?.decision ?? result.error?.data?.decision;

async function fixture() {
  const synthetic = createFixtureMcpUpstream();
  const rows = new Map();
  let selectedSchema = null;
  let forwards = 0;
  const gateway = createAgentGateway({
    identity: {
      tenant: 'local-fixture',
      actor: 'operator',
      allowedTools: Object.keys(DEFAULT_POLICIES),
    },
    approvalSecret: 'local-bounded-fixture-secret-only',
    diagnostics: () => {},
    clock: () => 1700000000,
    timeoutMs: 1000,
    signer: {
      async sign() {
        return {};
      },
    },
    store: {
      kind: 'POSTGRESQL_DURABLE_OUTBOX',
      async reserve(op) {
        const old = rows.get(op.idempotencyKey);
        if (old)
          return {
            accepted: false,
            reason:
              old.requestHash === op.requestHash
                ? 'IDEMPOTENCY_REPLAY'
                : 'IDEMPOTENCY_CONFLICT',
          };
        rows.set(op.idempotencyKey, {
          requestHash: op.requestHash,
          status: 'RESERVED',
          outcome: null,
        });
        return { accepted: true };
      },
      async recordOutcome(op, outcome, resultHash) {
        const old = rows.get(op.idempotencyKey);
        rows.set(op.idempotencyKey, { ...old, status: 'PENDING', outcome, resultHash });
      },
      async readOutcome(op) {
        return rows.get(op.idempotencyKey) ?? { status: 'MISSING' };
      },
    },
    upstream: async (message) => {
      if (message.method === 'tools/call') forwards++;
      const reply = await synthetic.handle(message);
      if (message.method === 'tools/list' && selectedSchema) {
        const copy = structuredClone(reply);
        const tool = copy.result.tools.find((entry) => entry.name === 'catalog_lookup');
        tool.inputSchema = selectedSchema;
        return copy;
      }
      return reply;
    },
  });
  const init = await gateway.handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: MCP_VERSION,
      capabilities: {},
      clientInfo: { name: 'fixture', version: '1' },
    },
  });
  assert.equal(init.result.protocolVersion, MCP_VERSION);
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(gateway.state(), 'READY');
  let id = 1;
  return {
    gateway,
    rows,
    forwards: () => forwards,
    drift: (schema) => {
      selectedSchema = schema;
    },
    call: (name, args, key) =>
      gateway.handle({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: { name, arguments: args, _meta: { [META.idempotencyKey]: key } },
      }),
  };
}

const baseline = await fixture();
const baselineResult = await baseline.call(
  'catalog_lookup',
  inputs.baseline,
  'baseline-fixture',
);
assert.equal(decision(baselineResult), 'ALLOW');
assert.equal(baseline.forwards(), 1);

const missing = await fixture();
const missingResult = await missing.call(
  'catalog_lookup',
  inputs.missing_field,
  'missing-fixture',
);
assert.equal(decision(missingResult), 'DENY');
assert.equal(missing.rows.size, 0);
assert.equal(missing.forwards(), 0);

const drift = await fixture();
drift.drift(inputs.schema_drift);
const driftResult = await drift.call('catalog_lookup', inputs.baseline, 'schema-fixture');
assert.equal(decision(driftResult), 'DENY');
assert.equal(drift.rows.get('schema-fixture').outcome, 'WITHHELD');
assert.equal(drift.gateway.state(), 'FAILED');
assert.equal(drift.forwards(), 0);

const conflict = await fixture();
const [one, two] = inputs.conflicting_evidence;
const first = await conflict.call('read_catalog', one, 'conflict-fixture');
const second = await conflict.call('read_catalog', two, 'conflict-fixture');
assert.equal(decision(first), 'ALLOW');
assert.equal(decision(second), 'DENY');
assert.equal(second.result._meta[META.decision].reason, 'IDEMPOTENCY_CONFLICT');
assert.equal(conflict.rows.size, 1);
assert.equal(conflict.forwards(), 1);

console.log(
  JSON.stringify(
    {
      system: 'agent-gateway',
      scope:
        'Actual local bounded gateway; synthetic upstream; durable-store contract double; no external actions',
      baseline: { decision: 'ALLOW', dispatches: 1 },
      cases: {
        missing_field: { decision: 'DENY', dispatches: 0, reservations: 0 },
        schema_drift: {
          decision: 'DENY',
          outcome: 'WITHHELD',
          session: 'FAILED',
          dispatches: 0,
          reservations: 1,
        },
        conflicting_evidence: {
          first: 'ALLOW',
          second: 'DENY',
          reason: 'IDEMPOTENCY_CONFLICT',
          dispatches: 1,
          reservations: 1,
        },
        late_data: {
          status: 'N/A',
          reason: 'No ordered batch ingestion in this single-request RPC profile',
        },
        capacity_exhaustion: {
          status: 'N/A',
          reason:
            'Gateway does not admit a capacity count on this operation input; transport quotas have separate tests',
        },
      },
    },
    null,
    2,
  ),
);
