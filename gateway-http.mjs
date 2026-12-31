import { createServer } from 'node:http';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createAgentGateway, DEFAULT_POLICIES, MCP_VERSION } from './apps/agent-gateway.mjs';
import { createFixtureMcpUpstream } from './apps/agent-gateway-fixture.mjs';

const LIMIT = 65536;
const SESSION_TTL = 10 * 60 * 1000;
const MAX_SESSIONS = 32;
const VERIFY_PREFIX = '/frontier/agent-gateway/verify/';
const ASSETS = {
  'index.html': 'text/html; charset=utf-8',
  'verify.css': 'text/css; charset=utf-8',
  'verify.mjs': 'application/javascript; charset=utf-8',
  'receipt-format.mjs': 'application/javascript; charset=utf-8',
  'historical-receipt.json': 'application/json; charset=utf-8',
};
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const secret = () => randomBytes(32).toString('base64url');

function exactSecret(value, expected) {
  if (typeof value !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(value);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function json(res, status, value, extra = {}) {
  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8', ...extra });
  res.end(JSON.stringify(value));
}
const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
async function body(req) {
  const chunks = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    if (n > LIMIT) throw Error('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

/**
 * MCP Streamable HTTP JSON-response transport, pinned to the 2025-11-25
 * handshake revision. No SSE stream, server-initiated requests or subscriptions.
 * Bound to loopback only; bearer key is server-configured and never rendered.
 * Session Map tracks transport lifecycle, not execution deduplication or nonces.
 */
export async function startMcpHttp({
  factory, accessToken, port = 0, publicSigner,
  diagnostics = (event) => console.warn(JSON.stringify(event)),
}) {
  if (typeof diagnostics !== 'function' || typeof factory !== 'function' || typeof accessToken !== 'string' ||
      Buffer.byteLength(accessToken) < 32) throw Error('Trusted transport configuration required');
  function report(code) {
    try { Promise.resolve(diagnostics(Object.freeze({ component: 'gateway-http', code }))).catch(() => undefined); }
    catch { /* Diagnostic sink failures never change the protocol outcome. */ }
  }
  const sessions = new Map();
  let origin;
  const dispose = async (id) => {
    const session = sessions.get(id);
    sessions.delete(id);
    // Release the corresponding server-owned upstream session after queued work.
    // A failed close leaves only an upstream TTL, never a new action or retry.
    try {
      await session?.handler.close?.();
    } catch {
      report('UPSTREAM_SESSION_CLOSE_FAILED'); // expires by upstream TTL
    }
  };
  const prune = async () => {
    const now = Date.now();
    await Promise.all([...sessions].filter(([, s]) => s.touched + SESSION_TTL < now)
      .map(([id]) => dispose(id)));
  };
  const server = createServer(async (req, res) => {
    try {
      const expectedHost = new URL(origin).host;
      if (req.headers.host !== expectedHost ||
          (req.headers.origin !== undefined && req.headers.origin !== origin)) {
        return json(res, 403, error(null, -32600, 'Origin or host rejected'));
      }
      const path = req.url;
      // Public keys are read-only. The verifier protects against arbitrary envelope-supplied keys.
      if (publicSigner && req.method === 'GET' && path === '/api/frontier/v1/agent-gateway/public-key') {
        return json(res, 200, publicSigner.publicKey());
      }
      if (publicSigner && req.method === 'GET' && path?.startsWith(VERIFY_PREFIX)) {
        const name = path.slice(VERIFY_PREFIX.length) || 'index.html';
        if (!Object.hasOwn(ASSETS, name)) return json(res, 404, { error: 'Not found' });
        const file = fileURLToPath(new URL('./web/agent-gateway/verify/' + name, import.meta.url));
        res.writeHead(200, { ...headers, 'content-type': ASSETS[name] });
        return res.end(await readFile(file));
      }
      if (path !== '/mcp') return json(res, 404, error(null, -32601, 'Unknown endpoint'));
      if (!exactSecret(req.headers.authorization, 'Bearer ' + accessToken)) {
        return json(res, 401, error(null, -32600, 'Unauthorized'), { 'www-authenticate': 'Bearer' });
      }
      await prune();
      if (req.method === 'GET') {
        res.writeHead(405, { ...headers, allow: 'POST, DELETE' });
        return res.end();
      }
      const sessionId = req.headers['mcp-session-id'];
      const version = req.headers['mcp-protocol-version'];
      if (req.method === 'DELETE') {
        if (version !== MCP_VERSION || typeof sessionId !== 'string' || !sessions.has(sessionId)) {
          return json(res, 404, error(null, -32001, 'Session not found'));
        }
        await dispose(sessionId);
        res.writeHead(204, headers);
        return res.end();
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { ...headers, allow: 'POST, DELETE' });
        return res.end();
      }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return json(res, 415, error(null, -32600, 'JSON required'));
      }
      const accept = req.headers.accept ?? '';
      if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
        return json(res, 406, error(null, -32600, 'MCP Accept header required'));
      }
      let message;
      try { message = await body(req); } catch (e) {
        return json(res, e.message === 'Request too large' ? 413 : 400,
          error(null, -32700, 'Invalid or oversized JSON'));
      }
      if (!message || Array.isArray(message) || typeof message !== 'object') {
        return json(res, 400, error(null, -32600, 'Single JSON-RPC object required'));
      }
      const init = message.method === 'initialize';
      let session, id = sessionId;
      if (init && sessionId === undefined) {
        if (message.params?.protocolVersion !== MCP_VERSION ||
            (version !== undefined && version !== MCP_VERSION)) {
          return json(res, 400, error(message.id ?? null, -32602, 'Pinned protocol version required'));
        }
        if (sessions.size >= MAX_SESSIONS) {
          return json(res, 503, error(message.id ?? null, -32000, 'Session capacity reached'));
        }
        id = randomUUID();
        session = { handler: factory(), touched: Date.now() };
        // Insert before awaiting to enforce concurrent capacity; remove failed initialize.
        sessions.set(id, session);
      } else {
        if (typeof sessionId !== 'string' || !sessions.has(sessionId)) {
          return json(res, sessionId ? 404 : 400, error(message.id ?? null, -32001, 'Session not found'));
        }
        if (version !== MCP_VERSION) {
          return json(res, 400, error(message.id ?? null, -32602, 'Protocol version mismatch'));
        }
        session = sessions.get(sessionId);
        session.touched = Date.now();
      }
      const result = await session.handler.handle(message);
      if (init && sessionId === undefined) {
        if (!result?.result || result.result.protocolVersion !== MCP_VERSION) {
          await dispose(id);
          return json(res, 400, result ?? error(null, -32600, 'Bad initialization'));
        }
        return json(res, 200, result, { 'mcp-session-id': id });
      }
      if (result === null) {
        res.writeHead(202, headers);
        return res.end();
      }
      return json(res, 200, result);
    } catch {
      report('TRANSPORT_UNAVAILABLE');
      if (!res.headersSent) return json(res, 500, error(null, -32603, 'Transport unavailable'));
      return res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    async close() {
      const stopped = new Promise((resolve) => server.close(resolve));
      await stopped;
      await Promise.all([...sessions.keys()].map((id) => dispose(id)));
    },
    // Operator boundary only; not an HTTP endpoint, not accessible from tool arguments.
    getTrustedSession: (id) => sessions.get(id)?.handler,
  };
}

/** Separate loopback upstream HTTP connection. Only fixed server-owned URL can be used. */
export function upstreamTransport(origin, token) {
  let session;
  const transport = async (message, { signal } = {}) => {
    const r = await fetch(origin + '/mcp', {
      method: 'POST',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000),
      headers: {
        authorization: 'Bearer ' + token, 'content-type': 'application/json',
        accept: 'application/json, text/event-stream', 'mcp-protocol-version': MCP_VERSION,
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: JSON.stringify(message),
    });
    if (r.status === 202 && !Object.hasOwn(message, 'id')) return null;
    if (r.status !== 200) throw Error('Upstream rejected request');
    if (message.method === 'initialize') {
      session = r.headers.get('mcp-session-id');
      if (!session) throw Error('Upstream missing session');
    }
    const reader = r.body.getReader();
    let size = 0;
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > LIMIT) {
        await reader.cancel();
        throw Error('Upstream body exceeds bound');
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  };
  transport.close = async () => {
    if (!session) return;
    const id = session;
    session = undefined;
    const r = await fetch(origin + '/mcp', {
      method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(3000),
      headers: {
        authorization: 'Bearer ' + token, 'mcp-protocol-version': MCP_VERSION, 'mcp-session-id': id,
      },
    });
    await r.body?.cancel();
    if (![204, 404].includes(r.status)) throw Error('Upstream session close rejected');
  };
  return transport;
}

/** Genuine two-server local research profile. No arbitrary external upstream. */
export async function startAgentGatewayHttp({
  store, signer, approvalSecret, accessToken, principalId = 'local-research-client', port = 0,
}) {
  if (!['POSTGRESQL_DURABLE','POSTGRESQL_DURABLE_OUTBOX'].includes(store?.kind))
    throw Error('Durable PostgreSQL store required');
  if (typeof signer?.sign !== 'function' || typeof signer?.publicKey !== 'function' ||
      typeof approvalSecret !== 'string' || Buffer.byteLength(approvalSecret) < 32 ||
      typeof accessToken !== 'string' || Buffer.byteLength(accessToken) < 32) {
    throw Error('Trusted signer and transport credentials required');
  }
  if (typeof principalId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(principalId)) {
    throw Error('Trusted persistent principal ID required');
  }
  // This loopback profile authenticates exactly one server-owned bearer credential.
  // Resolve it to a persistent principal, not a transport/session identifier.
  // Token rotation for the same principal must not reset the durable ledger.
  const credential = Object.freeze({ token: accessToken, actor: principalId });
  const upstreamKey = secret();
  const fixtures = [];
  const upstream = await startMcpHttp({
    accessToken: upstreamKey,
    factory() {
      if (fixtures.length >= 128) throw Error('Research session history capacity reached');
      const fixture = createFixtureMcpUpstream();
      fixtures.push(fixture);
      return fixture;
    },
  });
  let proxy;
  try {
    proxy = await startMcpHttp({
      port, accessToken: credential.token, publicSigner: signer,
      factory: () => createAgentGateway({
        identity: {
          tenant: 'local-research',
          actor: credential.actor, // server-owned principal; session IDs remain distinct
          allowedTools: Object.keys(DEFAULT_POLICIES),
          taints: [],
        },
        upstream: upstreamTransport(upstream.origin, upstreamKey),
        signer, approvalSecret, store,
      }),
    });
  } catch (e) {
    await upstream.close();
    throw e;
  }
  return {
    origin: proxy.origin,
    upstreamOrigin: upstream.origin,
    issueApproval(sessionId, call, options) {
      const gateway = proxy.getTrustedSession(sessionId);
      if (!gateway) throw Error('Unknown trusted session');
      return gateway.issueApproval(call, options);
    },
    syntheticDispatches: () => structuredClone(fixtures.flatMap((x) => x.dispatches)),
    async close() {
      await proxy.close();
      await upstream.close();
    },
  };
}
