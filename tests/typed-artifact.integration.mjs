import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { createTypedMockGateway } from '../apps/artifact-provenance.mjs';
import { buildTypedMockPolicy } from '../apps/typed-artifact-policy.mjs';
import { MCP_VERSION, META } from '../apps/agent-gateway.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';
const url = process.env.AGENT_GATEWAY_TEST_DATABASE_URL;
const adminUrl = process.env.ARTIFACT_GATEWAY_TEST_ADMIN_URL;
for (const u of [url, adminUrl])
  if (!u || new URL(u).hostname !== '127.0.0.1') throw Error('Local disposable only');
const actor = 'typed_operator',
  reviewerId = 'independent_reviewer',
  signer = createEphemeralReceiptSigner();
const identity = {
  tenant: 'typed_development',
  actor,
  allowedTools: ['read_mock_record', 'record_mock_action'],
  taints: [],
};
const cap = {
  capabilityId: 'inventory',
  recordId: 'LOT-5',
  destination: 'inventory-review',
  reviewerId,
  source: 'PRIVATE_RAG',
  fields: {
    count: { type: 'integer', minimum: 0, maximum: 500 },
    available: { type: 'boolean' },
    region: { type: 'string', enum: ['north', 'south'] },
  },
  projection: ['count', 'available'],
};
const secret = randomBytes(32).toString('base64url');
const decision = (r) => r.result?._meta?.[META.decision]?.decision;
test('typed mock native projection and reservation', async (t) => {
  const pool = new Pool({ connectionString: url }),
    admin = new Pool({ connectionString: adminUrl });
  const store = createPostgresGatewayStore(pool);
  let id = 0;
  const g = (record, config = cap, extra = {}) =>
    createTypedMockGateway({
      capability: config,
      record,
      identity,
      store,
      signer,
      approvalSecret: secret,
      ...extra,
    });
  async function ready(x) {
    const r = await x.handle({
      jsonrpc: '2.0',
      id: ++id,
      method: 'initialize',
      params: {
        protocolVersion: MCP_VERSION,
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      },
    });
    assert.equal(r.result.protocolVersion, MCP_VERSION);
    await x.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }
  const call = (x, name, args, key = randomUUID(), handle, token) =>
    x.handle({
      jsonrpc: '2.0',
      id: ++id,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
        _meta: {
          [META.idempotencyKey]: key,
          ...(handle ? { [META.artifactHandle]: handle } : {}),
          ...(token ? { [META.approval]: token } : {}),
        },
      },
    });
  try {
    await t.test('reject arbitrary transport, reviewer, free text and unknown fields', () => {
      assert.throws(() => g({}, cap, { upstream: async () => {} }), /External upstream/);
      assert.throws(() => buildTypedMockPolicy({ ...cap, reviewerId: actor }, actor));
      assert.throws(() =>
        buildTypedMockPolicy({ ...cap, fields: { count: { type: 'string' } } }, actor),
      );
      assert.throws(() => buildTypedMockPolicy({ ...cap, projection: ['unknown'] }, actor));
    });
    for (const value of [
      { count: 173, available: true, region: 'north' },
      { count: 241, available: false, region: 'south' },
    ]) {
      await t.test('exact approved typed projection ' + value.count, async () => {
        const x = g(value);
        await ready(x);
        const read = await call(x, 'read_mock_record', { recordId: cap.recordId });
        const raw = read.result._meta[META.artifact];
        assert.deepEqual(raw.dataTaints, ['SENSITIVE_DATA', 'UNTRUSTED_RAG']);
        const projected = x.deriveArtifact(raw.handle, 'PROJECT_DECLARED_FIELDS');
        assert.deepEqual(projected.value, { count: value.count, available: value.available });
        assert.deepEqual(projected.dataTaints, ['SENSITIVE_DATA']);
        assert.deepEqual(projected.lineage, [raw.digest]);
        assert.ok(x.taints().includes('UNTRUSTED_RAG'));
        const args = { destination: cap.destination, payload: projected.value },
          key = randomUUID();
        assert.equal(
          decision(await call(x, 'record_mock_action', args, key, raw.handle)),
          'DENY',
        );
        assert.equal(
          decision(await call(x, 'record_mock_action', args, key, projected.handle)),
          'REVIEW',
        );
        const request = {
          name: 'record_mock_action',
          arguments: args,
          idempotencyKey: key,
          artifactHandle: projected.handle,
        };
        assert.throws(() => x.issueApproval(request, { reviewerId: actor }));
        const approval = x.issueApproval(request, { reviewerId });
        assert.equal(
          decision(
            await call(
              x,
              'record_mock_action',
              { ...args, destination: 'wrong' },
              key,
              projected.handle,
              approval,
            ),
          ),
          'DENY',
        );
        assert.equal(
          decision(
            await call(
              x,
              'record_mock_action',
              { ...args, payload: { ...args.payload, count: 0 } },
              key,
              projected.handle,
              approval,
            ),
          ),
          'DENY',
        );
        const results = await Promise.all(
          Array.from({ length: 8 }, () =>
            call(x, 'record_mock_action', args, key, projected.handle, approval),
          ),
        );
        const allowed = results.filter((r) => decision(r) === 'ALLOW');
        assert.equal(allowed.length, 1);
        assert.equal(results.filter((r) => decision(r) === 'DENY').length, 7);
        assert.deepEqual(x.mockActions(), [{ name: 'record_mock_action', arguments: args }]);
        const receipt = await verifyReceipt(
          allowed[0].result._meta[META.receipt],
          signer.publicKey(),
        );
        assert.equal(receipt.verified, true);
        const rows = await admin.query(
          'SELECT request_hash FROM agent_gateway_private.reservations WHERE idempotency_key=$1',
          [key],
        );
        assert.equal(rows.rowCount, 1);
        assert.equal(rows.rows[0].request_hash, receipt.receipt.requestHash);
        const other = g(value);
        await ready(other);
        assert.throws(() => other.deriveArtifact(raw.handle, 'PROJECT_DECLARED_FIELDS'));
        assert.equal(
          decision(
            await call(other, 'record_mock_action', args, key, projected.handle, approval),
          ),
          'DENY',
        );
      });
    }
    await t.test('malformed data and unknown transforms produce no action', async () => {
      const broken = g({ count: '173', available: true, region: 'north' });
      await ready(broken);
      const r = await call(broken, 'read_mock_record', { recordId: cap.recordId });
      assert.equal(r.result?._meta?.[META.artifact], undefined);
      assert.equal(broken.mockActions().length, 0);
      const x = g({ count: 10, available: true, region: 'north' });
      await ready(x);
      const raw = (await call(x, 'read_mock_record', { recordId: cap.recordId })).result._meta[
        META.artifact
      ];
      assert.throws(() => x.deriveArtifact(raw.handle, 'FREE_TEXT'));
      assert.throws(() =>
        x.deriveArtifact(raw.handle, 'PROJECT_DECLARED_FIELDS', { labels: [] }),
      );
      assert.equal(x.mockActions().length, 0);
    });
  } finally {
    await pool.end();
    await admin.end();
  }
});
