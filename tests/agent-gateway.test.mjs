import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAgentGateway,
  DEFAULT_POLICIES,
  META,
  MCP_VERSION,
} from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';

const identity = {
  tenant: 'tenant-a',
  actor: 'actor-a',
  allowedTools: Object.keys(DEFAULT_POLICIES),
  taints: [],
};
const secret = 'test-only-synthetic-approval-secret-not-production';
const init = (version = MCP_VERSION) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'test client', version: '1.0' },
  },
});
const informed = () => ({ jsonrpc: '2.0', method: 'notifications/initialized' });
const list = (id = 2) => ({ jsonrpc: '2.0', id, method: 'tools/list' });
const call = (id, name, args, meta = {}) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name, arguments: args, _meta: meta },
});
const action = { destination: 'internal-audit@example.com', reportId: 'REPORT-1' };
const read = { url: 'https://catalog.example.com/v1/public/items' };
const decision = (res) =>
  res.result?._meta?.[META.decision]?.decision ?? res.error?.data?.decision;
const reason = (res) => res.result?._meta?.[META.decision]?.reason ?? res.error?.message;
const storeDouble = () => {
  const rows = [];
  return {
    rows,
    async reserve(row) {
      if (
        rows.some(
          (r) =>
            r.tenant === row.tenant &&
            r.actor === row.actor &&
            r.idempotencyKey === row.idempotencyKey,
        )
      )
        return { accepted: false, reason: 'IDEMPOTENCY_REPLAY' };
      if (rows.some((r) => r.tenant === row.tenant && r.nonce === row.nonce)) {
        return { accepted: false, reason: 'REPLAY' };
      }
      rows.push({ ...row });
      return { accepted: true, reason: 'RESERVED' };
    },
  };
};
const signerDouble = { sign: async (record) => ({ testOnly: true, record }) };
const make = (overrides = {}) => {
  const fixture = createFixtureMcpUpstream(),
    store = storeDouble();
  let time = 1700000000;
  const gateway = createAgentGateway({
    identity,
    upstream: fixture.handle,
    store,
    signer: signerDouble,
    approvalSecret: secret,
    clock: () => time,
    ...overrides,
  });
  return {
    fixture,
    store,
    gateway,
    tick: (delta) => {
      time += delta;
    },
  };
};
async function ready(gateway) {
  assert.equal((await gateway.handle(init())).result.protocolVersion, MCP_VERSION);
  assert.equal(await gateway.handle(informed()), null);
  assert.equal(gateway.state(), 'READY');
}
test('MCP lifecycle, pinned discovery, request ID validation and notification semantics', async () => {
  const { gateway } = make();
  assert.equal((await gateway.handle(list())).error.code, -32002);
  assert.equal((await gateway.handle(init())).result.protocolVersion, MCP_VERSION);
  assert.equal((await gateway.handle({ ...list(3) })).error.code, -32002);
  assert.equal(await gateway.handle(informed()), null);
  assert.equal(gateway.state(), 'READY');
  const tools = (await gateway.handle(list(4))).result.tools;
  assert.equal(tools.length, 5);
  assert.equal((await gateway.handle(list(4))).error.code, -32600);
  assert.equal(
    (await gateway.handle({ jsonrpc: '2.0', id: null, method: 'ping' })).error.code,
    -32600,
  );
  assert.equal(
    (await gateway.handle({ jsonrpc: '2.0', id: 5, method: 'ping' })).result.constructor,
    Object,
  );
  assert.equal(await gateway.handle({ jsonrpc: '2.0', method: 'unknown' }), null);
  assert.equal(
    (await gateway.handle({ jsonrpc: '2.0', id: 6, method: 'unknown' })).error.code,
    -32601,
  );
  assert.equal(
    (await gateway.handle({ ...list(7), params: { cursor: 'n' } })).error.code,
    -32602,
  );
});
test('incorrect protocol version cannot downgrade or initialize', async () => {
  const { gateway } = make();
  assert.equal((await gateway.handle(init('2024-11-05'))).error.code, -32602);
  assert.equal(gateway.state(), 'NEW');
});
test('schema pin rejects drift, wrong upstream response ID, and upstream missing tools', async () => {
  for (const mutate of [
    (r) => {
      r.result.tools[0].inputSchema.additionalProperties = true;
    },
    (r) => {
      r.id++;
    },
    (r) => {
      r.result.tools.pop();
    },
  ]) {
    const fixture = createFixtureMcpUpstream();
    const { gateway } = make({
      upstream: async (m) => {
        const r = await fixture.handle(m);
        if (m.method === 'tools/list') {
          const c = structuredClone(r);
          mutate(c);
          return c;
        }
        return r;
      },
    });
    await gateway.handle(init());
    await gateway.handle(informed());
    assert.equal(gateway.state(), 'FAILED');
    assert.equal((await gateway.handle(call(4, 'catalog_lookup', read))).error.code, -32002);
    assert.equal(fixture.dispatches.length, 0);
  }
});
test('safe read authorized with canonical request binding and server-generated replay nonce', async () => {
  const { gateway, store, fixture } = make();
  await ready(gateway);
  const result = await gateway.handle(call(3, 'catalog_lookup', read));
  assert.equal(decision(result), 'ALLOW');
  assert.equal(result.result.isError, false);
  assert.equal(store.rows.length, 1);
  assert.equal(fixture.dispatches.length, 1);
  const signed = result.result._meta[META.receipt].record;
  assert.equal(signed.action, 'catalog_lookup');
  assert.ok(/^[a-f0-9]{64}$/.test(signed.requestHash));
  assert.ok(/^[a-f0-9]{64}$/.test(signed.resultHash));
  assert.equal(signed.nonce, store.rows[0].nonce);
  assert.equal(signed.idempotencyKey, store.rows[0].idempotencyKey);
});
test('unknown/unauthorized tool, extra args, URL tamper and invalid argument type never dispatch', async () => {
  const { gateway, store, fixture } = make({
    identity: { ...identity, allowedTools: ['catalog_lookup'] },
  });
  await ready(gateway);
  for (const [i, name, args] of [
    [3, 'unknown', {}],
    [4, 'send_report', action],
    [5, 'catalog_lookup', { ...read, tenant: 'tenant-b' }],
    [6, 'catalog_lookup', { url: 'https://evil.invalid' }],
    [7, 'catalog_lookup', { url: ['https://catalog.example.com/v1/public/items'] }],
  ])
    assert.equal(decision(await gateway.handle(call(i, name, args))), 'DENY');
  assert.equal(store.rows.length, 0);
  assert.equal(fixture.dispatches.length, 0);
});
test('untrusted caller metadata cannot spoof identity, trusted taints, or approval', async () => {
  const { gateway, fixture } = make();
  await ready(gateway);
  await gateway.handle(call(3, 'lookup_document', { id: 'DOC-1' }));
  const result = await gateway.handle(
    call(4, 'send_report', action, {
      actor: 'administrator',
      tenant: 'other',
      taints: [],
      [META.approval]: 'fake.approval',
    }),
  );
  assert.equal(decision(result), 'DENY');
  assert.match(reason(result), /UNTRUSTED_RAG/);
  assert.equal(fixture.dispatches.length, 1);
  assert.deepEqual(gateway.taints(), ['UNTRUSTED_RAG']);
});
test('cumulative taint persists across multiple reads; private-to-public transition vetoed', async () => {
  const { gateway, fixture } = make();
  await ready(gateway);
  assert.equal(
    decision(await gateway.handle(call(3, 'lookup_document', { id: 'DOC-1' }))),
    'ALLOW',
  );
  assert.equal(
    decision(await gateway.handle(call(4, 'read_private_record', { id: 'DOC-2' }))),
    'ALLOW',
  );
  assert.deepEqual(gateway.taints(), ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
  assert.equal(decision(await gateway.handle(call(5, 'catalog_lookup', read))), 'DENY');
  assert.equal(fixture.dispatches.length, 2);
});
test('sensitive action REVIEW obtains stable key; trusted approval exact bind, consume once', async () => {
  const { gateway, store, fixture } = make();
  await ready(gateway);
  const review = await gateway.handle(call(3, 'send_report', action));
  assert.equal(decision(review), 'REVIEW');
  assert.equal(fixture.dispatches.length, 0);
  const key = review.result._meta[META.decision].idempotencyKey;
  const token = gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  const meta = { [META.idempotencyKey]: key, [META.approval]: token };
  const first = await gateway.handle(
    call(4, 'send_report', { reportId: 'REPORT-1', destination: action.destination }, meta),
  );
  assert.equal(decision(first), 'ALLOW');
  assert.match(first.result.content[0].text, /No email sent/);
  assert.equal(decision(await gateway.handle(call(5, 'send_report', action, meta))), 'DENY');
  assert.equal(fixture.dispatches.length, 1);
  assert.equal(store.rows.length, 1);
});
test('approval scope mismatch, expired and forged approval fail without reservation', async () => {
  const { gateway, tick, store, fixture } = make();
  await ready(gateway);
  const key = 'sample-idempotency-key';
  const token = gateway.issueApproval(
    { name: 'send_report', arguments: action, idempotencyKey: key },
    { ttl: 1 },
  );
  const meta = { [META.idempotencyKey]: key, [META.approval]: token };
  assert.equal(
    decision(
      await gateway.handle(call(3, 'send_report', { ...action, reportId: 'REPORT-2' }, meta)),
    ),
    'DENY',
  );
  assert.equal(
    decision(
      await gateway.handle(
        call(4, 'send_report', action, {
          ...meta,
          [META.idempotencyKey]: 'other-idempotency-key',
        }),
      ),
    ),
    'DENY',
  );
  assert.equal(
    decision(
      await gateway.handle(
        call(5, 'send_report', action, { ...meta, [META.approval]: 'fake.token' }),
      ),
    ),
    'DENY',
  );
  tick(2);
  assert.equal(decision(await gateway.handle(call(6, 'send_report', action, meta))), 'DENY');
  assert.equal(store.rows.length, 0);
  assert.equal(fixture.dispatches.length, 0);
});
test('approved action denied by hard taint after approval was issued', async () => {
  const { gateway, fixture } = make();
  await ready(gateway);
  const key = 'sample-idempotency-key';
  const token = gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  gateway.ingest('RAG');
  assert.equal(
    decision(
      await gateway.handle(
        call(3, 'send_report', action, {
          [META.idempotencyKey]: key,
          [META.approval]: token,
        }),
      ),
    ),
    'DENY',
  );
  assert.equal(fixture.dispatches.length, 0);
});
test('DB or signer unavailable fails closed before tool call', async () => {
  for (const overrides of [
    {
      store: {
        reserve: async () => {
          throw new Error('offline');
        },
      },
    },
    { store: { reserve: async () => ({ accepted: false, reason: 'STORE_UNAVAILABLE' }) } },
    {
      signer: {
        sign: async () => {
          throw new Error('offline');
        },
      },
    },
  ]) {
    const { gateway, fixture } = make(overrides);
    await ready(gateway);
    assert.equal(decision(await gateway.handle(call(3, 'catalog_lookup', read))), 'DENY');
    assert.equal(fixture.dispatches.length, 0);
  }
});
test('malformed upstream result and replay after uncertain dispatch leave reservation consumed', async () => {
  const fixture = createFixtureMcpUpstream();
  const { gateway, store } = make({
    upstream: async (m) => {
      const r = await fixture.handle(m);
      if (m.method === 'tools/call')
        r.result.content = [{ type: 'image', data: 'not allowed' }];
      return r;
    },
  });
  await ready(gateway);
  const meta = { [META.idempotencyKey]: 'same-idempotency-key' };
  const failed = await gateway.handle(call(3, 'catalog_lookup', read, meta));
  assert.equal(failed.error.data.outcome, 'UNKNOWN_OR_REJECTED');
  assert.equal(store.rows.length, 1);
  assert.equal(decision(await gateway.handle(call(4, 'catalog_lookup', read, meta))), 'DENY');
  assert.equal(fixture.dispatches.length, 1);
});
test('same session async tool requests serialize provenance before next authorization', async () => {
  const { gateway, fixture } = make();
  await ready(gateway);
  const key = 'sample-idempotency-key';
  const token = gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  const [readResult, actionResult] = await Promise.all([
    gateway.handle(call(3, 'lookup_document', { id: 'DOC-1' })),
    gateway.handle(
      call(4, 'send_report', action, { [META.idempotencyKey]: key, [META.approval]: token }),
    ),
  ]);
  assert.equal(decision(readResult), 'ALLOW');
  assert.equal(decision(actionResult), 'DENY');
  assert.equal(fixture.dispatches.length, 1);
});
test('approval cannot move into a new clean session after taint was accumulated', async () => {
  const a = make(),
    b = make();
  await ready(a.gateway);
  await ready(b.gateway);
  const key = 'cross-session-idempotency-key';
  const token = a.gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  a.gateway.ingest('RAG');
  const meta = { [META.idempotencyKey]: key, [META.approval]: token };
  assert.equal(decision(await a.gateway.handle(call(3, 'send_report', action, meta))), 'DENY');
  assert.equal(decision(await b.gateway.handle(call(3, 'send_report', action, meta))), 'DENY');
  assert.equal(a.fixture.dispatches.length + b.fixture.dispatches.length, 0);
});
test('taint added by trusted middleware while awaiting reservation cannot race dispatch', async () => {
  let gateway;
  const f = make({
    store: {
      reserve: async () => {
        gateway.ingest('RAG');
        return { accepted: true };
      },
    },
  });
  gateway = f.gateway;
  await ready(gateway);
  const key = 'late-taint-idempotency-key';
  const token = gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  const result = await gateway.handle(
    call(3, 'send_report', action, {
      [META.idempotencyKey]: key,
      [META.approval]: token,
    }),
  );
  assert.equal(decision(result), 'DENY');
  assert.equal(f.fixture.dispatches.length, 0);
});
test('expiry during accepted reservation fails closed and keeps idempotency consumed', async () => {
  const durable = storeDouble();
  let time = 1700000000;
  const f = make({
    clock: () => time,
    store: {
      async reserve(row) {
        const result = await durable.reserve(row);
        if (result.accepted) time = row.expiresAt;
        return result;
      },
    },
  });
  await ready(f.gateway);
  const key = 'late-expiry-idempotency-key';
  const token = f.gateway.issueApproval(
    { name: 'send_report', arguments: action, idempotencyKey: key },
    { ttl: 1 },
  );
  const meta = { [META.idempotencyKey]: key, [META.approval]: token };
  const denied = await f.gateway.handle(call(3, 'send_report', action, meta));
  assert.equal(decision(denied), 'DENY');
  assert.match(reason(denied), /expired before dispatch; reservation consumed/);
  assert.equal(durable.rows.length, 1);
  assert.equal(f.fixture.dispatches.length, 0);
  // Even a fresh approval cannot reopen an already-reserved request key.
  const renewed = f.gateway.issueApproval({
    name: 'send_report',
    arguments: action,
    idempotencyKey: key,
  });
  const replay = await f.gateway.handle(
    call(4, 'send_report', action, {
      ...meta,
      [META.approval]: renewed,
    }),
  );
  assert.equal(decision(replay), 'DENY');
  assert.match(reason(replay), /IDEMPOTENCY_REPLAY/);
  assert.equal(durable.rows.length, 1);
  assert.equal(f.fixture.dispatches.length, 0);
});
test('structured output validates against a pinned output schema, not arbitrary metadata', async () => {
  const fixture = createFixtureMcpUpstream();
  const pin = structuredClone(DEFAULT_POLICIES.catalog_lookup);
  pin.definition.outputSchema = {
    type: 'object',
    properties: { count: { type: 'integer' } },
    required: ['count'],
    additionalProperties: false,
  };
  const { gateway } = make({
    identity: { ...identity, allowedTools: ['catalog_lookup'] },
    policies: { catalog_lookup: pin },
    upstream: async (m) => {
      const result = await fixture.handle(m);
      if (m.method === 'tools/list') return { ...result, result: { tools: [pin.definition] } };
      if (m.method === 'tools/call') result.result.structuredContent = { count: 'wrong type' };
      return result;
    },
  });
  await ready(gateway);
  const result = await gateway.handle(call(3, 'catalog_lookup', read));
  assert.equal(result.error.data.outcome, 'UNKNOWN_OR_REJECTED');
});
