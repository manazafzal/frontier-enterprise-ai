import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createAgentGateway, DEFAULT_POLICIES, MCP_VERSION } from '../apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from '../apps/agent-gateway-fixture.mjs';
import { upstreamTransport } from '../gateway-http.mjs';

const initialize = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: {
    protocolVersion: MCP_VERSION, capabilities: {},
    clientInfo: { name: 'synthetic private label', version: '1.0' },
  },
};
function gateway(upstream, diagnostics) {
  return createAgentGateway({
    identity: { tenant: 'demo', actor: 'demo', allowedTools: Object.keys(DEFAULT_POLICIES) },
    upstream,
    diagnostics,
    timeoutMs: 100,
    store: { async reserve() { return { accepted: true }; } },
    signer: { async sign() { return {}; } },
    approvalSecret: 'test-only-not-a-production-credential',
  });
}

test('deadline signals cooperative local upstream; diagnostics contain fixed codes only', async () => {
  const events = [];
  let cancelled = false;
  const proxy = gateway((_request, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      cancelled = true;
      reject(new Error('synthetic private label'));
    }, { once: true });
  }), (event) => events.push(event));
  const result = await proxy.handle(initialize);
  assert.equal(cancelled, true);
  assert.equal(proxy.state(), 'FAILED');
  assert.equal(result.error.code, -32603);
  assert.deepEqual(events, [
    { component: 'agent-gateway', code: 'UPSTREAM_DEADLINE' },
    { component: 'agent-gateway', code: 'UPSTREAM_INITIALIZATION_FAILED' },
  ]);
});

test('diagnostic sink failure does not change protocol response', async () => {
  const upstream = async () => { throw Error('synthetic private detail'); };
  const result = await gateway(upstream, () => { throw Error('sink unavailable'); }).handle(initialize);
  assert.equal(result.error.message, 'Upstream initialization failed');
});

test('ordinary fixture handshake does not emit fault diagnostics', async () => {
  const fixture = createFixtureMcpUpstream();
  const events = [];
  const proxy = gateway((request) => fixture.handle(request), (event) => events.push(event));
  const result = await proxy.handle(initialize);
  assert.equal(result.result.protocolVersion, MCP_VERSION);
  await proxy.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(proxy.state(), 'READY');
  assert.deepEqual(events, []);
});

test('loopback upstream HTTP fetch honours caller signal', async () => {
  let observed;
  const connected = new Promise((resolve) => { observed = resolve; });
  const server = createServer((_req, res) => {
    res.on('close', () => {});
    observed();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const transport = upstreamTransport('http://127.0.0.1:' + server.address().port, 'synthetic');
    const controller = new AbortController();
    const response = transport(initialize, { signal: controller.signal });
    const rejected = assert.rejects(response, { name: 'AbortError' });
    await connected;
    controller.abort();
    await rejected;
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('timed out local benign read remains outcome-unknown and is not retried', async () => {
  const fixture = createFixtureMcpUpstream();
  let sent = 0;
  let cancelled = false;
  const events = [];
  const proxy = gateway((request, { signal }) => {
    if (request.method !== 'tools/call') return fixture.handle(request);
    sent++;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
      cancelled = true;
      reject(Error('synthetic private transport detail'));
    }, { once: true }));
  }, (event) => events.push(event));
  await proxy.handle(initialize);
  await proxy.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const result = await proxy.handle({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'catalog_lookup', arguments: { url: 'https://catalog.example.com/v1/public/items' } },
  });
  assert.equal(sent, 1);
  assert.equal(cancelled, true);
  assert.equal(result.error.data.outcome, 'UNKNOWN_OR_REJECTED');
  assert.equal(result.error.data.dispatched, true);
  assert.ok(result.error.message.includes('do not retry automatically'));
  assert.deepEqual(events, [
    { component: 'agent-gateway', code: 'UPSTREAM_DEADLINE' },
    { component: 'agent-gateway', code: 'OUTCOME_UNKNOWN_RECONCILE' },
  ]);
});
