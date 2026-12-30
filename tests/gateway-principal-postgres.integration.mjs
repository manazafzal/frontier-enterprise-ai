// Local disposable PostgreSQL and synthetic upstream. Never a hosted target.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startAgentGatewayHttp } from '../gateway-http.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { META, MCP_VERSION } from '../apps/agent-gateway.mjs';

function localUrl(value, user) {
  const url = new URL(value);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/gateway_principal_test');
  assert.equal(url.username, user);
  assert.equal(url.password + url.search + url.hash, '');
  return value;
}
const status = (r) => r._meta?.[META.decision]?.decision;
const report = { destination: 'internal-audit@example.com', reportId: 'R-001' };
const secret = () => randomBytes(32).toString('base64url');

test('authenticated principal continuity and isolation on an actual local PostgreSQL ledger',
  { timeout: 30000 }, async () => {
    const admin = new Pool({ connectionString: localUrl(process.env.PRINCIPAL_TEST_ADMIN_URL,
      'gateway_principal_admin') });
    const runtime = new Pool({ connectionString: localUrl(process.env.PRINCIPAL_TEST_RUNTIME_URL,
      'gateway_principal_backend'), max: 20 });
    const signer = createEphemeralReceiptSigner(), approvalSecret = secret();
    const store = createPostgresGatewayStore(runtime);
    const applications = [], sessions = [];
    async function instance(principalId) {
      const accessToken = secret();
      const engine = await startAgentGatewayHttp({
        principalId, accessToken, store, signer, approvalSecret,
      });
      const app = { engine, accessToken };
      applications.push(app);
      return app;
    }
    async function open(app) {
      const client = new Client({ name: 'Synthetic principal regression', version: '1' },
        { capabilities: {} });
      const transport = new StreamableHTTPClientTransport(new URL(app.engine.origin + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + app.accessToken } },
      });
      await client.connect(transport);
      assert.equal(transport.protocolVersion, MCP_VERSION);
      const session = { client, transport, app };
      sessions.push(session);
      return session;
    }
    async function close(session) {
      await session.transport.terminateSession().catch(() => {});
      await session.client.close().catch(() => {});
      sessions.splice(sessions.indexOf(session), 1);
    }
    function approved(session, key, ttl = 60) {
      const approval = session.app.engine.issueApproval(session.transport.sessionId, {
        name: 'send_report', arguments: report, idempotencyKey: key,
      }, { ttl });
      return () => session.client.callTool({
        name: 'send_report', arguments: report,
        _meta: { [META.idempotencyKey]: key, [META.approval]: approval },
      });
    }
    async function rows(key) {
      const r = await admin.query(
        'SELECT actor FROM agent_gateway_private.reservations WHERE tenant=$1 AND idempotency_key=$2 ORDER BY actor',
        ['local-research', key]);
      return r.rows.map(x => x.actor);
    }
    const effects = () => applications.reduce((n, a) => n + a.engine.syntheticDispatches().length, 0);
    try {
      assert.equal((await admin.query('SELECT current_database() AS db')).rows[0].db,
        'gateway_principal_test');
      const first = await instance('fixture-principal-a');
      const other = await instance('fixture-principal-b');
      const key = 'principal-' + randomUUID();
      let session = await open(first);
      assert.equal(status(await approved(session, key)()), 'ALLOW');
      await close(session);
      session = await open(first);
      assert.equal(status(await approved(session, key)()), 'DENY');
      assert.deepEqual(await rows(key), ['fixture-principal-a']);
      assert.equal(effects(), 1);

      const independent = await open(other);
      assert.equal(status(await approved(independent, key)()), 'ALLOW');
      assert.deepEqual(await rows(key), ['fixture-principal-a', 'fixture-principal-b']);
      assert.equal(effects(), 2);

      // Parallel fixture calls use independent transport sessions; the durable
      // primary key, not the per-session queue, determines the single winner.
      const parallelKey = 'parallel-' + randomUUID();
      const clients = await Promise.all(Array.from({ length: 16 }, () => open(first)));
      const results = await Promise.all(clients.map(c => approved(c, parallelKey)()));
      assert.equal(results.filter(r => status(r) === 'ALLOW').length, 1);
      assert.equal(results.filter(r => status(r) === 'DENY').length, 15);
      assert.deepEqual(await rows(parallelKey), ['fixture-principal-a']);
      assert.equal(effects(), 3);

      const expiredKey = 'expired-' + randomUUID();
      const expired = approved(session, expiredKey, 1);
      await new Promise(resolve => setTimeout(resolve, 2100));
      assert.equal(status(await expired()), 'DENY');
      assert.deepEqual(await rows(expiredKey), []);
      assert.equal(effects(), 3);
      console.log(JSON.stringify({ reconnectRows: 1, differentActorRows: 2,
        parallelAttempts: 16, parallelAccepted: 1, parallelDenied: 15,
        expiredRows: 0, fixtureEffects: effects() }));
    } finally {
      for (const session of [...sessions]) await close(session);
      for (const app of applications) await app.engine.close();
      await runtime.end();
      await admin.end();
    }
  });
