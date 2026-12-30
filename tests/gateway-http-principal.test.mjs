import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startAgentGatewayHttp } from '../gateway-http.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { MCP_VERSION, META } from '../apps/agent-gateway.mjs';

test('single authenticated principal remains stable across closed and reopened MCP sessions',
  { timeout: 10000 }, async () => {
    // Test double at the database boundary, not a server-mode memory fallback.
    // The real PostgreSQL integration test exercises the durable constraint.
    const reservations = new Map();
    const principals = [];
    const store = createPostgresGatewayStore({
      async query(_sql, [tenant, actor, key, requestHash]) {
        principals.push([tenant, actor]);
        const scope = JSON.stringify([tenant, actor, key]);
        if (reservations.has(scope)) {
          return { rows: [{ reason: reservations.get(scope) === requestHash
            ? 'IDEMPOTENCY_REPLAY' : 'IDEMPOTENCY_CONFLICT' }] };
        }
        reservations.set(scope, requestHash);
        return { rows: [{ reason: 'RESERVED' }] };
      },
    });
    const accessToken = randomBytes(32).toString('base64url');
    const gateway = await startAgentGatewayHttp({
      store, accessToken, signer: createEphemeralReceiptSigner(),
      approvalSecret: randomBytes(32).toString('base64url'),
    });
    const headers = {
      authorization: 'Bearer ' + accessToken, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream', 'mcp-protocol-version': MCP_VERSION,
    };
    const call = (sessionId, message) => fetch(gateway.origin + '/mcp', {
      method: 'POST', headers: { ...headers, ...(sessionId ? { 'mcp-session-id': sessionId } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', ...message }),
    });
    async function open() {
      const result = await call(null, { id: 1, method: 'initialize', params: {
        protocolVersion: MCP_VERSION, capabilities: {},
        clientInfo: { name: 'local regression fixture', version: '1.0' },
      } });
      assert.equal(result.status, 200);
      const session = result.headers.get('mcp-session-id');
      assert.ok(session);
      assert.equal((await result.json()).result.protocolVersion, MCP_VERSION);
      assert.equal((await call(session, { method: 'notifications/initialized' })).status, 202);
      return session;
    }
    async function read(session, key) {
      const response = await call(session, { id: 2, method: 'tools/call', params: {
        name: 'catalog_lookup', arguments: { url: 'https://catalog.example.com/v1/public/items' },
        _meta: { [META.idempotencyKey]: key },
      } });
      assert.equal(response.status, 200);
      return (await response.json()).result._meta[META.decision].decision;
    }
    try {
      const first = await open();
      assert.equal(await read(first, 'read-fixture-one'), 'ALLOW');
      const closed = await fetch(gateway.origin + '/mcp', {
        method: 'DELETE', headers: { ...headers, 'mcp-session-id': first },
      });
      assert.equal(closed.status, 204);
      const second = await open();
      assert.notEqual(second, first);
      assert.equal(await read(second, 'read-fixture-one'), 'DENY');
      assert.deepEqual(principals[0], principals[1]);
      assert.equal(reservations.size, 1);
      assert.equal(gateway.syntheticDispatches().length, 1);
    } finally {
      await gateway.close();
    }
  });
