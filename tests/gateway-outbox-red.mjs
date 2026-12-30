import assert from 'node:assert/strict';
import pg from 'pg';
import {
  createAgentGateway,
  DEFAULT_POLICIES,
  META,
  MCP_VERSION,
} from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
import { createReceiptSigner } from '../apps/agent-receipt.mjs';
import { generateKeyPairSync } from 'node:crypto';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
const client = new pg.Client({
  connectionString: process.env.GATEWAY_OUTBOX_TEST_RUNTIME_URL,
});
const admin = new pg.Client({ connectionString: process.env.GATEWAY_OUTBOX_TEST_ADMIN_URL });
for (const url of [
  process.env.GATEWAY_OUTBOX_TEST_RUNTIME_URL,
  process.env.GATEWAY_OUTBOX_TEST_ADMIN_URL,
]) {
  const parsed = new URL(url);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/gateway_outbox_test');
}
await client.connect();
await admin.connect();
try {
  const fixture = createFixtureMcpUpstream();
  const gateway = createAgentGateway({
    identity: {
      tenant: 'outbox-test',
      actor: 'stable-local-actor',
      allowedTools: Object.keys(DEFAULT_POLICIES),
      taints: [],
    },
    upstream: fixture.handle,
    store: createPostgresGatewayStore(client),
    signer: createReceiptSigner(generateKeyPairSync('ed25519').privateKey),
    approvalSecret: 'fixture-secret-no-production-usage-at-all',
  });
  await gateway.handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: MCP_VERSION,
      capabilities: {},
      clientInfo: { name: 'local fixture', version: '1' },
    },
  });
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const result = await gateway.handle({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'catalog_lookup',
      arguments: { url: 'https://catalog.example.com/v1/public/items' },
      _meta: { [META.idempotencyKey]: 'local-outbox-red-test' },
    },
  });
  assert.equal(result.result._meta[META.decision].decision, 'ALLOW');
  assert.equal(fixture.dispatches.length, 1);
  assert.ok(result.result._meta[META.receipt].signature);
  assert.equal(
    (await admin.query('SELECT count(*)::int AS n FROM agent_gateway_private.reservations'))
      .rows[0].n,
    1,
  );
  const relation = (
    await admin.query("SELECT to_regclass('agent_gateway_private.outcome_outbox')::text AS t")
  ).rows[0].t;
  assert.ok(
    relation,
    'Expected committed durable outcome outbox; baseline only persists reservation',
  );
} finally {
  await client.end();
  await admin.end();
}
