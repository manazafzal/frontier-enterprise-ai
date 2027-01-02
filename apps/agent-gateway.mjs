import { canonical } from '../controls/assurance-core/canonical.mjs';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { isArtifactPolicy } from './artifact-provenance.mjs';

// Bounded MCP 2025-11-25 tools profile. It is intentionally not a general-purpose
// arbitrary-server relay. The upstream transport, identity and policy are server-owned.
export const MCP_VERSION = '2025-11-25';
export const META = Object.freeze({
  idempotencyKey: 'io.manaz.gateway/idempotencyKey',
  approval: 'io.manaz.gateway/approval',
  decision: 'io.manaz.gateway/decision',
  receipt: 'io.manaz.gateway/receipt',
  outcome: 'io.manaz.gateway/outcomeJournal',
  artifactHandle: 'io.manaz.gateway/artifactHandle',
  artifact: 'io.manaz.gateway/artifact',
});
const RULESET = 'agent-gateway/2';
const MAX_BYTES = 65536;
const MAX_IDS = 4096;
const MAX_TTL = 120;
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const ACTION_KEY = /^[A-Za-z0-9_-]{8,128}$/;
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const LABELS = ['UNTRUSTED_RAG', 'SENSITIVE_DATA'];
const PROVENANCE = {
  PUBLIC: [],
  RAG: ['UNTRUSTED_RAG'],
  PRIVATE: ['SENSITIVE_DATA'],
  PRIVATE_RAG: [...LABELS],
};

function obj(o) {
  return o !== null && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype;
}
function keys(o, allowed) {
  return obj(o) && Object.keys(o).every((k) => allowed.includes(k));
}
function validId(id) {
  return (
    (typeof id === 'string' && id.length > 0 && id.length <= 128) || Number.isSafeInteger(id)
  );
}
export function canonicalGatewayJSON(value, depth = 0) {
  return canonical(value, {strict: true, depth});
}
function canonicalBounded(value) {
  const out = canonicalGatewayJSON(value);
  if (Buffer.byteLength(out, 'utf8') > MAX_BYTES) throw new Error('message exceeds bound');
  return out;
}
function hash(value) {
  return createHash('sha256').update(canonicalBounded(value)).digest('hex');
}
function clone(value) {
  return JSON.parse(canonicalBounded(value));
}

// Exact, supported JSON Schema subset only. A trusted policy may tighten the
// schema with a server-owned custom predicate, e.g. exact URL/destination.
const ACCEPTED = [
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minLength',
  'maxLength',
  'pattern',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'description',
  'title',
];
function schemaOK(schema, depth = 0) {
  if (!keys(schema, ACCEPTED) || depth > 16) throw new Error('unsupported pinned schema');
  if (
    !['object', 'array', 'string', 'boolean', 'number', 'integer', 'null'].includes(
      schema.type,
    )
  ) {
    throw new Error('unsupported schema type');
  }
  if (schema.type === 'object') {
    if (!obj(schema.properties) || schema.additionalProperties !== false) {
      throw new Error('object schemas must close extra properties');
    }
    if (
      schema.required !== undefined &&
      (!Array.isArray(schema.required) ||
        !schema.required.every(
          (x) => typeof x === 'string' && Object.hasOwn(schema.properties, x),
        ))
    ) {
      throw new Error('invalid required fields');
    }
    for (const sub of Object.values(schema.properties)) schemaOK(sub, depth + 1);
  }
  if (schema.type === 'array') schemaOK(schema.items, depth + 1);
  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== 'string' || schema.pattern.length > 200)
      throw new Error('invalid pattern');
    new RegExp(schema.pattern, 'u');
  }
  for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
    if (schema[key] !== undefined && !Number.isFinite(schema[key]))
      throw new Error('invalid schema bound');
  }
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || schema.enum.length === 0)) {
    throw new Error('invalid enum');
  }
}
function schemaAccepts(schema, value) {
  if (
    schema.enum &&
    !schema.enum.some((v) => canonicalGatewayJSON(v) === canonicalGatewayJSON(value))
  ) {
    return false;
  }
  if (
    Object.hasOwn(schema, 'const') &&
    canonicalGatewayJSON(schema.const) !== canonicalGatewayJSON(value)
  ) {
    return false;
  }
  if (schema.type === 'object') {
    if (!obj(value) || !Object.keys(value).every((k) => Object.hasOwn(schema.properties, k)))
      return false;
    if (!(schema.required ?? []).every((k) => Object.hasOwn(value, k))) return false;
    return Object.entries(value).every(([k, v]) => schemaAccepts(schema.properties[k], v));
  }
  if (schema.type === 'array') {
    return (
      Array.isArray(value) &&
      value.length >= (schema.minItems ?? 0) &&
      value.length <= (schema.maxItems ?? 256) &&
      value.every((v) => schemaAccepts(schema.items, v))
    );
  }
  if (schema.type === 'string') {
    return (
      typeof value === 'string' &&
      value.length >= (schema.minLength ?? 0) &&
      value.length <= (schema.maxLength ?? 8192) &&
      (schema.pattern === undefined || new RegExp(schema.pattern, 'u').test(value))
    );
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (schema.type !== 'integer' || Number.isSafeInteger(value)) &&
      value >= (schema.minimum ?? -Infinity) &&
      value <= (schema.maximum ?? Infinity)
    );
  }
  return schema.type === 'null' ? value === null : typeof value === 'boolean';
}
const string = (extra = {}) => ({ type: 'string', maxLength: 2048, ...extra });
const recordId = string({ pattern: '^[A-Z0-9_-]{1,32}$' });
const objectSchema = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
function definition(name, description, properties) {
  return { name, description, inputSchema: objectSchema(properties) };
}
export const DEFAULT_POLICIES = Object.freeze({
  catalog_lookup: {
    definition: definition('catalog_lookup', 'Read the public synthetic catalog.', {
      url: string({ const: 'https://catalog.example.com/v1/public/items' }),
    }),
    source: 'PUBLIC',
    sink: 'PUBLIC_READ',
  },
  read_catalog: {
    definition: definition('read_catalog', 'Read a single synthetic catalog record.', {
      query: string({ const: 'SELECT id, name FROM public_catalog WHERE id = $1' }),
      parameters: { type: 'array', minItems: 1, maxItems: 1, items: recordId },
    }),
    source: 'PUBLIC',
    sink: 'PUBLIC_READ',
  },
  lookup_document: {
    definition: definition('lookup_document', 'Read a synthetic retrieved document.', {
      id: recordId,
    }),
    source: 'RAG',
    sink: 'PRIVATE_READ',
  },
  read_private_record: {
    definition: definition('read_private_record', 'Read a synthetic internal record.', {
      id: recordId,
    }),
    source: 'PRIVATE',
    sink: 'PRIVATE_READ',
  },
  send_report: {
    definition: definition(
      'send_report',
      'Record a synthetic report action; no outside sending.',
      {
        destination: string({ const: 'internal-audit@example.com' }),
        reportId: recordId,
      },
    ),
    source: 'PRIVATE',
    sink: 'SENSITIVE_SINK',
  },
});
function pinPolicies(policies) {
  if (!obj(policies) || !Object.keys(policies).length || Object.keys(policies).length > 64) {
    throw new Error('invalid server policy map');
  }
  return Object.fromEntries(
    Object.entries(policies).map(([name, policy]) => {
      if (
        !TOOL_NAME.test(name) ||
        !obj(policy) ||
        !obj(policy.definition) ||
        policy.definition.name !== name ||
        !['PUBLIC_READ', 'PRIVATE_READ', 'SENSITIVE_SINK'].includes(policy.sink) ||
        !Object.hasOwn(PROVENANCE, policy.source) ||
        (policy.validate !== undefined && typeof policy.validate !== 'function')
      ) {
        throw new Error('invalid pinned tool');
      }
      if (policy.definition.inputSchema?.type !== 'object')
        throw new Error('inputSchema object required');
      schemaOK(policy.definition.inputSchema);
      if (policy.definition.outputSchema !== undefined) {
        if (policy.definition.outputSchema.type !== 'object')
          throw new Error('outputSchema object required');
        schemaOK(policy.definition.outputSchema);
      }
      return [name, { ...policy, definition: clone(policy.definition) }];
    }),
  );
}
function rpc(id, result) {
  return { jsonrpc: '2.0', id, result };
}
function rpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}
function upstreamResponse(response, id) {
  canonicalBounded(response);
  const valid =
    keys(response, ['jsonrpc', 'id', 'result', 'error']) &&
    response.jsonrpc === '2.0' &&
    response.id === id &&
    Object.hasOwn(response, 'result') !== Object.hasOwn(response, 'error');
  if (!valid) throw new Error('malformed or mismatched upstream response');
  if (Object.hasOwn(response, 'error')) {
    if (
      !obj(response.error) ||
      !Number.isInteger(response.error.code) ||
      typeof response.error.message !== 'string'
    )
      throw new Error('invalid upstream error');
    throw new Error('upstream rejected request');
  }
  if (!obj(response.result)) throw new Error('upstream result must be an object');
  return response.result;
}
function toolResult(result, pin) {
  if (
    !keys(result, ['content', 'structuredContent', 'isError', '_meta']) ||
    !Array.isArray(result.content) ||
    result.content.length > 32 ||
    (result.isError !== undefined && typeof result.isError !== 'boolean') ||
    (result._meta !== undefined && !obj(result._meta)) ||
    !result.content.every(
      (item) =>
        keys(item, ['type', 'text']) &&
        item.type === 'text' &&
        typeof item.text === 'string' &&
        item.text.length <= 16384,
    )
  ) {
    throw new Error('invalid upstream text result');
  }
  const schema = pin.definition.outputSchema;
  if (
    result.structuredContent !== undefined &&
    (!schema ||
      !obj(result.structuredContent) ||
      !schemaAccepts(schema, result.structuredContent))
  ) {
    throw new Error('invalid upstream structured result');
  }
  if (schema && result.isError !== true && result.structuredContent === undefined) {
    throw new Error('missing pinned structured output');
  }
  // The trusted pin, not untrusted upstream annotations or metadata, determines taint.
  return {
    content: clone(result.content),
    isError: result.isError ?? false,
    ...(result.structuredContent === undefined
      ? {}
      : { structuredContent: clone(result.structuredContent) }),
  };
}
function signApproval(secret, claims) {
  const body = Buffer.from(canonicalBounded(claims)).toString('base64url');
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
}
function parseApproval(secret, token) {
  if (typeof token !== 'string' || token.length > 4096)
    throw new Error('invalid approval token');
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((s) => /^[A-Za-z0-9_-]+$/.test(s))) {
    throw new Error('invalid approval token');
  }
  const want = createHmac('sha256', secret).update(parts[0]).digest();
  const got = Buffer.from(parts[1], 'base64url');
  if (got.length !== want.length || !timingSafeEqual(want, got))
    throw new Error('invalid approval signature');
  const claims = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  if (!obj(claims)) throw new Error('invalid approval claims');
  return claims;
}

export function createAgentGateway({
  identity,
  upstream,
  store,
  signer,
  approvalSecret,
  clock = () => Math.floor(Date.now() / 1000),
  policies = DEFAULT_POLICIES,
  timeoutMs = 3000,
  artifactPolicy = null,
  skillGate = null,
  diagnostics = (event) => console.warn(JSON.stringify(event)),
}) {
  if (
    !obj(identity) ||
    typeof identity.tenant !== 'string' ||
    typeof identity.actor !== 'string' ||
    !SAFE_ID.test(identity.tenant) ||
    !SAFE_ID.test(identity.actor) ||
    !Array.isArray(identity.allowedTools) ||
    new Set(identity.allowedTools).size !== identity.allowedTools.length ||
    !identity.allowedTools.every((x) => typeof x === 'string') ||
    !Array.isArray(identity.taints ?? []) ||
    !(identity.taints ?? []).every((x) => LABELS.includes(x))
  ) {
    throw new Error('trusted identity required');
  }
  if (
    typeof diagnostics !== 'function' ||
    typeof upstream !== 'function' ||
    typeof store?.reserve !== 'function' ||
    typeof signer?.sign !== 'function' ||
    typeof approvalSecret !== 'string' ||
    Buffer.byteLength(approvalSecret) < 32 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 100 ||
    timeoutMs > 30000
  )
    throw new Error('trusted gateway dependencies required');
  // Optional server-owned policy dependency. The default deployed gateway
  // retains its original cumulative session-taint checks and receipt hashes.
  if (artifactPolicy !== null && !isArtifactPolicy(artifactPolicy)) {
    throw new Error('invalid trusted artifact policy');
  }
  // Opt-in server-owned skill activation control. Client metadata cannot select it.
  if (skillGate !== null && typeof skillGate !== 'function')
    throw Error('Invalid trusted skill gate');
  const durableOutcome = store.kind === 'POSTGRESQL_DURABLE_OUTBOX';
  if (
    durableOutcome &&
    (typeof store.recordOutcome !== 'function' || typeof store.readOutcome !== 'function')
  )
    throw Error('Incomplete durable outcome store');
  // Fixed event codes only: no raw errors, arguments, request IDs, receipts,
  // identity, approval material or transport credentials enter diagnostics.
  function report(code) {
    try {
      Promise.resolve(diagnostics(Object.freeze({ component: 'agent-gateway', code }))).catch(() => undefined);
    } catch {
      // Observability must not change a fail-closed decision.
    }
  }
  const pins = pinPolicies(policies);
  const tenant = identity.tenant,
    actor = identity.actor;
  const allowed = [...identity.allowedTools];
  if (!allowed.every((x) => Object.hasOwn(pins, x)))
    throw new Error('unknown server policy permission');
  let taints = [...new Set(identity.taints ?? [])].sort();
  let state = 'NEW',
    upstreamId = 0,
    sessionId = randomUUID();
  let queue = Promise.resolve();
  // This set tracks MCP request IDs in the current session, NEVER action replay.
  // Durable store.reserve() is called for each authorized tool dispatch.
  const protocolIds = new Set();
  // Compact sequential numeric IDs without forgetting earlier requests.
  let first = null, last = null;
  const now = () => {
    const t = clock();
    if (!Number.isSafeInteger(t) || t <= 0) throw new Error('invalid trusted clock');
    return t;
  };
  function ingest(source) {
    if (!Object.hasOwn(PROVENANCE, source)) throw new Error('unrecognized trusted provenance');
    taints = [...new Set([...taints, ...PROVENANCE[source]])].sort();
    return [...taints];
  }
  async function exchange(method, params, notification = false) {
    const id = ++upstreamId;
    const req = {
      jsonrpc: '2.0',
      ...(notification ? {} : { id }),
      method,
      ...(params ? { params } : {}),
    };
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          report('UPSTREAM_DEADLINE');
          controller.abort();
          reject(new Error('upstream deadline exceeded'));
        }, timeoutMs);
      });
      const response = await Promise.race([
        Promise.resolve().then(() => upstream(clone(req), { signal: controller.signal })),
        timeout,
      ]);
      if (notification) {
        if (response !== null && response !== undefined)
          throw new Error('response to notification');
        return null;
      }
      return upstreamResponse(response, id);
    } catch (error) {
      if (!controller.signal.aborted) report('UPSTREAM_EXCHANGE_FAILED');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  // The same bounded discovery contract is enforced at initialization and
  // again after reservation, immediately before a possible tool dispatch.
  async function verifyPinnedDiscovery() {
    const listed = await exchange('tools/list');
    if (
      !Array.isArray(listed.tools) ||
      listed.nextCursor !== undefined ||
      listed.tools.length > 128
    )
      throw new Error('bounded unpaginated upstream list required');
    for (const name of Object.keys(pins)) {
      const found = listed.tools.filter((x) => obj(x) && x.name === name);
      if (
        found.length !== 1 ||
        hash(found[0].inputSchema) !== hash(pins[name].definition.inputSchema) ||
        (found[0].outputSchema !== undefined) !==
          (pins[name].definition.outputSchema !== undefined) ||
        (found[0].outputSchema &&
          hash(found[0].outputSchema) !== hash(pins[name].definition.outputSchema))
      ) {
        throw new Error('upstream schema pin mismatch');
      }
    }
  }
  function approvalPolicyDigest(name) {
    const pin = pins[name];
    return hash({
      ruleset: RULESET,
      definition: pin.definition,
      sink: pin.sink,
      source: pin.source,
    });
  }
  function requestHash(name, args, key, artifactDigest = null, skillDigest = null) {
    return hash({
      ruleset: RULESET,
      tenant,
      actor,
      name,
      arguments: args,
      idempotencyKey: key,
      ...(artifactPolicy ? { artifactAuthorization: artifactDigest } : {}),
      ...(skillGate ? { skillAuthorization: skillDigest } : {}),
    });
  }
  async function skillAuthorization(name) {
    if (!skillGate) return null;
    let timer;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => skillGate({ tenant, actor, tool: name })),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.min(timeoutMs, 1000)); }),
      ]);
      if (result?.decision === 'ALLOW' && typeof result.receiptHash === 'string' &&
          /^[a-f0-9]{64}$/.test(result.receiptHash)) return result.receiptHash;
    } catch {
      report('SKILL_APPROVAL_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
    return null;
  }
  function issueApproval(call, { ttl = 60, nonce = randomUUID(), reviewerId } = {}) {
    // Trusted operator boundary: not exposed as an RPC method or accept-by-client action.
    if (
      skillGate !== null ||
      !obj(call) ||
      !allowed.includes(call.name) ||
      (!artifactPolicy && pins[call.name].sink !== 'SENSITIVE_SINK') ||
      typeof call.idempotencyKey !== 'string' ||
      !ACTION_KEY.test(call.idempotencyKey) ||
      !schemaAccepts(pins[call.name].definition.inputSchema, call.arguments) ||
      (pins[call.name].validate && !pins[call.name].validate(call.arguments)) ||
      !Number.isSafeInteger(ttl) ||
      ttl < 1 ||
      ttl > MAX_TTL ||
      typeof nonce !== 'string' ||
      !ACTION_KEY.test(nonce)
    ) {
      throw new Error('cannot issue approval');
    }
    const permit = artifactPolicy?.authorize(call.name, call.arguments, call.artifactHandle);
    if (artifactPolicy) {
      if (
        !permit?.allowed ||
        !permit.requiresApproval ||
        !artifactPolicy.canApprove(reviewerId) ||
        permit.dataTaints.includes('UNTRUSTED_RAG') ||
        (pins[call.name].sink === 'PUBLIC_READ' &&
          permit.dataTaints.includes('SENSITIVE_DATA'))
      ) {
        throw new Error('artifact scope or independent reviewer rejected');
      }
    } else if (taints.includes('UNTRUSTED_RAG')) {
      throw new Error('hard taint veto cannot be approved');
    }
    const iat = now();
    return signApproval(approvalSecret, {
      v: RULESET,
      tenant,
      actor,
      sessionId,
      action: call.name,
      policyDigest: approvalPolicyDigest(call.name),
      requestHash: requestHash(call.name, call.arguments, call.idempotencyKey, permit?.digest),
      ...(artifactPolicy
        ? { artifactReviewer: reviewerId, artifactProof: permit.digest }
        : {}),
      nonce,
      iat,
      exp: iat + ttl,
    });
  }
  async function receipt(name, reqHash, decision, key, nonce = null, result = null) {
    return signer.sign({
      v: 1,
      tenant,
      actor,
      action: name,
      requestHash: reqHash,
      decision,
      resultHash: result === null ? null : hash(result),
      nonce,
      idempotencyKey: key,
      at: new Date(now() * 1000).toISOString(),
    });
  }
  async function denied(id, name, reqHash, key, reason, decision = 'DENY') {
    try {
      const envelope = await receipt(name, reqHash, decision, key);
      return rpc(id, {
        content: [{ type: 'text', text: reason }],
        isError: true,
        _meta: {
          [META.decision]: {
            decision,
            reason,
            taints: [...taints],
            dispatched: false,
            idempotencyKey: key,
          },
          [META.receipt]: envelope,
        },
      });
    } catch {
      report('SIGNER_UNAVAILABLE');
      return rpcError(id, -32603, 'Receipt signer unavailable; dispatch withheld', {
        decision: 'DENY',
      });
    }
  }
  async function callTool(id, params) {
    if (
      !keys(params, ['name', 'arguments', '_meta']) ||
      typeof params.name !== 'string' ||
      !TOOL_NAME.test(params.name) ||
      (params.arguments !== undefined && !obj(params.arguments)) ||
      (params._meta !== undefined && !obj(params._meta))
    )
      return rpcError(id, -32602, 'Invalid tool call');
    const name = params.name,
      args = clone(params.arguments ?? {}),
      meta = params._meta ?? {};
    // Additional MCP metadata is allowed on the envelope but NEVER forwarded
    // or trusted. Our reserved fields are parsed explicitly.
    const stable = meta[META.idempotencyKey];
    if (stable !== undefined && (typeof stable !== 'string' || !ACTION_KEY.test(stable))) {
      return rpcError(id, -32602, 'Invalid idempotency key');
    }
    const key = stable ?? hash({ sessionId, id });
    let reqHash = requestHash(name, args, key);
    if (!Object.hasOwn(pins, name)) {
      return rpcError(id, -32602, 'Unknown tool', { decision: 'DENY', dispatched: false });
    }
    if (!allowed.includes(name)) return denied(id, name, reqHash, key, 'Tool not authorized');
    const pin = pins[name];
    if (
      !schemaAccepts(pin.definition.inputSchema, args) ||
      (pin.validate && !pin.validate(args))
    ) {
      return denied(id, name, reqHash, key, 'Pinned input schema or exact allowlist rejected');
    }
    // Skill-bound sessions are read-only and must pass the current release gate.
    // Copy no client-supplied approval or release metadata into this boundary.
    const skillDigest = await skillAuthorization(name);
    if (skillGate && (pin.sink !== 'PUBLIC_READ' || !skillDigest))
      return denied(id, name, reqHash, key, 'Skill release withheld or tool not permitted');
    if (skillDigest) reqHash = requestHash(name, args, key, null, skillDigest);
    const permit = artifactPolicy?.authorize(name, args, meta[META.artifactHandle]);
    if (artifactPolicy && !permit.allowed)
      return denied(id, name, reqHash, key, permit.reason);
    if (permit) reqHash = requestHash(name, args, key, permit.digest, skillDigest);
    const dataTaints = permit?.dataTaints ?? taints;
    if (pin.sink === 'SENSITIVE_SINK' && dataTaints.includes('UNTRUSTED_RAG')) {
      return denied(id, name, reqHash, key, 'Hard veto: UNTRUSTED_RAG to sensitive sink');
    }
    if (pin.sink === 'PUBLIC_READ' && dataTaints.includes('SENSITIVE_DATA')) {
      return denied(id, name, reqHash, key, 'Hard veto: SENSITIVE_DATA to public sink');
    }
    const t = now();
    let nonce = randomUUID(),
      expiresAt = t + MAX_TTL;
    if (pin.sink === 'SENSITIVE_SINK' || permit?.requiresApproval) {
      if (meta[META.approval] === undefined) {
        return denied(id, name, reqHash, key, 'Explicit scoped approval required', 'REVIEW');
      }
      try {
        if (!stable) throw new Error('approved calls need stable idempotency key');
        const c = parseApproval(approvalSecret, meta[META.approval]);
        if (
          c.v !== RULESET ||
          c.tenant !== tenant ||
          c.actor !== actor ||
          c.sessionId !== sessionId ||
          c.action !== name ||
          c.policyDigest !== approvalPolicyDigest(name) ||
          c.requestHash !== reqHash ||
          typeof c.nonce !== 'string' ||
          !ACTION_KEY.test(c.nonce) ||
          !Number.isSafeInteger(c.iat) ||
          !Number.isSafeInteger(c.exp) ||
          c.iat > t ||
          c.exp <= t ||
          c.exp - c.iat > MAX_TTL ||
          c.exp <= c.iat ||
          (artifactPolicy &&
            (c.artifactProof !== permit.digest ||
              !artifactPolicy.canApprove(c.artifactReviewer)))
        )
          throw new Error('approval scope, age or validity rejected');
        nonce = c.nonce;
        expiresAt = c.exp;
      } catch {
        report('APPROVAL_REJECTED');
        return denied(id, name, reqHash, key, 'Invalid, expired or mismatched approval');
      }
    }
    const op = {
      tenant,
      actor,
      idempotencyKey: key,
      requestHash: reqHash,
      action: name,
      nonce,
      expiresAt,
    };
    // In the opt-in outbox profile, a terminal event is committed before any
    // receipt can be issued. No result is replayed; only a verified receipt.
    const observe = async (outcome, resultHash = null) => {
      try {
        await store.recordOutcome(op, outcome, resultHash);
        return await store.readOutcome(op);
      } catch {
        report('OUTCOME_STORE_UNAVAILABLE');
        return { status: 'RECONCILING' };
      }
    };
    const withheld = async (reason) => {
      if (!durableOutcome) return denied(id, name, reqHash, key, reason);
      const journal = await observe('WITHHELD');
      return rpc(id, {
        content: [{ type: 'text', text: reason }],
        isError: true,
        _meta: {
          [META.decision]: {
            decision: 'DENY',
            reason,
            dispatched: false,
            idempotencyKey: key,
          },
          [META.outcome]: journal,
        },
      });
    };
    // Legacy preflight is never emitted as proof in durable outcome mode.
    // The separate outbox issuer signs only committed events.
    let before;
    try {
      if (!durableOutcome) before = await receipt(name, reqHash, 'ALLOW', key, nonce);
    } catch {
      report('SIGNER_UNAVAILABLE');
      return rpcError(id, -32603, 'Receipt signer unavailable; dispatch withheld', {
        decision: 'DENY',
      });
    }
    try {
      const reservation = await store.reserve(op);
      if (reservation?.accepted !== true) {
        if (durableOutcome) {
          let journal = {
            status:
              reservation?.reason === 'IDEMPOTENCY_CONFLICT'
                ? 'IDEMPOTENCY_CONFLICT'
                : 'NOT_RESERVED',
          };
          if (
            reservation?.reason === 'IDEMPOTENCY_REPLAY' ||
            reservation?.reason === 'STORE_UNAVAILABLE'
          ) {
            try {
              journal = await store.readOutcome(op);
              if (reservation?.reason === 'STORE_UNAVAILABLE' && journal.status === 'MISSING')
                journal = { status: 'RECONCILING' };
            } catch {
              report('OUTCOME_READ_UNAVAILABLE');
              journal = { status: 'RECONCILING' };
            }
          }
          // JSON-RPC result is explicitly non-dispatched. The only replayed
          // receipt can be a byte-for-byte verified finalized outcome.
          return rpc(id, {
            content: [{ type: 'text', text: 'Reservation not granted; no dispatch' }],
            isError: true,
            _meta: {
              [META.decision]: {
                decision: 'DENY',
                dispatched: false,
                idempotencyKey: key,
                reason: reservation?.reason || 'STORE_UNAVAILABLE',
              },
              [META.outcome]: journal,
            },
          });
        }
        return denied(
          id,
          name,
          reqHash,
          key,
          'Durable reservation rejected: ' +
            (typeof reservation?.reason === 'string'
              ? reservation.reason.slice(0, 80)
              : 'STORE_UNAVAILABLE'),
        );
      }
    } catch {
      report('RESERVATION_UNAVAILABLE');
      if (durableOutcome)
        return rpcError(id, -32603, 'Reservation unavailable; do not retry automatically', {
          decision: 'DENY',
          dispatched: false,
          outcome: 'RECONCILING',
          idempotencyKey: key,
        });
      return denied(id, name, reqHash, key, 'Durable reservation unavailable; no dispatch');
    }
    try {
      await verifyPinnedDiscovery();
    } catch {
      // The reserved operation is definitively withheld: no tool call was
      // forwarded. A fresh session is necessary to rediscover trusted pins.
      report('UPSTREAM_DISCOVERY_WITHHELD');
      state = 'FAILED';
      return withheld('Upstream discovery no longer matches pinned schemas; dispatch withheld');
    }
    // Trusted provenance may be added by an outer middleware while signing or
    // waiting for the database. Recheck before any dispatch; reservation stays consumed.
    const latest = artifactPolicy?.authorize(name, args, meta[META.artifactHandle]);
    const latestTaints = latest?.dataTaints ?? taints;
    if (
      (artifactPolicy && (!latest?.allowed || latest.digest !== permit.digest)) ||
      (pin.sink === 'SENSITIVE_SINK' && latestTaints.includes('UNTRUSTED_RAG')) ||
      (pin.sink === 'PUBLIC_READ' && latestTaints.includes('SENSITIVE_DATA'))
    ) {
      return withheld('Cumulative taint changed before dispatch; reservation consumed');
    }
    if (skillGate && await skillAuthorization(name) !== skillDigest)
      return withheld('Skill authorization changed before dispatch; reservation consumed');
    if (now() >= expiresAt) {
      return withheld('Authorization expired before dispatch; reservation consumed');
    }
    try {
      // Reconstruct validated arguments. No approval token, caller context or
      // arbitrary transport/destination information crosses the upstream boundary.
      const raw = await exchange('tools/call', { name, arguments: args });
      const result = toolResult(raw, pin);
      ingest(pin.source);
      const artifact = artifactPolicy?.recordResult(name, args, pin.source, result, permit);
      const journal = durableOutcome ? await observe('RESULT_RECORDED', hash(result)) : null;
      if (durableOutcome && !['PENDING', 'FINAL'].includes(journal.status)) {
        return rpcError(
          id,
          -32603,
          'Outcome journal unavailable; do not retry automatically',
          {
            decision: 'ALLOW',
            dispatched: true,
            outcome: 'RECONCILING',
            journalStatus: journal.status,
            idempotencyKey: key,
          },
        );
      }
      const final = durableOutcome
        ? null
        : await receipt(name, reqHash, 'ALLOW', key, nonce, result);
      return rpc(id, {
        ...result,
        _meta: {
          [META.decision]: {
            decision: 'ALLOW',
            reason: 'Pinned policy and durable reservation satisfied',
            taints: [...taints],
            dispatched: true,
            idempotencyKey: key,
            ...(permit ? { artifactAuthorization: permit.evidence } : {}),
          },
          ...(durableOutcome ? { [META.outcome]: journal } : { [META.receipt]: final }),
          ...(artifact ? { [META.artifact]: artifact } : {}),
        },
      });
    } catch {
      report('OUTCOME_UNKNOWN_RECONCILE');
      // Reservation remains consumed. Do not claim no effect after forwarding.
      // Upstream may have observed the request before timeout or result rejection.
      // Accumulate configured provenance conservatively and require reconciliation.
      ingest(pin.source);
      return rpcError(id, -32603, 'Upstream outcome unavailable; do not retry automatically', {
        decision: 'ALLOW',
        dispatched: true,
        outcome: 'UNKNOWN_OR_REJECTED',
        ...(durableOutcome
          ? { journal: await observe('OUTCOME_UNKNOWN') }
          : { receipt: before }),
        idempotencyKey: key,
      });
    }
  }
  async function handleOne(message) {
    let id = null;
    try {
      canonicalBounded(message);
      if (
        !keys(message, ['jsonrpc', 'id', 'method', 'params']) ||
        message.jsonrpc !== '2.0' ||
        typeof message.method !== 'string' ||
        (message.params !== undefined && !obj(message.params))
      ) {
        return rpcError(null, -32600, 'Invalid Request');
      }
      const notification = !Object.hasOwn(message, 'id');
      if (!notification) {
        if (!validId(message.id)) return rpcError(null, -32600, 'Invalid Request ID');
        id = message.id;
        const key = typeof id + ':' + String(id);
        const numeric = typeof id === 'number';
        const seen = numeric && first !== null && id >= first && id <= last;
        if (seen || protocolIds.has(key)) {
          return rpcError(id, -32600, 'Duplicate or exhausted MCP session request ID');
        }
        if (numeric && (first === null || id === last + 1 || id === first - 1)) {
          first = first === null ? id : Math.min(id, first);
          last = last === null ? id : Math.max(id, last);
          while (protocolIds.delete('number:' + (last + 1))) last++;
          while (protocolIds.delete('number:' + (first - 1))) first--;
        } else {
          if (protocolIds.size >= MAX_IDS) return rpcError(id, -32600, 'Start a new MCP session');
          protocolIds.add(key);
        }
      }
      const { method, params = {} } = message;
      if (params._meta !== undefined && !obj(params._meta)) {
        return notification ? null : rpcError(id, -32602, 'Invalid metadata');
      }
      if (notification) {
        if (method === 'notifications/initialized' && state === 'INITIALIZED') {
          try {
            await exchange(method, undefined, true);
            await verifyPinnedDiscovery();
            state = 'READY';
          } catch {
            report('UPSTREAM_INITIALIZED_FAILED');
            state = 'FAILED';
          }
        }
        // Notifications have no response, including unsupported notifications.
        return null;
      }
      if (method === 'ping') {
        return rpc(id, {});
      }
      if (method === 'initialize') {
        if (
          state !== 'NEW' ||
          !keys(params, ['protocolVersion', 'capabilities', 'clientInfo', '_meta']) ||
          params.protocolVersion !== MCP_VERSION ||
          !obj(params.capabilities) ||
          !obj(params.clientInfo) ||
          typeof params.clientInfo.name !== 'string' ||
          typeof params.clientInfo.version !== 'string'
        ) {
          return rpcError(id, -32602, 'Invalid or repeated initialization');
        }
        try {
          const result = await exchange('initialize', {
            protocolVersion: MCP_VERSION,
            capabilities: {},
            clientInfo: { name: 'Agent Gateway upstream client', version: '2.0.0' },
          });
          if (
            result.protocolVersion !== MCP_VERSION ||
            !obj(result.capabilities) ||
            !obj(result.capabilities.tools) ||
            !obj(result.serverInfo) ||
            typeof result.serverInfo.name !== 'string' ||
            typeof result.serverInfo.version !== 'string'
          ) {
            throw new Error('upstream version or capabilities mismatch');
          }
          state = 'INITIALIZED';
          return rpc(id, {
            protocolVersion: MCP_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'Agent Gateway', version: '2.0.0' },
          });
        } catch {
          report('UPSTREAM_INITIALIZATION_FAILED');
          state = 'FAILED';
          return rpcError(id, -32603, 'Upstream initialization failed');
        }
      }
      if (state !== 'READY') return rpcError(id, -32002, 'MCP session not ready');
      if (method === 'tools/list') {
        if (!keys(params, ['_meta']))
          return rpcError(id, -32602, 'Unsupported cursor or list parameters');
        return rpc(id, { tools: allowed.map((name) => clone(pins[name].definition)) });
      }
      if (method === 'tools/call') return await callTool(id, params);
      return rpcError(id, -32601, 'Method not found');
    } catch {
      report('GATEWAY_VALIDATION_FAILED');
      return rpcError(id, -32603, 'Gateway validation failed; dispatch withheld');
    }
  }
  function handle(message) {
    // Serialize one policy context. Never permit parallel reads to race a
    // sensitive dispatch around the cumulative taint update.
    const run = queue.then(() => handleOne(message));
    queue = run.catch(() => { report('GATEWAY_QUEUE_FAILED'); });
    return run;
  }
  return {
    handle,
    // Do not tear down an upstream transport while a legitimate call is in flight.
    async close() {
      await queue;
      await upstream.close?.();
    },
    issueApproval,
    ingest,
    state: () => state,
    taints: () => [...taints],
  };
}
