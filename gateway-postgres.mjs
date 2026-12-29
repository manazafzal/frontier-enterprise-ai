// PostgreSQL-backed Agent Gateway reservation capability. No in-memory path.
// The injected queryable must be a trusted parameterized PostgreSQL client/pool,
// using a dedicated credential with only agent_gateway_runtime role membership.
const SQL = `SELECT agent_gateway_private.reserve_action(
  $1::text,$2::text,$3::text,$4::text,$5::text,$6::bigint
) AS reason`;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const KEY = /^[A-Za-z0-9_-]{8,128}$/;
const HASH = /^[0-9a-f]{64}$/;
const REASONS = [
  'RESERVED',
  'REPLAY',
  'IDEMPOTENCY_REPLAY',
  'IDEMPOTENCY_CONFLICT',
  'EXPIRED',
  'INVALID_RESERVATION',
  'STORE_UNAVAILABLE',
];
const denied = (reason = 'STORE_UNAVAILABLE') => ({ accepted: false, reason });
const matches = (value, regex) => typeof value === 'string' && regex.test(value);
function valid({ tenant, actor, idempotencyKey, requestHash, nonce, expiresAt }) {
  return (
    matches(tenant, ID) &&
    matches(actor, ID) &&
    matches(idempotencyKey, KEY) &&
    matches(requestHash, HASH) &&
    ((nonce === null && expiresAt === null) ||
      (matches(nonce, KEY) &&
        Number.isSafeInteger(expiresAt) &&
        expiresAt >= 1 &&
        expiresAt <= 4102444800))
  );
}

export function createPostgresGatewayStore(queryable) {
  if (!queryable || typeof queryable.query !== 'function')
    throw new TypeError('PostgreSQL queryable required');
  return Object.freeze({
    kind: 'POSTGRESQL_DURABLE',
    async reserve(input) {
      try {
        if (!input || typeof input !== 'object' || Array.isArray(input))
          return denied('INVALID_RESERVATION');
        const values = {
          tenant: input.tenant,
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          nonce: input.nonce ?? null,
          expiresAt: input.expiresAt ?? null,
        };
        if (!valid(values)) return denied('INVALID_RESERVATION');
        const result = await queryable.query(SQL, [
          values.tenant,
          values.actor,
          values.idempotencyKey,
          values.requestHash,
          values.nonce,
          values.expiresAt,
        ]);
        if (!Array.isArray(result?.rows) || result.rows.length !== 1) return denied();
        const reason = result.rows[0]?.reason;
        if (!REASONS.includes(reason)) return denied();
        return reason === 'RESERVED' ? { accepted: true, reason } : denied(reason);
      } catch {
        // Network/transaction/schema failure or ambiguous commit is not a
        // reason to dispatch. Never fall back to a process-local replay set.
        return denied();
      }
    },
  });
}
