import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer as probePort } from 'node:net';
import { request as httpRequest } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import {
  createMockGuestStore,
  createHostedGuestPool,
  verifyMockGuestRole,
} from '../apps/mock-guest-store.mjs';
import { createMockGuestServer } from '../apps/mock-guest-http.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';
const url = process.env.MOCK_GUEST_TEST_URL,
  adminUrl = process.env.ARTIFACT_GATEWAY_TEST_ADMIN_URL;
for (const u of [url, adminUrl])
  if (!u || new URL(u).hostname !== '127.0.0.1') throw Error('Disposable local only');
const secret = () => randomBytes(32).toString('base64url');
const id = () => randomBytes(32).toString('hex');

test('mock guest local HTTP + scoped native DB', async (t) => {
  const pool = new Pool({ connectionString: url, max: 8 }),
    admin = new Pool({ connectionString: adminUrl });
  assert.equal(await verifyMockGuestRole(pool), true);
  await assert.rejects(verifyMockGuestRole(admin), /scope rejected/);
  const store = createMockGuestStore(pool),
    signer = createEphemeralReceiptSigner();
  const probe = probePort();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  let delayAdmissions = false,
    offlineAdmission = false;
  const httpStore = {
    ...store,
    async admit(...args) {
      if (offlineAdmission) return 'UNAVAILABLE';
      if (delayAdmissions) await new Promise((resolve) => setTimeout(resolve, 150));
      return store.admit(...args);
    },
  };
  const server = createMockGuestServer({
    origin,
    store: httpStore,
    signer,
    approvalSecret: secret(),
    cookieSecret: secret(),
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const explicitHostRequest = (path, method, headers, payload = '') =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        endpoint + path,
        {
          method,
          headers: {
            ...headers,
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          res.resume();
          res.once('end', () => resolve(res.statusCode));
        },
      );
      req.once('error', reject);
      req.end(payload);
    });
  const session = async () => {
    const response = await fetch(endpoint + '/guest');
    assert.equal(response.status, 200);
    const set = response.headers.get('set-cookie');
    assert.match(set, /HttpOnly; Secure; SameSite=Strict/);
    assert.match(await response.text(), /no real human sign-off or external action/);
    return set.split(';')[0];
  };
  const post = (cookie, payload, other = {}) =>
    fetch(endpoint + '/guest/run', {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: cookie,
        'Content-Type': 'application/json',
        ...other,
      },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  try {
    await t.test(
      'no raw public MCP or approval endpoint; hostile request shape refused',
      async () => {
        const c = await session();
        const wrongHost = { Host: 'wrong.example', 'X-Forwarded-Host': new URL(origin).host };
        assert.equal(await explicitHostRequest('/guest', 'GET', wrongHost), 421);
        assert.equal(
          await explicitHostRequest(
            '/guest/run',
            'POST',
            { ...wrongHost, Origin: origin, Cookie: c, 'Content-Type': 'application/json' },
            JSON.stringify({ scenario: 'inventory' }),
          ),
          421,
        );
        assert.equal(
          (
            await post(
              c,
              { scenario: 'inventory' },
              {
                Origin: 'https://foreign.example',
                'X-Forwarded-Proto': 'https',
                Forwarded: 'host=' + new URL(origin).host,
              },
            )
          ).status,
          403,
        );
        for (const path of ['/mcp', '/approval', '/guest/audit', '/guest/run']) {
          assert.equal((await fetch(endpoint + path)).status, 404);
        }
        assert.equal((await post('', { scenario: 'inventory' })).status, 401);
        assert.equal(
          (await post(c, { scenario: 'inventory' }, { Origin: 'https://foreign.example' }))
            .status,
          403,
        );
        for (const invalid of [
          { scenario: 'other' },
          { scenario: 'inventory', destination: 'else' },
          '{"scenario":"inventory","scenario":"quality"}',
          'x'.repeat(257),
        ]) {
          assert.equal((await post(c, invalid)).status, 400);
        }
        assert.equal((await post(c + 'x', { scenario: 'inventory' })).status, 401);
        const count = await admin.query(
          'SELECT count(*)::int AS n FROM mock_guest_private.runs',
        );
        assert.equal(count.rows[0].n, 0);
      },
    );
    await t.test(
      'ordinary two guest sessions, fixed approval and rejection, signed mock result',
      async () => {
        const a = await session(),
          b = await session();
        assert.notEqual(a, b);
        const response = await post(a, { scenario: 'inventory' });
        assert.equal(response.status, 200);
        const actual = await response.json();
        assert.equal(actual.state, 'VERIFIED');
        assert.equal(actual.mockActions, 1);
        assert.deepEqual(actual.proposal, {
          destination: 'internal-mock-review',
          payload: { available: true, units: 17 },
        });
        assert.equal((await verifyReceipt(actual.receipt, signer.publicKey())).verified, true);
        const replay = await post(a, { scenario: 'inventory' });
        assert.equal(replay.status, 409);
        assert.equal((await replay.json()).status, 'REPLAY');
        const other = await post(b, { scenario: 'inventory' });
        assert.equal(other.status, 200);
        assert.equal((await other.json()).mockActions, 1);
        const rejection = await post(a, { scenario: 'quality' });
        assert.equal(rejection.status, 200);
        const denied = await rejection.json();
        assert.equal(denied.state, 'ABORTED');
        assert.equal(denied.mockActions, 0);
        assert.equal(denied.receipt, undefined);
        assert.equal((await post(a, { scenario: 'quality' })).status, 409);
        const runs = await admin.query(
          'SELECT guest_id,workflow_id,scenario FROM mock_guest_private.runs',
        );
        assert.equal(runs.rowCount, 3);
        const two = runs.rows.filter((x) => x.scenario === 'inventory');
        assert.notEqual(two[0].guest_id, two[1].guest_id);
        assert.notEqual(two[0].workflow_id, two[1].workflow_id);
        const wrong = store.scope(two[1].guest_id, two[0].workflow_id);
        assert.deepEqual(await wrong.journal.read(two[0].workflow_id), []);
        await assert.rejects(wrong.journal.append({ workflowId: two[0].workflow_id, seq: 0 }));
        const reserve = await wrong.store.reserve({
          tenant: 'mock_guest',
          actor: two[1].guest_id,
          idempotencyKey: two[0].workflow_id + '-commit',
          requestHash: id(),
          nonce: id(),
          expiresAt: Math.floor(Date.now() / 1000) + 10,
        });
        assert.equal(reserve.accepted, false);
      },
    );
    await t.test(
      'runtime cannot directly read journal or gateway reservation table',
      async () => {
        for (const table of [
          'mock_guest_private.events',
          'mock_guest_private.runs',
          'mock_guest_private.days',
          'mock_guest_private.budget',
          'agent_gateway_private.reservations',
          'mock_workflow_audit.events',
        ]) {
          await assert.rejects(pool.query('SELECT * FROM ' + table), /permission denied/);
        }
        await assert.rejects(
          pool.query('DELETE FROM mock_guest_private.events'),
          /permission denied/,
        );
      },
    );
    await t.test(
      'startup role audit rejects direct table, unexpected functions and role admin grants',
      async () => {
        for (const table of [
          'mock_guest_private.days',
          'mock_guest_private.budget',
          'agent_gateway_private.reservations',
          'mock_workflow_audit.events',
        ]) {
          await admin.query('GRANT SELECT ON ' + table + ' TO mock_guest_test');
          try {
            await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
          } finally {
            await admin.query('REVOKE SELECT ON ' + table + ' FROM mock_guest_test');
          }
        }
        await admin.query(
          'GRANT SELECT(digest) ON mock_guest_private.events TO mock_guest_test',
        );
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query(
            'REVOKE SELECT(digest) ON mock_guest_private.events FROM mock_guest_test',
          );
        }
        await admin.query(
          "CREATE FUNCTION mock_guest_private.unexpected_check() RETURNS integer LANGUAGE sql AS 'SELECT 1'",
        );
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query('DROP FUNCTION mock_guest_private.unexpected_check()');
        }
        await admin.query(
          'GRANT EXECUTE ON FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint) ' +
            'TO mock_guest_test',
        );
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query(
            'REVOKE EXECUTE ON FUNCTION agent_gateway_private.reserve_action(text,text,text,text,text,bigint) ' +
              'FROM mock_guest_test',
          );
        }
        await admin.query(
          'REVOKE EXECUTE ON FUNCTION mock_guest_private.read_events(text,text) FROM mock_guest_runtime',
        );
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query(
            'GRANT EXECUTE ON FUNCTION mock_guest_private.read_events(text,text) TO mock_guest_runtime',
          );
        }
        await admin.query('GRANT mock_guest_runtime TO mock_guest_test WITH ADMIN OPTION');
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query('REVOKE ADMIN OPTION FOR mock_guest_runtime FROM mock_guest_test');
        }
        await admin.query('GRANT pg_read_all_data TO mock_guest_test');
        try {
          await assert.rejects(verifyMockGuestRole(pool), /scope rejected/);
        } finally {
          await admin.query('REVOKE pg_read_all_data FROM mock_guest_test');
        }
        assert.equal(await verifyMockGuestRole(pool), true);
      },
    );
    await t.test(
      'ordinary Chromium user flow with HttpOnly cookie and no credential in script',
      async () => {
        const chromium = process.env.AGENT_GATEWAY_TEST_CHROMIUM;
        if (!chromium) throw Error('Chromium required for this browser test');
        const result = await promisify(execFile)(
          'python',
          ['tests/mock-guest-browser.py', endpoint, chromium],
          { timeout: 20000 },
        );
        assert.match(result.stdout, /BROWSER_PASS/);
        console.log(result.stdout.trim());
      },
    );
    await t.test('four concurrent workflows bound and extra requests refused', async () => {
      const guests = await Promise.all(Array.from({ length: 6 }, () => session()));
      delayAdmissions = true;
      try {
        const responses = await Promise.all(
          guests.map((c) => post(c, { scenario: 'maintenance' })),
        );
        assert.equal(responses.filter((r) => r.status === 200).length, 4);
        assert.equal(responses.filter((r) => r.status === 429).length, 2);
      } finally {
        delayAdmissions = false;
      }
    });
    await t.test(
      'unavailable admission stays explicit; no DB run or mock effect',
      async () => {
        const before = await admin.query(
          'SELECT count(*)::int AS n FROM mock_guest_private.runs',
        );
        offlineAdmission = true;
        try {
          const response = await post(await session(), { scenario: 'inventory' });
          assert.equal(response.status, 503);
          assert.equal((await response.json()).status, 'UNAVAILABLE');
        } finally {
          offlineAdmission = false;
        }
        const after = await admin.query(
          'SELECT count(*)::int AS n FROM mock_guest_private.runs',
        );
        assert.equal(after.rows[0].n, before.rows[0].n);
      },
    );
    await t.test(
      'global daily cap stored durably and cannot reset on process restart',
      async () => {
        const initial = await admin.query('SELECT n FROM mock_guest_private.days');
        const remaining = 100 - initial.rows[0].n;
        const candidates = Array.from({ length: remaining + 5 }, () => ({ g: id(), w: id() }));
        const outcomes = await Promise.all(
          candidates.map(({ g, w }) => store.admit(g, w, 'maintenance')),
        );
        assert.equal(outcomes.filter((x) => x === 'ADMITTED').length, remaining);
        assert.equal(outcomes.filter((x) => x === 'LIMIT').length, 5);
        assert.equal(await createMockGuestStore(pool).admit(id(), id(), 'inventory'), 'LIMIT');
        assert.equal((await post(await session(), { scenario: 'inventory' })).status, 429);
      },
    );
    await t.test(
      'retained lifetime budget denies further admissions but preserves replay rows',
      async () => {
        const before = await admin.query(
          'SELECT count(*)::int AS n FROM mock_guest_private.runs',
        );
        const old = await admin.query(
          'SELECT guest_id,workflow_id,scenario FROM mock_guest_private.runs LIMIT 1',
        );
        await admin.query('UPDATE mock_guest_private.budget SET n=1000 WHERE singleton=true');
        assert.equal(await store.admit(id(), id(), 'inventory'), 'RETAINED_LIMIT');
        const r = old.rows[0];
        assert.equal(await store.admit(r.guest_id, r.workflow_id, r.scenario), 'REPLAY');
        assert.equal(
          (await admin.query('SELECT count(*)::int AS n FROM mock_guest_private.runs')).rows[0]
            .n,
          before.rows[0].n,
        );
        await assert.rejects(
          pool.query('DELETE FROM mock_guest_private.budget'),
          /permission denied/,
        );
      },
    );
    await t.test(
      'nonloopback TLS adapter rejects unverified config without connecting',
      () => {
        assert.throws(() => createHostedGuestPool('postgres://user:pass@localhost/db', 'CA'));
        assert.throws(() =>
          createHostedGuestPool(
            'postgres://user:pass@remote.example/db?sslmode=disable',
            'CA',
          ),
        );
        assert.throws(() =>
          createHostedGuestPool('postgres://user:pass@remote.example/db', ''),
        );
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await admin.end();
  }
});
