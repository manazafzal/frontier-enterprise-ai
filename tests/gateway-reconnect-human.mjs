import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { startAgentGatewayHttp } from '../gateway-http.mjs';
import { createPostgresGatewayStore } from '../gateway-postgres.mjs';
import { createEphemeralReceiptSigner } from '../apps/agent-receipt.mjs';
import { MCP_VERSION } from '../apps/agent-gateway.mjs';

const pool = new Pool({ connectionString: process.env.AGENT_GATEWAY_TEST_DATABASE_URL });
const token = randomBytes(32).toString('base64url');
const gateway = await startAgentGatewayHttp({
  store: createPostgresGatewayStore(pool),
  signer: createEphemeralReceiptSigner(),
  accessToken: token,
  approvalSecret: randomBytes(32).toString('base64url'),
});
const headers = {
  authorization: 'Bearer ' + token,
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  'mcp-protocol-version': MCP_VERSION,
};
try {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(gateway.origin + '/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: MCP_VERSION,
          capabilities: {},
          clientInfo: { name: 'ordinary reconnect ' + i, version: '1.0' },
        },
      }),
    });
    assert.equal(r.status, 200, 'sequential reconnect ' + (i + 1));
    const sid = r.headers.get('mcp-session-id');
    await r.json();
    const nh = { ...headers, 'mcp-session-id': sid };
    const done = await fetch(gateway.origin + '/mcp', {
      method: 'POST',
      headers: nh,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    assert.equal(done.status, 202);
    const list = await fetch(gateway.origin + '/mcp', {
      method: 'POST',
      headers: nh,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal((await list.json()).result.tools.length, 5);
    assert.equal(
      (await fetch(gateway.origin + '/mcp', { method: 'DELETE', headers: nh })).status,
      204,
    );
  }
  console.log('40/40 ordinary sequential reconnects listed tools correctly');
} finally {
  await gateway.close();
  await pool.end();
}
