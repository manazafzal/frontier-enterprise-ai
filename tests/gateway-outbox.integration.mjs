import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import pg from 'pg';
import {
  createAgentGateway,
  DEFAULT_POLICIES,
  META,
  MCP_VERSION,
} from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
import { createReceiptSigner } from '../apps/agent-receipt.mjs';
import {
  createOutboxGatewayStore,
  createOutcomeSigner,
  createReceiptOutboxWorker,
  parseOutcomeReceipt,
  verifyOutcomeReceipt,
} from '../gateway-outbox-postgres.mjs';

function client(kind) {
  const url = process.env['GATEWAY_OUTBOX_TEST_' + kind + '_URL'],
    p = new URL(url);
  assert.equal(p.hostname, '127.0.0.1');
  assert.equal(p.pathname, '/gateway_outbox_test');
  return new pg.Client({ connectionString: url });
}
const id = (prefix) => prefix + '-' + randomUUID();
const tenant = 'synthetic-outbox-local',
  actor = 'stable-fixture-operator';
const operation = async (admin) => ({
  tenant,
  actor,
  idempotencyKey: id('fixture'),
  requestHash: 'a'.repeat(64),
  action: 'catalog_lookup',
  nonce: id('nonce'),
  expiresAt:
    Number(
      (await admin.query('SELECT floor(extract(epoch FROM clock_timestamp())) AS t')).rows[0]
        .t,
    ) + 90,
});
const keyPair = () => generateKeyPairSync('ed25519').privateKey;
const ps = 'fixture-only-secret-longer-than-thirty-two-bytes';
const verifyFinal = (x, s) => assert.ok(verifyOutcomeReceipt(x.receipt, s.publicHex));
const init = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: MCP_VERSION,
    capabilities: {},
    clientInfo: { name: 'local outbox fixture', version: '1' },
  },
};
const publicRead = {
  name: 'catalog_lookup',
  arguments: { url: 'https://catalog.example.com/v1/public/items' },
};
const otherRead = {
  name: 'read_catalog',
  arguments: {
    query: 'SELECT id, name FROM public_catalog WHERE id = $1',
    parameters: ['ITEM-001'],
  },
};
const makeGateway = async (store, wrap = (x) => x) => {
  const fixture = createFixtureMcpUpstream();
  const gateway = createAgentGateway({
    identity: { tenant, actor, allowedTools: Object.keys(DEFAULT_POLICIES), taints: [] },
    upstream: wrap(fixture.handle),
    store,
    signer: createReceiptSigner(keyPair()),
    approvalSecret: ps,
  });
  await gateway.handle(init);
  await gateway.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return { fixture, gateway };
};
async function crashClaim(privateKey) {
  const proc = spawn(
    process.execPath,
    [new URL('./gateway-outbox-crash-worker.mjs', import.meta.url).pathname],
    { stdio: ['pipe', 'pipe', 'pipe'], env: process.env },
  );
  let buffer = '',
    stderr = '';
  proc.stderr.on('data', (c) => {
    stderr += c;
  });
  const exited = once(proc, 'exit');
  proc.stdin.end(privateKey.export({ format: 'pem', type: 'pkcs8' }));
  try {
    const claim = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Child claim deadline')), 4000);
      const fail = () => {
        clearTimeout(timer);
        reject(Error('Crash fixture child stopped: ' + stderr.slice(0, 200)));
      };
      proc.once('error', fail);
      proc.once('exit', fail);
      proc.stdout.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.includes('\n')) {
          clearTimeout(timer);
          proc.removeListener('error', fail);
          proc.removeListener('exit', fail);
          try {
            resolve(JSON.parse(buffer.split('\n')[0]));
          } catch (error) {
            reject(error);
          }
        }
      });
    });
    proc.kill('SIGKILL');
    const [, signal] = await exited;
    assert.equal(signal, 'SIGKILL');
    return claim;
  } finally {
    if (!proc.killed) proc.kill('SIGKILL');
  }
}
const call = (g, key, p = publicRead) =>
  g.handle({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { ...p, _meta: { [META.idempotencyKey]: key } },
  });

test('actual PostgreSQL: additive outcome journal, fencing, replay and canonical issuance', async () => {
  const admin = client('ADMIN'),
    runtime = client('RUNTIME'),
    runtime2 = client('RUNTIME');
  const issuer1 = client('ISSUER'),
    issuer2 = client('ISSUER');
  const all = [admin, runtime, runtime2, issuer1, issuer2];
  await Promise.all(all.map((c) => c.connect()));
  const oldPrivate = keyPair(),
    a = createOutcomeSigner(oldPrivate),
    b = createOutcomeSigner(keyPair());
  const enroll = (s) =>
    admin.query(
      'INSERT INTO agent_gateway_private.outcome_keys(kid,public_hex) VALUES($1,$2)',
      [s.kid, s.publicHex],
    );
  const keys = new Map([
    [a.kid, a.publicHex],
    [b.kid, b.publicHex],
  ]);
  const store = createOutboxGatewayStore(runtime, { kid: a.kid, trustedKeys: keys });
  const worker = (c, name, signer = a) =>
    createReceiptOutboxWorker(c, { workerId: name, signer, leaseSeconds: 1 });
  const w1 = worker(issuer1, 'worker_one'),
    w2 = worker(issuer2, 'worker_two');
  const counts = async (op) =>
    (
      await admin.query(
        'SELECT count(*)::int AS n FROM agent_gateway_private.outcome_outbox ' +
          'WHERE tenant=$1 AND actor=$2 AND idempotency_key=$3',
        [op.tenant, op.actor, op.idempotencyKey],
      )
    ).rows[0].n;
  const drained = async (w) => {
    while ((await w.pumpOne()) === 'FINALIZED') {
      /* drain committed fixture rows */
    }
  };
  try {
    console.log('POSTGRESQL', (await admin.query('SELECT version() AS v')).rows[0].v);
    await enroll(a);
    await enroll(b);
    // Role separation is enforced by PostgreSQL, not a mock.
    await assert.rejects(
      runtime.query('SELECT * FROM agent_gateway_private.outcome_outbox'),
      /permission denied/,
    );
    await assert.rejects(
      issuer1.query(
        "SELECT agent_gateway_private.reserve_action('a','b','abcdefgh','a',NULL,NULL)",
      ),
      /permission denied/,
    );
    await assert.rejects(
      runtime.query("SELECT agent_gateway_private.claim_receipt('bad','worker',1)"),
      /permission denied/,
    );
    console.log('PASS role separation');

    const rolled = await operation(admin);
    await runtime.query('BEGIN');
    assert.equal((await store.reserve(rolled)).accepted, true);
    assert.equal(await store.recordOutcome(rolled, 'WITHHELD'), 'PENDING');
    assert.equal(
      await w1.claim(),
      null,
      'uncommitted pending row invisible to independent issuer',
    );
    await runtime.query('ROLLBACK');
    assert.equal(await counts(rolled), 0);
    assert.equal((await store.readOutcome(rolled)).status, 'MISSING');
    console.log('PASS rollback invisible to issuer; no receipt and no persisted outcome');

    const fixtureKey = id('real-gateway');
    const first = await makeGateway(store);
    const res = await call(first.gateway, fixtureKey);
    assert.equal(res.result._meta[META.decision].decision, 'ALLOW');
    assert.deepEqual(res.result._meta[META.outcome], { status: 'PENDING' });
    assert.equal(res.result._meta[META.receipt], undefined);
    assert.equal(first.fixture.dispatches.length, 1);
    const op = {
      tenant,
      actor,
      idempotencyKey: fixtureKey,
      requestHash: (
        await admin.query(
          'SELECT request_hash FROM agent_gateway_private.outcome_operations ' +
            'WHERE tenant=$1 AND actor=$2 AND idempotency_key=$3',
          [tenant, actor, fixtureKey],
        )
      ).rows[0].request_hash,
    };
    // Simulate death after commit but before receipt emission: recreate key and worker.
    const recoveredSigner = createOutcomeSigner(
      oldPrivate.export({ format: 'pem', type: 'pkcs8' }),
    );
    const claim = await crashClaim(oldPrivate);
    assert.equal(claim.idempotencyKey, fixtureKey);
    assert.equal((await store.readOutcome(op)).status, 'PENDING');
    await admin.query('SELECT pg_sleep(1.15)');
    const fresh = await w2.claim();
    assert.equal(fresh.idempotencyKey, fixtureKey);
    assert.ok(BigInt(fresh.fence) > BigInt(claim.fence));
    assert.equal(
      await worker(issuer1, 'crashed_signer', recoveredSigner).finalize(claim),
      false,
    );
    assert.equal(await w2.finalize(fresh), true);
    assert.equal(await w2.finalize(fresh), false);
    assert.equal(await counts(op), 1);
    const finals = await store.readOutcome(op);
    verifyFinal(finals, a);
    assert.equal(parseOutcomeReceipt(finals.receipt.payload).outcome, 'RESULT_RECORDED');
    assert.equal(
      verifyOutcomeReceipt(
        { ...finals.receipt, payload: finals.receipt.payload + ' ' },
        a.publicHex,
      ),
      false,
    );
    assert.throws(() =>
      parseOutcomeReceipt(finals.receipt.payload.replace('{"action":', '{"v":2,"action":')),
    );
    console.log(
      'PASS real SIGKILL after committed claim; fence takeover; stale finalizer denied; exact canonical signature',
    );

    // Same identity/key/digest returns signed stored receipt only, not a cached
    // sensitivity-bearing tool result and not another authorization to execute.
    const restarted = await makeGateway(
      createOutboxGatewayStore(runtime2, { kid: a.kid, trustedKeys: keys }),
    );
    const rebound = await call(restarted.gateway, fixtureKey);
    assert.equal(rebound.result._meta[META.decision].dispatched, false);
    assert.deepEqual(rebound.result._meta[META.outcome], finals);
    assert.equal(restarted.fixture.dispatches.length, 0);
    const different = await makeGateway(store);
    const conflict = await call(different.gateway, fixtureKey, otherRead);
    assert.equal(conflict.result._meta[META.outcome].status, 'IDEMPOTENCY_CONFLICT');
    assert.equal(different.fixture.dispatches.length, 0);
    console.log(
      'PASS same-scope receipt replay, conflicting digest denied, no synthetic re-execution',
    );

    // Persistent ambiguity is not reset, and no worker can re-dispatch.
    const uncertain = await operation(admin);
    assert.ok((await store.reserve(uncertain)).accepted);
    assert.equal((await store.readOutcome(uncertain)).status, 'RECONCILING');
    assert.equal((await store.reserve(uncertain)).reason, 'IDEMPOTENCY_REPLAY');
    assert.equal(await w1.claim(), null);
    // Explicit operator-classified unknown, not automatic inference from age.
    assert.equal(await store.recordOutcome(uncertain, 'OUTCOME_UNKNOWN'), 'PENDING');
    const claims = await Promise.all([w1.claim(), w2.claim()]);
    assert.equal(claims.filter(Boolean).length, 1);
    const winner = claims[0] ? w1 : w2,
      c = claims.find(Boolean);
    assert.equal(await winner.finalize(c), true);
    assert.equal(await counts(uncertain), 1);
    const unknown = await store.readOutcome(uncertain);
    verifyFinal(unknown, a);
    assert.equal(parseOutcomeReceipt(unknown.receipt.payload).outcome, 'OUTCOME_UNKNOWN');
    assert.equal(parseOutcomeReceipt(unknown.receipt.payload).resultHash, null);
    await assert.rejects(
      store.recordOutcome(uncertain, 'RESULT_RECORDED', 'b'.repeat(64)),
      /not committed/,
    );
    console.log(
      'PASS unknown effect remains burned; explicit UNKNOWN receipt; one concurrent claimer',
    );

    // Actual failure after synthetic dispatch records uncertainty, never retries.
    const k = id('upstream-failure');
    const failed = await makeGateway(store, (handle) => async (req) => {
      const response = await handle(req);
      if (req.method === 'tools/call')
        throw Error('synthetic process failure after local observation');
      return response;
    });
    const error = await call(failed.gateway, k);
    assert.equal(error.error.data.outcome, 'UNKNOWN_OR_REJECTED');
    assert.equal(error.error.data.receipt, undefined);
    assert.equal(error.error.data.journal.status, 'PENDING');
    assert.equal(failed.fixture.dispatches.length, 1);
    const again = await makeGateway(store);
    const retry = await call(again.gateway, k);
    assert.equal(retry.result._meta[META.outcome].status, 'PENDING');
    assert.equal(again.fixture.dispatches.length, 0);
    await drained(w1);
    console.log(
      'PASS simulated late upstream failure records unknown and does not dispatch again',
    );

    // Independent seeded state oracle: compare tracked expectation vs native ledger
    // after every step, including atomic rollback and contradictory terminal events.
    let state = 0x5eed;
    const rng = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state;
    };
    const expected = new Map();
    let seedRolled = 0,
      seedFinal = 0,
      seedUnknown = 0;
    for (let i = 0; i < 24; i++) {
      const item = {
        ...(await operation(admin)),
        idempotencyKey: 'oracle-v1-' + String(i).padStart(3, '0'),
      };
      const mode = rng() % 3;
      if (mode === 0) {
        await runtime.query('BEGIN');
        assert.ok((await store.reserve(item)).accepted);
        assert.equal(await store.recordOutcome(item, 'WITHHELD'), 'PENDING');
        await runtime.query('ROLLBACK');
        expected.set(item.idempotencyKey, { status: 'MISSING', rows: 0 });
        seedRolled++;
      } else {
        assert.ok((await store.reserve(item)).accepted);
        assert.equal((await store.readOutcome(item)).status, 'RECONCILING');
        const outcome = mode === 1 ? 'RESULT_RECORDED' : 'OUTCOME_UNKNOWN';
        const resultHash = mode === 1 ? 'c'.repeat(64) : null;
        assert.equal(await store.recordOutcome(item, outcome, resultHash), 'PENDING');
        assert.equal(await store.recordOutcome(item, outcome, resultHash), 'PENDING');
        assert.equal((await store.reserve(item)).reason, 'IDEMPOTENCY_REPLAY');
        // Two independent DB connections with same worker identity race to
        // finalize the same committed lease; one durable signature wins.
        const sharedA = worker(issuer1, 'oracle_worker'),
          sharedB = worker(issuer2, 'oracle_worker');
        const lease = await sharedA.claim();
        assert.equal(lease.idempotencyKey, item.idempotencyKey);
        const result = await Promise.all([sharedA.finalize(lease), sharedB.finalize(lease)]);
        assert.equal(result.filter(Boolean).length, 1);
        assert.equal(await store.recordOutcome(item, outcome, resultHash), 'FINAL');
        expected.set(item.idempotencyKey, { status: 'FINAL', rows: 1, outcome, resultHash });
        seedFinal++;
        if (mode === 2) seedUnknown++;
      }
      const e = expected.get(item.idempotencyKey),
        observed = await store.readOutcome(item);
      assert.equal(observed.status, e.status);
      assert.equal(await counts(item), e.rows);
      if (e.status === 'FINAL') {
        verifyFinal(observed, a);
        const p = parseOutcomeReceipt(observed.receipt.payload);
        assert.equal(p.outcome, e.outcome);
        assert.equal(p.resultHash, e.resultHash);
      }
    }
    const oracleRows = (
      await admin.query(
        'SELECT idempotency_key,outcome,result_hash,signature FROM agent_gateway_private.outcome_outbox ' +
          "WHERE idempotency_key LIKE 'oracle-v1-%'",
      )
    ).rows;
    assert.equal(oracleRows.length, seedFinal);
    for (const row of oracleRows) {
      const e = expected.get(row.idempotency_key);
      assert.equal(row.outcome, e.outcome);
      assert.equal(row.result_hash, e.resultHash);
      assert.ok(row.signature);
    }
    console.log(
      'PASS seeded independent oracle',
      JSON.stringify({
        seed: '0x5eed',
        cases: 24,
        rolledBack: seedRolled,
        final: seedFinal,
        unknown: seedUnknown,
        duplicateFinalizationWins: seedFinal,
      }),
    );

    // Rotation: old key retired, but a previously authorized pending event may be
    // issued by the matching old key. Revocation denies new issuance altogether.
    const old = await operation(admin);
    assert.ok((await store.reserve(old)).accepted);
    await store.recordOutcome(old, 'WITHHELD');
    await admin.query(
      'UPDATE agent_gateway_private.outcome_keys SET retired_at=clock_timestamp() WHERE kid=$1',
      [a.kid],
    );
    const freshOp = await operation(admin);
    assert.equal((await store.reserve(freshOp)).reason, 'KEY_UNAVAILABLE');
    assert.equal(await w1.pumpOne(), 'FINALIZED');
    verifyFinal(await store.readOutcome(old), a);
    const newStore = createOutboxGatewayStore(runtime, { kid: b.kid, trustedKeys: keys });
    assert.ok((await newStore.reserve(freshOp)).accepted);
    await newStore.recordOutcome(freshOp, 'WITHHELD');
    const newWorker = worker(issuer2, 'replacement', b),
      pending = await newWorker.claim();
    await admin.query(
      'UPDATE agent_gateway_private.outcome_keys SET revoked_at=clock_timestamp() WHERE kid=$1',
      [b.kid],
    );
    assert.equal(await newWorker.finalize(pending), false);
    assert.equal((await newStore.readOutcome(freshOp)).status, 'KEY_REVOKED');
    assert.equal(await newWorker.claim(), null);
    console.log('PASS retired-key drain/new-key rotation; revoked key denied finalization');

    const finalRows = (
      await admin.query(
        'SELECT count(*)::int AS n FROM agent_gateway_private.outcome_outbox WHERE signature IS NOT NULL',
      )
    ).rows[0].n;
    assert.ok(finalRows >= 4);
    console.log('FINALIZED_RECEIPTS', finalRows);
  } finally {
    await Promise.all(all.map((c) => c.end()));
  }
});
