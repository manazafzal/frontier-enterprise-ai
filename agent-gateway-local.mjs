import { Pool } from 'pg';
import { createLifecycleReceiptSigner } from './apps/receipt-key-lifecycle.mjs';
import { createReceiptSigner, createEphemeralReceiptSigner } from './apps/agent-receipt.mjs';
import { createPostgresGatewayStore } from './gateway-postgres.mjs';
import { startAgentGatewayHttp } from './gateway-http.mjs';

const env = process.env;
const connectionString = env.AGENT_GATEWAY_DATABASE_URL;
if (!connectionString || !env.AGENT_GATEWAY_ACCESS_TOKEN || !env.AGENT_GATEWAY_APPROVAL_SECRET) {
  throw Error('Set local PostgreSQL URL and trusted gateway secrets; no in-memory fallback');
}
// This explicit research launcher is intentionally restricted to localhost.
const db = new URL(connectionString);
if (!['localhost', '127.0.0.1'].includes(db.hostname) || db.protocol !== 'postgresql:') {
  throw Error('Research launcher accepts only local PostgreSQL');
}
const pool = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 3000 });
try {
  await pool.query('SELECT 1');
  const signer = env.AGENT_GATEWAY_ED25519_PRIVATE_KEY
    ? env.AGENT_GATEWAY_KEY_REGISTRY
      ? createLifecycleReceiptSigner(env.AGENT_GATEWAY_ED25519_PRIVATE_KEY,
        JSON.parse(env.AGENT_GATEWAY_KEY_REGISTRY))
      : createReceiptSigner(env.AGENT_GATEWAY_ED25519_PRIVATE_KEY)
    : env.AGENT_GATEWAY_EPHEMERAL_DEMO === '1'
      ? createEphemeralReceiptSigner()
      : null;
  if (!signer) throw Error('Server signing key required, or explicit ephemeral local demo mode');
  const server = await startAgentGatewayHttp({
    store: createPostgresGatewayStore(pool),
    signer, approvalSecret: env.AGENT_GATEWAY_APPROVAL_SECRET,
    accessToken: env.AGENT_GATEWAY_ACCESS_TOKEN, principalId: env.AGENT_GATEWAY_PRINCIPAL_ID,
    port: Number(env.AGENT_GATEWAY_PORT ?? 8790),
  });
  console.log('Local research MCP:', server.origin + '/mcp');
  console.log('Browser verifier:', server.origin + '/frontier/agent-gateway/verify/');
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await server.close();
    await pool.end();
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
} catch (e) {
  await pool.end();
  throw e;
}
