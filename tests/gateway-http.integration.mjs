import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startAgentGatewayHttp } from '../gateway-http.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { verifyReceipt } from '../web/agent-gateway/verify/receipt-format.mjs';
import { META, MCP_VERSION } from '../apps/agent-gateway.mjs';

const accessToken = randomBytes(32).toString('base64url');
const approvalSecret = randomBytes(32).toString('base64url');
const dbUrl = process.env.AGENT_GATEWAY_TEST_DATABASE_URL;
const info = { name: 'Official MCP SDK integration', version: '1.0.0' };
const report = { destination: 'internal-audit@example.com', reportId: 'R-001' };
const catalog = { url: 'https://catalog.example.com/v1/public/items' };
const status = (result) => result._meta?.[META.decision]?.decision;
const sign = (result) => result._meta?.[META.receipt];

async function open(origin) {
  const client = new Client(info, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(origin + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + accessToken } },
  });
  await client.connect(transport);
  assert.equal(transport.protocolVersion, MCP_VERSION);
  return { client, transport };
}
const invoke = (client, name, args, key, approval) => client.callTool({
  name, arguments: args,
  _meta: { [META.idempotencyKey]: key, ...(approval ? { [META.approval]: approval } : {}) },
});

async function browserCheck(origin, envelope) {
  const executable = process.env.AGENT_GATEWAY_TEST_CHROMIUM;
  if (!executable) throw Error('Modern Chromium path required for actual browser test');
  const child = spawn('python', ['tests/verify-gateway-http-browser.py'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', (x) => { out += x; });
  child.stderr.on('data', (x) => { err += x; });
  child.stdin.end(JSON.stringify({ origin, envelope, executable }));
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0) throw Error(err || out);
  return JSON.parse(out);
}

test('Actual official MCP SDK, two HTTP servers, PostgreSQL and browser Web Crypto',
  { timeout: 60000 }, async () => {
    assert.ok(dbUrl, 'Use disposable local PostgreSQL runtime credential');
    const db = new URL(dbUrl);
    assert.ok(['127.0.0.1', 'localhost'].includes(db.hostname), 'Local database only');
    const pool = new Pool({ connectionString: dbUrl, max: 16 });
    const signer = createEphemeralReceiptSigner();
    const engine = await startAgentGatewayHttp({
      store: createPostgresGatewayStore(pool), signer, approvalSecret, accessToken,
    });
    const clients = [];
    try {
      const rogue = await fetch(engine.origin + '/mcp', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      assert.equal(rogue.status, 401);
      const foreign = await fetch(engine.origin + '/mcp', {
        method: 'POST', headers: { origin: 'https://example.invalid' }, body: '{}',
      });
      assert.equal(foreign.status, 403);
      const a = await open(engine.origin);
      clients.push(a);
      const tools = await a.client.listTools();
      assert.equal(tools.tools.length, 5);
      const key = 'action-' + randomUUID();
      const review = await invoke(a.client, 'send_report', report, key);
      assert.equal(status(review), 'REVIEW');
      assert.equal(engine.syntheticDispatches().length, 0);
      const approval = engine.issueApproval(a.transport.sessionId, {
        name: 'send_report', arguments: report, idempotencyKey: key,
      });
      const changed = await invoke(a.client, 'send_report', { ...report, reportId: 'R-002' }, key, approval);
      assert.equal(status(changed), 'DENY');
      const requests = await Promise.all(Array.from({ length: 16 }, () =>
        invoke(a.client, 'send_report', report, key, approval)));
      assert.equal(requests.filter((x) => status(x) === 'ALLOW').length, 1);
      assert.equal(requests.filter((x) => status(x) === 'DENY').length, 15);
      assert.equal(engine.syntheticDispatches().length, 1);
      const accepted = requests.find((x) => status(x) === 'ALLOW');
      const envelope = sign(accepted);
      assert.ok((await verifyReceipt(envelope, signer.publicKey())).verified);
      const pk = await (await fetch(engine.origin + '/api/frontier/v1/agent-gateway/public-key')).json();
      assert.deepEqual(pk, signer.publicKey());
      const liveBrowser = await browserCheck(engine.origin, envelope);
      assert.ok(liveBrowser.verified && liveBrowser.tamperRejected);
      if (process.env.AGENT_GATEWAY_RECEIPT_EVIDENCE) {
        const recorded = {
          description: 'Recorded local synthetic MCP report action; no external or customer effects.',
          publicMaterial: pk, envelope,
        };
        await writeFile(process.env.AGENT_GATEWAY_RECEIPT_EVIDENCE, JSON.stringify(recorded, null, 2) + '\n');
      }
      await a.transport.terminateSession();
      await a.client.close();
      clients.splice(clients.indexOf(a), 1);
      const b = await open(engine.origin);
      clients.push(b);
      const cross = await invoke(b.client, 'send_report', report, key, approval);
      assert.equal(status(cross), 'DENY');
      // Reconnection preserves the durable principal even with a valid new,
      // session-specific approval. The local fixture must record only one dispatch.
      const reconnectApproval = engine.issueApproval(b.transport.sessionId, {
        name: 'send_report', arguments: report, idempotencyKey: key,
      });
      const reconnect = await invoke(b.client, 'send_report', report, key, reconnectApproval);
      assert.equal(status(reconnect), 'DENY');
      assert.equal(engine.syntheticDispatches().length, 1);
      const key2 = 'action-' + randomUUID();
      const cleanApproval = engine.issueApproval(b.transport.sessionId, {
        name: 'send_report', arguments: report, idempotencyKey: key2,
      });
      assert.equal(status(await invoke(b.client, 'lookup_document', { id: 'DOC-001' }, randomUUID())), 'ALLOW');
      const blocked = await invoke(b.client, 'send_report', report, key2, cleanApproval);
      assert.equal(status(blocked), 'DENY');
      assert.ok(blocked._meta[META.decision].taints.includes('UNTRUSTED_RAG'));
      const c = await open(engine.origin);
      clients.push(c);
      assert.equal(status(await invoke(c.client, 'read_private_record', { id: 'ID-001' }, randomUUID())), 'ALLOW');
      const privateBlock = await invoke(c.client, 'catalog_lookup', catalog, randomUUID());
      assert.equal(status(privateBlock), 'DENY');
      assert.ok(privateBlock._meta[META.decision].taints.includes('SENSITIVE_DATA'));
      assert.equal(engine.syntheticDispatches().length, 3);
      await pool.end(); // deliberate database unavailability, no memory fallback
      const d = await open(engine.origin);
      clients.push(d);
      const dbDown = await invoke(d.client, 'catalog_lookup', catalog, randomUUID());
      assert.equal(status(dbDown), 'DENY');
      assert.equal(engine.syntheticDispatches().length, 3);

      const proof = {
        status: 'PASS', version: MCP_VERSION, sdk: '@modelcontextprotocol/sdk@1.32.3',
        actualMcpHttpServers: 2, toolsDiscovered: tools.tools.length,
        reviewBeforeApproval: status(review), tamperedApproval: status(changed),
        parallelApprovedActionAttempts: 16, approvedDispatches: 1, replayDenials: 15,
        crossSessionApproval: status(cross), reconnectDeduplication: status(reconnect),
        untrustedRagToSensitiveSink: status(blocked),
        sensitiveDataToPublicSink: status(privateBlock), databaseUnavailable: status(dbDown),
        unauthorizedHttpStatus: rogue.status, foreignOriginHttpStatus: foreign.status,
        syntheticDispatches: engine.syntheticDispatches().length, browser: liveBrowser,
        scope: 'Local research, actual PostgreSQL, actual Ed25519, synthetic upstream only; no external actions.',
      };
      console.log(JSON.stringify(proof));
      if (process.env.AGENT_GATEWAY_HTTP_EVIDENCE) {
        await writeFile(process.env.AGENT_GATEWAY_HTTP_EVIDENCE, JSON.stringify(proof, null, 2) + '\n');
      }
    } finally {
      for (const a of clients) {
        await a.transport.terminateSession().catch(() => {});
        await a.client.close().catch(() => {});
      }
      await engine.close();
      if (!pool.ended) await pool.end();
    }
  });
