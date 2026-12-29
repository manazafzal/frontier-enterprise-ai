/** Actual local disposable database outage; no model, real target, or external action. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Pool } from 'pg';
import { createTypedMockGateway } from '../apps/artifact-provenance.mjs';
import { MCP_VERSION, META } from '../apps/agent-gateway.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';

const adminUrl = process.env.GATEWAY_OUTAGE_ADMIN_URL;
const runtimeUrl = process.env.GATEWAY_OUTAGE_RUNTIME_URL;
assert.ok(adminUrl && runtimeUrl, 'Run only via disposable shell runner');
const adminSpec = new URL(adminUrl),
  runtimeSpec = new URL(runtimeUrl);
for (const [url, user] of [
  [adminSpec, 'gateway_outage_admin'],
  [runtimeSpec, 'gateway_outage_backend'],
]) {
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.username, user);
  assert.equal(url.pathname, '/gateway_outage_test');
  assert.equal(url.password + url.search + url.hash, '');
  assert.ok(Number(url.port) >= 1024 && Number(url.port) <= 65535);
}
assert.equal(adminSpec.port, runtimeSpec.port);
const data = realpathSync(process.env.GATEWAY_OUTAGE_DATA);
const work = dirname(data);
assert.equal(basename(data), 'data');
assert.match(basename(work), /^gateway-outage\.[A-Za-z0-9]{8}$/);
assert.equal(statSync(work).mode & 0o077, 0);
const marker = process.env.GATEWAY_OUTAGE_MARKER;
assert.match(marker, /^[0-9a-f-]{36}$/);
assert.equal(readFileSync(join(work, 'disposable-marker'), 'utf8').trim(), marker);
assert.match(readFileSync(join(data, 'PG_VERSION'), 'utf8').trim(), /^\d+$/);
const ctl = process.env.GATEWAY_OUTAGE_CTL;
assert.ok(ctl && basename(ctl) === 'pg_ctl');
const port = adminSpec.port;
const log = join(work, 'postgres.log');
const control = (...args) =>
  execFileSync(ctl, ['-D', data, ...args], { encoding: 'utf8', timeout: 30000 });
const stop = () => control('-m', 'immediate', '-w', '-t', '20', 'stop');
const restart = () =>
  control('-l', log, '-o', `-k '' -p ${port} -h 127.0.0.1`, '-w', '-t', '20', 'start');
const identity = {
  tenant: 'outage_fixture',
  actor: 'mock_operator',
  allowedTools: ['read_mock_record', 'record_mock_action'],
  taints: [],
};
const capability = {
  capabilityId: 'inventory',
  recordId: 'FIXTURE',
  destination: 'internal-review',
  reviewerId: 'mock_reviewer',
  source: 'RAG',
  fields: { count: { type: 'integer', minimum: 0, maximum: 100 }, ready: { type: 'boolean' } },
  projection: ['count', 'ready'],
};
const signer = createEphemeralReceiptSigner();
const secret = randomBytes(32).toString('base64url');
const meta = (res) => res.result?._meta?.[META.decision];

test(
  'database unavailable: fail closed; same-cluster restart retains consumed reservations',
  { timeout: 60000 },
  async () => {
    let idlePoolErrors = 0,
      id = 0;
    const opts = { connectionTimeoutMillis: 1000, max: 2 };
    const admin = new Pool({ ...opts, connectionString: adminUrl });
    const runtime = new Pool({ ...opts, connectionString: runtimeUrl });
    for (const p of [admin, runtime])
      p.on('error', () => {
        idlePoolErrors++;
      });
    const store = createPostgresGatewayStore(runtime);
    const rows = async () =>
      (
        await admin.query(
          'SELECT idempotency_key,nonce FROM agent_gateway_private.reservations ' +
            'WHERE tenant=$1 AND actor=$2 ORDER BY idempotency_key',
          [identity.tenant, identity.actor],
        )
      ).rows;
    const create = (selectedStore = store) =>
      createTypedMockGateway({
        capability,
        record: { count: 17, ready: true },
        identity,
        store: selectedStore,
        signer,
        approvalSecret: secret,
      });
    const call = (g, name, args, key, handle, token) =>
      g.handle({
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
    async function read(g) {
      const init = await g.handle({
        jsonrpc: '2.0',
        id: ++id,
        method: 'initialize',
        params: {
          protocolVersion: MCP_VERSION,
          capabilities: {},
          clientInfo: { name: 'Outage fixture', version: '1' },
        },
      });
      assert.equal(init.result.protocolVersion, MCP_VERSION);
      await g.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
      const response = await call(
        g,
        'read_mock_record',
        { recordId: capability.recordId },
        randomUUID(),
      );
      assert.equal(meta(response).decision, 'ALLOW');
      return g.deriveArtifact(
        response.result._meta[META.artifact].handle,
        'PROJECT_DECLARED_FIELDS',
      );
    }
    function approve(g, derived, key) {
      const args = { destination: capability.destination, payload: derived.value };
      const token = g.issueApproval(
        {
          name: 'record_mock_action',
          arguments: args,
          idempotencyKey: key,
          artifactHandle: derived.handle,
        },
        { reviewerId: capability.reviewerId },
      );
      return () => call(g, 'record_mock_action', args, key, derived.handle, token);
    }
    async function allowed(response) {
      assert.equal(meta(response).decision, 'ALLOW');
      const result = await verifyReceipt(
        response.result._meta[META.receipt],
        signer.publicKey(),
      );
      assert.equal(result.verified, true);
      assert.equal(result.receipt.decision, 'ALLOW');
    }
    function denied(response, reason) {
      assert.equal(meta(response).decision, 'DENY');
      assert.equal(meta(response).dispatched, false);
      assert.match(meta(response).reason, reason);
      return meta(response).reason;
    }
    async function verifyDown() {
      assert.throws(() => control('status'));
      await assert.rejects(admin.query('SELECT 1'));
    }
    try {
      const check = await admin.query(
        "SELECT current_database() AS db,current_setting('data_directory') AS data",
      );
      assert.equal(check.rows[0].db, 'gateway_outage_test');
      assert.equal(realpathSync(check.rows[0].data), data);
      assert.deepEqual(await rows(), []);
      const original = create(),
        derived = await read(original);
      const usedKey = randomUUID(),
        outageKey = randomUUID(),
        blockedReadKey = randomUUID();
      const used = approve(original, derived, usedKey);
      const offline = approve(original, derived, outageKey);
      await allowed(await used());
      assert.equal(original.mockActions().length, 1);
      const before = await rows();
      assert.equal(before.length, 2);
      assert.ok(before.some((r) => r.idempotency_key === usedKey));
      stop();
      await verifyDown();
      const offlineReason = denied(await offline(), /STORE_UNAVAILABLE/);
      const offlineRead = await call(
        original,
        'read_mock_record',
        { recordId: capability.recordId },
        blockedReadKey,
      );
      const offlineReadReason = denied(offlineRead, /STORE_UNAVAILABLE/);
      assert.equal(original.mockActions().length, 1);
      restart();
      assert.deepEqual(await rows(), before);
      const replayReason = denied(await used(), /(?:IDEMPOTENCY_REPLAY|REPLAY)/);
      assert.equal(original.mockActions().length, 1);
      const recovered = create(),
        freshDerived = await read(recovered);
      const newSessionReason = denied(
        await approve(recovered, freshDerived, usedKey)(),
        /IDEMPOTENCY_CONFLICT/,
      );
      assert.equal(recovered.mockActions().length, 0);
      const freshKey = randomUUID(),
        fresh = approve(recovered, freshDerived, freshKey);
      await allowed(await fresh());
      const freshReplayReason = denied(await fresh(), /(?:IDEMPOTENCY_REPLAY|REPLAY)/);
      assert.equal(recovered.mockActions().length, 1);
      const after = await rows();
      assert.equal(after.length, 4);
      assert.equal(after.filter((r) => r.idempotency_key === usedKey).length, 1);
      assert.equal(after.filter((r) => r.idempotency_key === freshKey).length, 1);
      assert.ok(!after.some((r) => [outageKey, blockedReadKey].includes(r.idempotency_key)));

      // Real SQL acceptance; the adapter deliberately withholds acknowledgement after actual stop.
      const ambiguousKey = randomUUID();
      let withheld = false;
      const faultStore = {
        reserve: async (reservation) => {
          const result = await store.reserve(reservation);
          if (reservation.idempotencyKey === ambiguousKey && result.accepted) {
            withheld = true;
            stop();
            throw Error('Simulated lost acknowledgement after durable reservation');
          }
          return result;
        },
      };
      const ambiguous = create(faultStore),
        ambiguousDerived = await read(ambiguous);
      const ambig = approve(ambiguous, ambiguousDerived, ambiguousKey);
      const withheldReason = denied(await ambig(), /reservation unavailable/);
      assert.equal(withheld, true);
      await verifyDown();
      assert.equal(ambiguous.mockActions().length, 0);
      restart();
      const afterAmbiguous = await rows();
      assert.equal(afterAmbiguous.length, 6);
      assert.equal(afterAmbiguous.filter((r) => r.idempotency_key === ambiguousKey).length, 1);
      const ambiguousReplayReason = denied(await ambig(), /(?:IDEMPOTENCY_REPLAY|REPLAY)/);
      assert.equal(ambiguous.mockActions().length, 0);
      console.log(
        JSON.stringify({
          scope:
            'isolated fictional typed workflow; actual native PostgreSQL restart; no external effect',
          actualClusterStops: 2,
          sameClusterRestarts: 2,
          initialReservations: before.length,
          reservationsAfterFirstRecovery: after.length,
          downtimeMockEffects: 0,
          offlineReason,
          offlineReadReason,
          replayReason,
          newSessionReason,
          freshReplayReason,
          originalMockWrites: original.mockActions().length,
          recoveredMockWrites: recovered.mockActions().length,
          outageKeysUnreserved: true,
          signedAllowReceiptsVerified: 2,
          simulatedLostAcknowledgementAfterNativeCommit: true,
          withheldReason,
          ambiguousReplayReason,
          ambiguousReservationCount: 1,
          ambiguousMockEffects: 0,
          reservationsAfterSecondRecovery: afterAmbiguous.length,
          idlePoolErrors,
          noAutomaticRetry: true,
          realExactlyOnceProven: false,
        }),
      );
    } finally {
      await Promise.all([admin.end(), runtime.end()]);
    }
  },
);
