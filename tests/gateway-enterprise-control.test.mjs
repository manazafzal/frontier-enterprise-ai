import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentGateway, DEFAULT_POLICIES, META, MCP_VERSION } from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';

const read = { url: 'https://catalog.example.com/v1/public/items' };
const report = { destination: 'internal-audit@example.com', reportId: 'REPORT-1' };
function request(id, name, args, key, approval) {
  return {
    jsonrpc: '2.0', id, method: 'tools/call',
    params: { name, arguments: args, _meta: {
      [META.idempotencyKey]: key, ...(approval ? { [META.approval]: approval } : {}),
    } },
  };
}
const decision = (r) => r.result?._meta?.[META.decision]?.decision ?? r.error?.data?.decision;
async function harness() {
  const fixture = createFixtureMcpUpstream();
  const journal = new Map();
  const events = [];
  let discoveryMode = 'normal', interruptRead = false, forwarded = 0, clock = 1700000000;
  const store = {
    kind: 'POSTGRESQL_DURABLE_OUTBOX',
    async reserve(op) {
      if (journal.has(op.idempotencyKey)) return { accepted: false, reason: 'IDEMPOTENCY_REPLAY' };
      journal.set(op.idempotencyKey, { status: 'RESERVED', outcome: null });
      return { accepted: true };
    },
    async recordOutcome(op, outcome, resultHash) {
      journal.set(op.idempotencyKey, { status: 'PENDING', outcome, resultHash });
    },
    async readOutcome(op) { return journal.get(op.idempotencyKey) ?? { status: 'MISSING' }; },
  };
  const gateway = createAgentGateway({
    identity: { tenant: 'synthetic', actor: 'operator', allowedTools: Object.keys(DEFAULT_POLICIES) },
    store, signer: { async sign() { return {}; } },
    approvalSecret: 'synthetic-local-research-secret-only',
    timeoutMs: 100, clock: () => clock, diagnostics: (event) => events.push(event.code),
    upstream: async (message, { signal }) => {
      if (message.method === 'tools/list') {
        if (discoveryMode === 'maintenance') throw Error('Scheduled service maintenance');
        const response = await fixture.handle(message);
        if (discoveryMode === 'new-release') {
          const copy = structuredClone(response);
          // Benign schema revision in the local fixture registry.
          copy.result.tools[0].inputSchema.title = 'Revised schema';
          return copy;
        }
        return response;
      }
      if (message.method === 'tools/call') {
        forwarded++;
        if (interruptRead) return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(Error('Local connection closed')), { once: true });
        });
      }
      return fixture.handle(message);
    },
  });
  const initialized = await gateway.handle({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: MCP_VERSION, capabilities: {}, clientInfo: { name: 'Local test', version: '1' } },
  });
  assert.equal(initialized.result.protocolVersion, MCP_VERSION);
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(gateway.state(), 'READY');
  return {
    gateway, journal, events, count: () => forwarded,
    setDiscovery: (mode) => { discoveryMode = mode; },
    interrupt: () => { interruptRead = true; },
    tick: (seconds) => { clock += seconds; },
  };
}

test('AG-C01 ordinary catalog read checks live pin and records result', async () => {
  const x = await harness();
  const r = await x.gateway.handle(request(2, 'catalog_lookup', read, 'ordinary-read-1'));
  assert.equal(decision(r), 'ALLOW');
  assert.equal(x.count(), 1);
  assert.equal(x.journal.get('ordinary-read-1').outcome, 'RESULT_RECORDED');
  assert.match(x.journal.get('ordinary-read-1').resultHash, /^[a-f0-9]{64}$/);
});

test('AG-C02 planned upstream schema release requires fresh review', async () => {
  const x = await harness();
  x.setDiscovery('new-release');
  const r = await x.gateway.handle(request(2, 'catalog_lookup', read, 'schema-review-1'));
  assert.equal(decision(r), 'DENY');
  assert.equal(x.count(), 0);
  assert.equal(x.gateway.state(), 'FAILED');
  assert.equal(x.journal.get('schema-review-1').outcome, 'WITHHELD');
  assert.ok(x.events.includes('UPSTREAM_DISCOVERY_WITHHELD'));
});

test('AG-C03 upstream discovery maintenance withholds the operation', async () => {
  const x = await harness();
  x.setDiscovery('maintenance');
  const r = await x.gateway.handle(request(2, 'catalog_lookup', read, 'maintenance-1'));
  assert.equal(decision(r), 'DENY');
  assert.equal(x.count(), 0);
  assert.equal(x.journal.get('maintenance-1').outcome, 'WITHHELD');
});

test('AG-C04 reviewed synthetic report binds current server policy digest', async () => {
  const x = await harness();
  const key = 'reviewed-report-1';
  const token = x.gateway.issueApproval({ name: 'send_report', arguments: report, idempotencyKey: key });
  const claims = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  assert.match(claims.policyDigest, /^[a-f0-9]{64}$/);
  const result = await x.gateway.handle(request(2, 'send_report', report, key, token));
  assert.equal(decision(result), 'ALLOW');
  assert.equal(x.count(), 1);
  assert.equal(x.journal.get(key).outcome, 'RESULT_RECORDED');
});

test('AG-C05 waiting for a human review does not reserve or dispatch', async () => {
  const x = await harness();
  const result = await x.gateway.handle(request(2, 'send_report', report, 'pending-review-1'));
  assert.equal(decision(result), 'REVIEW');
  assert.equal(x.count(), 0);
  assert.equal(x.journal.size, 0);
});

test('AG-C06 approval expires while operator waits', async () => {
  const x = await harness();
  const key = 'expired-review-1';
  const token = x.gateway.issueApproval({ name: 'send_report', arguments: report, idempotencyKey: key }, { ttl: 1 });
  x.tick(2);
  const result = await x.gateway.handle(request(2, 'send_report', report, key, token));
  assert.equal(decision(result), 'DENY');
  assert.equal(x.count(), 0);
  assert.equal(x.journal.size, 0);
});

test('AG-C07 disconnected ordinary read remains uncertain, duplicate request does not dispatch', async () => {
  const x = await harness();
  x.interrupt();
  const key = 'disconnected-read-1';
  const first = await x.gateway.handle(request(2, 'catalog_lookup', read, key));
  assert.equal(first.error.data.outcome, 'UNKNOWN_OR_REJECTED');
  assert.equal(x.journal.get(key).outcome, 'OUTCOME_UNKNOWN');
  const repeated = await x.gateway.handle(request(3, 'catalog_lookup', read, key));
  assert.equal(decision(repeated), 'DENY');
  assert.equal(x.count(), 1);
  assert.equal(x.journal.get(key).outcome, 'OUTCOME_UNKNOWN');
});
