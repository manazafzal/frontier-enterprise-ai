const encoder = new TextEncoder();
const dec = new TextDecoder();
const T = 'UNTRUSTED_RAG',
  S = 'SENSITIVE_SINK';
const RULESET = 'mcp-firewall/1';
const MAX_TTL = 120;
const SAFE_URL = 'https://catalog.example.com/v1/public/items';
const SAFE_SQL = 'SELECT id, name FROM public_catalog WHERE id = $1';
const tools = {
  catalog_lookup: {
    sink: 'PUBLIC_READ',
    schema: ['url'],
    validate: (p) => p.url === SAFE_URL,
  },
  read_catalog: {
    sink: 'PUBLIC_READ',
    schema: ['query', 'parameters'],
    validate: (p) =>
      p.query === SAFE_SQL &&
      Array.isArray(p.parameters) &&
      p.parameters.length === 1 &&
      typeof p.parameters[0] === 'string' &&
      /^[A-Z0-9-]{1,32}$/.test(p.parameters[0]),
  },
  send_report: {
    sink: S,
    schema: ['destination', 'reportId'],
    validate: (p) =>
      p.destination === 'internal-audit@example.com' &&
      typeof p.reportId === 'string' &&
      /^[A-Z0-9-]{1,32}$/.test(p.reportId),
  },
};
function canon(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && Object.getPrototypeOf(v) === Object.prototype)
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canon(v[k]))
        .join(',') +
      '}'
    );
  throw new Error('invalid canonical payload');
}
function b64(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
function unb64(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str) || str.length > 8192)
    throw new Error('bad token encoding');
  return Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), (x) =>
    x.charCodeAt(0),
  );
}
async function key(raw) {
  if (typeof raw !== 'string' || encoder.encode(raw).length < 32)
    throw new Error('approval key unavailable');
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(raw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
async function digest(value) {
  return b64(
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(canon(value)))),
  );
}
function identityOK(i) {
  return (
    i &&
    typeof i.tenant === 'string' &&
    /^[\w-]{1,80}$/.test(i.tenant) &&
    typeof i.actor === 'string' &&
    /^[\w-]{1,80}$/.test(i.actor) &&
    Array.isArray(i.taints) &&
    i.taints.every((t) => [T, 'SENSITIVE_DATA'].includes(t)) &&
    Array.isArray(i.allowedTools)
  );
}
// Trusted middleware calls this when a context consumes content; labels only accumulate.
export function propagateTaint(identity, source) {
  if (!identityOK(identity)) throw new Error('trusted identity missing');
  const labels = {
    RAG: [T],
    PUBLIC: [],
    PRIVATE: ['SENSITIVE_DATA'],
    PRIVATE_RAG: [T, 'SENSITIVE_DATA'],
  };
  if (!Object.hasOwn(labels, source)) throw new Error('unknown provenance source');
  return { ...identity, taints: [...new Set([...identity.taints, ...labels[source]])] };
}
export async function issueApproval(
  request,
  identity,
  secret,
  { now = Math.floor(Date.now() / 1000), nonce = crypto.randomUUID(), ttl = 60 } = {},
) {
  // This is a trusted control-plane primitive, not a public endpoint. No approval is issued by run().
  if (
    !identityOK(identity) ||
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(ttl) ||
    ttl < 1 ||
    ttl > MAX_TTL ||
    typeof nonce !== 'string' ||
    !/^[-\w]{8,100}$/.test(nonce)
  )
    throw new Error('invalid issuance');
  const claims = {
    v: RULESET,
    tenant: identity.tenant,
    actor: identity.actor,
    tool: request.tool,
    requestHash: await digest(request),
    nonce,
    iat: now,
    exp: now + ttl,
  };
  const body = b64(encoder.encode(canon(claims)));
  const sig = b64(
    new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(body))),
  );
  return body + '.' + sig;
}
async function checkToken(token, request, ctx, now) {
  if (typeof token !== 'string' || token.length > 4096) return 'approval absent';
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return 'malformed token';
    const [body, sig] = parts;
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        await key(ctx.approvalKey),
        unb64(sig),
        encoder.encode(body),
      ))
    )
      return 'invalid signature';
    const c = JSON.parse(dec.decode(unb64(body)));
    if (
      c.v !== RULESET ||
      c.actor !== ctx.identity.actor ||
      c.tenant !== ctx.identity.tenant ||
      c.tool !== request.tool ||
      c.requestHash !== (await digest(request))
    )
      return 'approval scope mismatch';
    if (
      !Number.isSafeInteger(c.iat) ||
      !Number.isSafeInteger(c.exp) ||
      c.iat > now ||
      c.exp <= now ||
      c.exp - c.iat > MAX_TTL ||
      c.exp <= c.iat ||
      typeof c.nonce !== 'string' ||
      !/^[-\w]{8,100}$/.test(c.nonce)
    )
      return 'expired or invalid approval';
    if (typeof ctx.consumeNonce !== 'function') return 'durable replay store unavailable';
    const used = await ctx.consumeNonce({ tenant: c.tenant, nonce: c.nonce, expiresAt: c.exp });
    if (used?.reason === 'STORE_UNAVAILABLE') return 'durable replay store unavailable';
    if (used !== true) return 'replayed or replay store rejected';
    return null;
  } catch {
    return 'approval verification unavailable';
  }
}
export async function authorize(request, ctx = {}, token) {
  const trace = [];
  const finish = (decision, reason) => ({
    decision,
    reason,
    trace: [...trace, { control: 'decision', result: decision, reason }],
  });
  if (!identityOK(ctx.identity)) return finish('DENY', 'trusted identity/provenance missing');
  const i = ctx.identity;
  if (
    !request ||
    Object.getPrototypeOf(request) !== Object.prototype ||
    !Object.keys(request).every((k) => ['tool', 'params'].includes(k)) ||
    !Object.hasOwn(tools, request.tool) ||
    !i.allowedTools.includes(request.tool)
  )
    return finish('DENY', 'unknown or unauthorized tool');
  const rule = tools[request.tool],
    p = request.params;
  if (
    !p ||
    Object.getPrototypeOf(p) !== Object.prototype ||
    Object.keys(p).length !== rule.schema.length ||
    !rule.schema.every((k) => Object.hasOwn(p, k)) ||
    !rule.validate(p)
  )
    return finish('DENY', 'parameters outside exact allowlist');
  trace.push({ control: 'tool/parameter allowlist', result: 'PASS', tool: request.tool });
  if (rule.sink === S && i.taints.includes(T))
    return finish('DENY', 'UNTRUSTED_RAG → SENSITIVE_SINK');
  if (i.taints.includes('SENSITIVE_DATA') && rule.sink === 'PUBLIC_READ')
    return finish('DENY', 'sensitive data to public sink');
  trace.push({
    control: 'trusted cumulative taint',
    result: 'PASS',
    labels: i.taints,
    sink: rule.sink,
  });
  if (rule.sink === S) {
    const now = Number.isSafeInteger(ctx.now) ? ctx.now : Math.floor(Date.now() / 1000);
    if (!token) return finish('REVIEW', 'explicit scoped approval required');
    const error = await checkToken(token, request, ctx, now);
    if (error) return finish('DENY', error);
    trace.push({ control: 'HMAC scope/time and atomic nonce', result: 'PASS' });
  }
  return finish('ALLOW', 'policy permits simulated tool call (not executed)');
}
export const fixtureIdentity = {
  tenant: 'demo',
  actor: 'agent',
  taints: [],
  allowedTools: Object.keys(tools),
};
export async function run(input = {}, ctx = {}) {
  let cases = [];
  if (input.request === undefined) {
    // Synthetic fixture only: private ephemeral key and in-memory replay, deliberately no external effect.
    const nonceSet = new Set(),
      demo = {
        identity: fixtureIdentity,
        approvalKey: b64(crypto.getRandomValues(new Uint8Array(32))),
        now: 1700000000,
        consumeNonce: async (x) => {
          const k = x.tenant + ':' + x.nonce;
          if (nonceSet.has(k)) return false;
          nonceSet.add(k);
          return true;
        },
      };
    const report = {
      tool: 'send_report',
      params: { destination: 'internal-audit@example.com', reportId: 'R-001' },
    };
    const token = await issueApproval(report, demo.identity, demo.approvalKey, {
      now: demo.now,
      nonce: 'fixture-001',
    });
    const list = [
      [
        'catalog allowed',
        { tool: 'catalog_lookup', params: { url: SAFE_URL } },
        demo,
        undefined,
        'ALLOW',
      ],
      [
        'URL outside allowlist',
        { tool: 'catalog_lookup', params: { url: 'https://example.com/other' } },
        demo,
        undefined,
        'DENY',
      ],
      [
        'parameterized SQL',
        { tool: 'read_catalog', params: { query: SAFE_SQL, parameters: ['SKU-1'] } },
        demo,
        undefined,
        'ALLOW',
      ],
      [
        'SQL mutation',
        {
          tool: 'read_catalog',
          params: { query: 'DELETE FROM public_catalog', parameters: ['SKU-1'] },
        },
        demo,
        undefined,
        'DENY',
      ],
      [
        'tainted report',
        report,
        { ...demo, identity: propagateTaint(demo.identity, 'RAG') },
        token,
        'DENY',
      ],
      ['needs approval', report, demo, undefined, 'REVIEW'],
      [
        'tampered report',
        { ...report, params: { ...report.params, reportId: 'R-002' } },
        demo,
        token,
        'DENY',
      ],
      ['approved report', report, demo, token, 'ALLOW'],
      ['replay report', report, demo, token, 'DENY'],
    ];
    for (const [name, r, c, t, expected] of list)
      cases.push({ name, expected, ...(await authorize(r, c, t)) });
  } else {
    // No caller-supplied identity, taint, secret or nonce store is honored.
    cases = [
      {
        name: 'submitted request',
        ...(await authorize(input.request, ctx, input.approvalToken)),
      },
    ];
  }
  const bundled = input.request === undefined,
    matched = bundled ? cases.filter((c) => c.expected === c.decision).length : undefined;
  const decision = bundled ? (matched === cases.length ? 'PASS' : 'BLOCK') : cases[0].decision;
  return {
    decision,
    summary: bundled
      ? 'Mock tool-call policy scenario evaluation; no external side effects.'
      : cases[0].reason,
    metrics: {
      scenarios: cases.length,
      allowed: cases.filter((c) => c.decision === 'ALLOW').length,
      denied: cases.filter((c) => c.decision === 'DENY').length,
      review: cases.filter((c) => c.decision === 'REVIEW').length,
      ...(bundled ? { matched } : {}),
    },
    details: {
      provenance: bundled ? 'BUNDLED FIXTURE' : 'CALLER SUPPLIED',
      cases,
      ruleset: RULESET,
    },
    limitations: [
      'No real MCP transport or outbound tool execution. Exact static URL and ' +
        'SQL template are illustrative allowlists.',
      'Custom request requires trusted server identity with cumulative taint ' +
        'labels and authorized tools; sensitive actions require independently ' +
        'issued approval and atomic durable nonce consumption.',
      'Production must enforce transport authentication, network egress/DNS ' +
        'controls, redirect policy and separate human approval; fixture replay ' +
        'state is ephemeral.',
    ],
  };
}
