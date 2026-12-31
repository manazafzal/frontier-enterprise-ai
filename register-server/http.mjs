import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exactObject, RegisterError, SCOPE } from './policy.mjs';
import { createRegisterStore } from './store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../web');
const PREFIX = '/api/decision-register/v1';
const MAX_BODY = 16 * 1024;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const aliasPattern = /^[A-Za-z0-9_-]{1,40}$/;
const keyPattern = /^[A-Za-z0-9_-]{16,128}$/;
const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const securityHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};
const digest = (value) => createHash('sha256').update(value, 'utf8').digest();
const fail = (code, message, status) => {
  throw new RegisterError(code, message, status);
};

export function parseStrictJson(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail('INVALID_JSON', 'Malformed JSON request', 400);
  }
  // Built-in parse validates syntax; this bounded lexical walk rejects duplicate
  // keys (including escaped equivalents) before any parsed values reach policy.
  let at = 0;
  const whitespace = () => {
    while (/\s/.test(raw[at] ?? '')) at++;
  };
  function string() {
    const start = at++;
    while (at < raw.length) {
      if (raw[at] === '\\') {
        at += 2;
        continue;
      }
      if (raw[at++] === '"') return JSON.parse(raw.slice(start, at));
    }
    fail('INVALID_JSON', 'Malformed JSON string', 400);
  }
  function scan(depth) {
    if (depth > 16) fail('INVALID_JSON', 'Request nesting limit exceeded', 400);
    whitespace();
    const char = raw[at];
    if (char === '{') {
      at++;
      const keys = new Set();
      whitespace();
      while (raw[at] !== '}') {
        const key = string();
        if (keys.has(key)) fail('INVALID_JSON', 'Duplicate JSON object key', 400);
        keys.add(key);
        whitespace();
        at++; // colon already syntax-validated
        scan(depth + 1);
        whitespace();
        if (raw[at] === '}') break;
        at++;
        whitespace();
      }
      at++;
    } else if (char === '[') {
      at++;
      whitespace();
      while (raw[at] !== ']') {
        scan(depth + 1);
        whitespace();
        if (raw[at] === ']') break;
        at++;
        whitespace();
      }
      at++;
    } else if (char === '"') {
      string();
    } else {
      while (at < raw.length && !/[\s,}\]]/.test(raw[at])) at++;
    }
  }
  scan(0);
  return parsed;
}

export function createActorRegistry(input) {
  if (!Array.isArray(input) || input.length < 2 || input.length > 20)
    throw Error('Configure 2–20 fictional actors');
  const entries = [];
  const identities = new Set();
  const tokens = new Set();
  for (const actor of input) {
    exactObject(actor, ['id', 'workspace', 'roles', 'token']);
    if (
      typeof actor.id !== 'string' ||
      !aliasPattern.test(actor.id) ||
      typeof actor.workspace !== 'string' ||
      !aliasPattern.test(actor.workspace) ||
      typeof actor.token !== 'string' ||
      !tokenPattern.test(actor.token) ||
      !Array.isArray(actor.roles) ||
      !actor.roles.length ||
      actor.roles.length > 2 ||
      actor.roles.some((role) => !['author', 'reviewer'].includes(role)) ||
      new Set(actor.roles).size !== actor.roles.length
    )
      throw Error('Invalid fictional actor configuration');
    const identity = actor.workspace + ':' + actor.id;
    const tokenDigest = digest(actor.token);
    const tokenKey = tokenDigest.toString('hex');
    if (identities.has(identity) || tokens.has(tokenKey))
      throw Error('Duplicate actor identity or token');
    identities.add(identity);
    tokens.add(tokenKey);
    entries.push({
      tokenDigest,
      actor: Object.freeze({
        id: actor.id,
        workspace: actor.workspace,
        roles: Object.freeze([...actor.roles]),
      }),
    });
  }
  return (header) => {
    const token =
      typeof header === 'string'
        ? header.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1]
        : null;
    if (!token) fail('UNAUTHORIZED', 'A configured local actor token is required', 401);
    const actual = digest(token);
    let found = null;
    for (const entry of entries)
      if (timingSafeEqual(actual, entry.tokenDigest)) found = entry.actor;
    if (!found) fail('UNAUTHORIZED', 'A configured local actor token is required', 401);
    return found;
  };
}
function header(req, name) {
  const values = req.headersDistinct[name] ?? [];
  if (values.length > 1) fail('INVALID_INPUT', 'Duplicate request header', 400);
  return values[0];
}
async function readBody(req) {
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(header(req, 'content-type') ?? '')
  ) {
    fail('UNSUPPORTED_MEDIA', 'JSON request required', 415);
  }
  const size = Number(header(req, 'content-length') ?? 0);
  if (size > MAX_BODY) fail('BODY_LIMIT', 'Request exceeds 16 KiB', 413);
  // Continue draining an oversized chunked body without retaining it. Throwing
  // out of async iteration destroys the socket before the explicit 413 response.
  const chunks = await new Promise((resolve, reject) => {
    let total = 0,
      oversized = false;
    const parts = [];
    req.on('data', (chunk) => {
      if (oversized) return;
      total += chunk.length;
      if (total > MAX_BODY) {
        oversized = true;
        reject(new RegisterError('BODY_LIMIT', 'Request exceeds 16 KiB', 413));
      } else parts.push(chunk);
    });
    req.on('end', () => {
      if (!oversized) resolve(parts);
    });
    req.on('error', reject);
    req.on('aborted', () =>
      reject(new RegisterError('INVALID_INPUT', 'Request aborted', 400)),
    );
  });
  let raw;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    fail('INVALID_JSON', 'Request must be valid UTF-8', 400);
  }
  return parseStrictJson(raw);
}
function json(res, status, data) {
  res.writeHead(status, {
    ...securityHeaders,
    'content-type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(data));
}
async function serveUI(path, res) {
  if (path === '/' || path === '/decision-register') {
    res.writeHead(302, { ...securityHeaders, location: '/decision-register/' });
    res.end();
    return true;
  }
  let relative;
  if (path === '/decision-register/') relative = 'decision-register/index.html';
  else if (path === '/decision-register/governance/')
    relative = 'decision-register/governance/index.html';
  else if (
    [
      '/decision-register/governance/pack.css',
      '/decision-register/governance/governance-pack.md',
      '/decision-register/governance/local-run.md',
      '/decision-register/governance/walkthrough-feedback.csv',
    ].includes(path)
  )
    relative = path.slice(1);
  else if (/^\/decision-register\/[a-zA-Z0-9_-]+\.(mjs|css|html)$/.test(path))
    relative = path.slice(1);
  else if (path === '/frontier/fonts.css') relative = 'fonts.css';
  else if (/^\/frontier\/fonts\/[a-zA-Z0-9_-]+\.(woff2|txt)$/.test(path))
    relative = path.slice(10);
  else return false;
  try {
    const data = await readFile(resolve(ROOT, relative));
    res.writeHead(200, { ...securityHeaders, 'content-type': mime[extname(relative)] });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export async function startDecisionRegisterHttp({ pool, actors, port = 8798 }) {
  if (!Number.isInteger(port) || (port !== 0 && (port < 1024 || port > 65535)))
    throw Error('Invalid port');
  const authenticate = createActorRegistry(actors);
  const reviewerRoster = new Map();
  for (const configured of actors) {
    if (!configured.roles.includes('reviewer')) continue;
    const reviewers = reviewerRoster.get(configured.workspace) ?? [];
    reviewers.push(configured.id);
    reviewerRoster.set(configured.workspace, reviewers);
  }
  const store = createRegisterStore(pool, reviewerRoster);
  if (!(await store.health()))
    throw Error('Apply local decision register migration before starting');
  await store.assertRuntimeRole();
  let origin;
  const server = createServer(async (req, res) => {
    try {
      const host = header(req, 'host');
      const acceptedHosts = [new URL(origin).host, 'localhost:' + new URL(origin).port];
      if (!acceptedHosts.includes(host))
        fail('ORIGIN_REJECTED', 'Loopback host required', 403);
      const requestOrigin = header(req, 'origin');
      if (requestOrigin && !acceptedHosts.map((h) => 'http://' + h).includes(requestOrigin)) {
        fail('ORIGIN_REJECTED', 'Cross-origin request refused', 403);
      }
      if (!req.url.startsWith('/') || req.url.startsWith('//'))
        fail('INVALID_INPUT', 'Invalid request path', 400);
      const url = new URL(req.url, origin);
      if (url.search || url.hash)
        fail('INVALID_INPUT', 'Query parameters are not supported', 400);
      const path = url.pathname,
        method = req.method;
      if (!path.startsWith(PREFIX + '/')) {
        if (method === 'GET' && (await serveUI(path, res))) return;
        fail('NOT_FOUND', 'Route not found', 404);
      }
      if (path === PREFIX + '/health' && method === 'GET') {
        if (!(await store.health()))
          fail('DATABASE_UNAVAILABLE', 'Local research database unavailable', 503);
        return json(res, 200, { status: 'LOCAL_RESEARCH', scope: SCOPE });
      }
      const actor = authenticate(header(req, 'authorization'));
      if (path === PREFIX + '/session' && method === 'GET')
        return json(res, 200, { actor, scope: SCOPE });
      if (path === PREFIX + '/records' && method === 'GET')
        return json(res, 200, await store.list(actor));
      const match = path
        .slice(PREFIX.length)
        .match(/^\/records\/([^/]+)(?:\/(submit|review|publish|export))?$/);
      const id = match?.[1],
        operation = match?.[2];
      if (id && !idPattern.test(id)) fail('NOT_FOUND', 'Record not found', 404);
      if (id && method === 'GET' && !operation)
        return json(res, 200, await store.get(actor, id));
      if (id && method === 'GET' && operation === 'export')
        return json(res, 200, await store.audit(actor, id));
      let action = null;
      if (method === 'POST' && path === PREFIX + '/records') action = 'create';
      else if (id && method === 'PATCH' && !operation) action = 'edit';
      else if (id && method === 'POST' && ['submit', 'review', 'publish'].includes(operation))
        action = operation;
      if (!action) fail('NOT_FOUND', 'Route not found', 404);
      const key = header(req, 'idempotency-key');
      if (typeof key !== 'string' || !keyPattern.test(key)) {
        fail(
          'IDEMPOTENCY_REQUIRED',
          'A unique idempotency key is required for every mutation',
          400,
        );
      }
      const body = await readBody(req);
      const result = await store.mutate(actor, action, id ?? null, body, key);
      return json(res, action === 'create' && !result.replayed ? 201 : 200, result);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof RegisterError) {
        if (error.code === 'BODY_LIMIT') {
          res.setHeader('connection', 'close');
          req.resume();
        }
        return json(res, error.status, {
          error: { code: error.code, message: error.message },
        });
      }
      // No raw database exception, token, URL or input is returned.
      return json(res, 503, {
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Local research workflow unavailable; no successful action is asserted',
        },
      });
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
