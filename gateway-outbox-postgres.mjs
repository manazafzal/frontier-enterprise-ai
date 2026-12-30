import { createHash, createPublicKey, createPrivateKey, sign, verify } from 'node:crypto';

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const KEY = /^[A-Za-z0-9_-]{8,128}$/;
const HEX = /^[0-9a-f]{64}$/;
const TOOL = /^[A-Za-z0-9_.-]{1,128}$/;
const OUTCOMES = ['RESULT_RECORDED', 'WITHHELD', 'OUTCOME_UNKNOWN'];
const FAILURE = [
  'REPLAY',
  'IDEMPOTENCY_REPLAY',
  'IDEMPOTENCY_CONFLICT',
  'EXPIRED',
  'INVALID_RESERVATION',
  'STORE_UNAVAILABLE',
  'KEY_UNAVAILABLE',
];
const sha = (t) => createHash('sha256').update(t).digest('hex');
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const scope = (p) =>
  p &&
  matches(p.tenant, ID) &&
  matches(p.actor, ID) &&
  matches(p.idempotencyKey, KEY) &&
  matches(p.requestHash, HEX);
const fields = [
  'action',
  'actor',
  'authorizedAt',
  'idempotencyKey',
  'keyValidFrom',
  'kid',
  'outcome',
  'purpose',
  'recordedAt',
  'requestHash',
  'resultHash',
  'tenant',
  'v',
];
const validDate = (x) =>
  typeof x === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString() === x;
const exactObject = (p, keys) =>
  p &&
  Object.getPrototypeOf(p) === Object.prototype &&
  Object.keys(p).length === keys.length &&
  keys.every((k) => Object.hasOwn(p, k));

// The SQL creates these same explicitly ordered scalar bytes. No arbitrary
// nested JSON or floating-point encoding; not an RFC 8785 general serializer.
export function canonicalOutcomeReceipt(p) {
  if (
    !exactObject(p, fields) ||
    p.v !== 2 ||
    p.purpose !== 'gateway-outcome' ||
    !scope(p) ||
    !matches(p.action, TOOL) ||
    !matches(p.kid, HEX) ||
    !OUTCOMES.includes(p.outcome) ||
    !validDate(p.authorizedAt) ||
    !validDate(p.keyValidFrom) ||
    !validDate(p.recordedAt) ||
    p.keyValidFrom > p.authorizedAt ||
    p.authorizedAt > p.recordedAt ||
    (p.outcome === 'RESULT_RECORDED' ? !matches(p.resultHash, HEX) : p.resultHash !== null)
  )
    throw Error('Invalid closed outcome receipt schema');
  return JSON.stringify(Object.fromEntries(fields.map((k) => [k, p[k]])));
}
export function parseOutcomeReceipt(wire) {
  if (typeof wire !== 'string' || Buffer.byteLength(wire, 'utf8') > 4096)
    throw Error('Receipt byte bound');
  const p = JSON.parse(wire);
  if (canonicalOutcomeReceipt(p) !== wire) throw Error('Non-canonical or ambiguous receipt');
  return p;
}
export function createOutcomeSigner(privateKey) {
  const key = privateKey?.type === 'private' ? privateKey : createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ed25519')
    throw Error('Outcome v2 requires trusted Ed25519 signer');
  const publicKey = createPublicKey(key);
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  const kid = sha(raw),
    publicHex = raw.toString('hex');
  return Object.freeze({
    kid,
    publicHex,
    sign(payload) {
      if (parseOutcomeReceipt(payload).kid !== kid) throw Error('Outcome key mismatch');
      const bytes = Buffer.from(payload, 'utf8');
      const signature = sign(null, bytes, key).toString('base64url');
      if (!verify(null, bytes, publicKey, Buffer.from(signature, 'base64url')))
        throw Error('Signature self-check');
      return signature;
    },
  });
}
// Material must be independently pinned/trusted; the DB-returned material is not
// accepted as self-authenticating. A revoked key is policy-denied by caller.
export function verifyOutcomeReceipt(envelope, pinnedPublicHex) {
  try {
    if (
      !envelope ||
      envelope.status !== 'FINAL' ||
      envelope.keyRevoked !== false ||
      !matches(pinnedPublicHex, HEX) ||
      envelope.publicHex !== pinnedPublicHex
    )
      return false;
    const p = parseOutcomeReceipt(envelope.payload),
      raw = Buffer.from(pinnedPublicHex, 'hex');
    if (
      p.kid !== envelope.kid ||
      sha(raw) !== envelope.kid ||
      typeof envelope.signature !== 'string' ||
      !/^[A-Za-z0-9_-]{86}$/.test(envelope.signature)
    )
      return false;
    const signature = Buffer.from(envelope.signature, 'base64url');
    if (signature.length !== 64 || signature.toString('base64url') !== envelope.signature)
      return false;
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
      format: 'jwk',
    });
    return verify(null, Buffer.from(envelope.payload, 'utf8'), key, signature);
  } catch {
    return false;
  }
}

const one = async (q, statement, values) => {
  const res = await q.query(statement, values);
  if (
    !Array.isArray(res?.rows) ||
    res.rows.length !== 1 ||
    !Object.hasOwn(res.rows[0], 'value')
  )
    throw Error('Invalid database response');
  return res.rows[0].value;
};
const scopeArgs = (p) => {
  if (!scope(p)) throw Error('Invalid trusted operation identity');
  return [p.tenant, p.actor, p.idempotencyKey, p.requestHash];
};
const resultOf = (accepted, reason) => ({ accepted, reason });

// Must be an authenticated trusted gateway transport's dedicated runtime pool,
// run each command in autocommit. Never bind these methods to an HTTP caller.
export function createOutboxGatewayStore(queryable, { kid, trustedKeys }) {
  const keyPins = trustedKeys instanceof Map ? new Map(trustedKeys) : null;
  if (
    !keyPins ||
    keyPins.size > 16 ||
    [...keyPins].some(
      ([id, raw]) =>
        !matches(id, HEX) || !matches(raw, HEX) || sha(Buffer.from(raw, 'hex')) !== id,
    )
  )
    throw Error('Invalid pinned key registry');
  if (
    typeof queryable?.query !== 'function' ||
    !matches(kid, HEX) ||
    !(trustedKeys instanceof Map) ||
    !matches(keyPins.get(kid), HEX)
  )
    throw Error('Trusted outcome configuration required');
  return Object.freeze({
    kind: 'POSTGRESQL_DURABLE_OUTBOX',
    async reserve(input) {
      try {
        const [tenant, actor, key, hash] = scopeArgs(input);
        if (
          !matches(input.action, TOOL) ||
          (input.nonce === null) !== (input.expiresAt === null) ||
          !(input.nonce === null || matches(input.nonce, KEY)) ||
          !(input.expiresAt === null || Number.isSafeInteger(input.expiresAt))
        )
          return resultOf(false, 'INVALID_RESERVATION');
        const reason = await one(
          queryable,
          'SELECT agent_gateway_private.reserve_outcome($1,$2,$3,$4,$5,$6,$7,$8) AS value',
          [tenant, actor, key, hash, input.nonce, input.expiresAt, input.action, kid],
        );
        if (reason === 'RESERVED') return resultOf(true, reason);
        return resultOf(false, FAILURE.includes(reason) ? reason : 'STORE_UNAVAILABLE');
      } catch {
        return resultOf(false, 'STORE_UNAVAILABLE');
      }
    },
    async recordOutcome(input, outcome, resultHash = null) {
      if (
        !OUTCOMES.includes(outcome) ||
        (outcome === 'RESULT_RECORDED' ? !matches(resultHash, HEX) : resultHash !== null)
      )
        throw Error('Invalid terminal observation');
      const status = await one(
        queryable,
        'SELECT agent_gateway_private.record_outcome($1,$2,$3,$4,$5,$6) AS value',
        [...scopeArgs(input), outcome, resultHash],
      );
      if (!['PENDING', 'FINAL'].includes(status))
        throw Error('Terminal observation not committed: ' + status);
      return status;
    },
    async readOutcome(input) {
      const result = await one(
        queryable,
        'SELECT agent_gateway_private.read_outcome($1,$2,$3,$4) AS value',
        scopeArgs(input),
      );
      if (result?.status === 'FINAL') {
        if (!verifyOutcomeReceipt(result, keyPins.get(result.kid)))
          return { status: 'UNTRUSTED_RECEIPT' };
        const receipt = parseOutcomeReceipt(result.payload);
        if (
          receipt.tenant !== input.tenant ||
          receipt.actor !== input.actor ||
          receipt.idempotencyKey !== input.idempotencyKey ||
          receipt.requestHash !== input.requestHash
        )
          return { status: 'UNTRUSTED_RECEIPT' };
        return { status: 'FINAL', receipt: result };
      }
      if (
        !['MISSING', 'RECONCILING', 'PENDING', 'IDEMPOTENCY_CONFLICT', 'KEY_REVOKED'].includes(
          result?.status,
        )
      )
        throw Error('Unknown journal state');
      return { status: result.status };
    },
  });
}

// This worker gets only receipt issuance capabilities and NO gateway transport.
// State can be recovered after crash by another worker holding the same key.
export function createReceiptOutboxWorker(queryable, { signer, workerId, leaseSeconds = 10 }) {
  if (
    typeof queryable?.query !== 'function' ||
    !matches(workerId, ID) ||
    !Number.isSafeInteger(leaseSeconds) ||
    leaseSeconds < 1 ||
    leaseSeconds > 60 ||
    !matches(signer?.kid, HEX) ||
    typeof signer?.sign !== 'function'
  )
    throw Error('Invalid worker configuration');
  return Object.freeze({
    async claim() {
      const c = await one(
        queryable,
        'SELECT agent_gateway_private.claim_receipt($1,$2,$3) AS value',
        [signer.kid, workerId, leaseSeconds],
      );
      if (c === null) return null;
      const receipt = parseOutcomeReceipt(c.payload);
      if (
        c.kid !== signer.kid ||
        c.publicHex !== signer.publicHex ||
        receipt.kid !== c.kid ||
        !/^[1-9][0-9]{0,18}$/.test(c.fence) ||
        receipt.tenant !== c.tenant ||
        receipt.actor !== c.actor ||
        receipt.idempotencyKey !== c.idempotencyKey
      )
        throw Error('Invalid claim or key mismatch');
      return c;
    },
    async finalize(c) {
      const signature = signer.sign(c.payload);
      // No envelope is returned before the fenced conditional update commits.
      return (
        (await one(
          queryable,
          'SELECT agent_gateway_private.finalize_receipt($1,$2,$3,$4,$5,$6,$7,$8) AS value',
          [
            c.tenant,
            c.actor,
            c.idempotencyKey,
            c.kid,
            workerId,
            c.fence,
            sha(c.payload),
            signature,
          ],
        )) === true
      );
    },
    async pumpOne() {
      const c = await this.claim();
      if (c === null) return 'EMPTY';
      return (await this.finalize(c)) ? 'FINALIZED' : 'STALE_CLAIM';
    },
  });
}
