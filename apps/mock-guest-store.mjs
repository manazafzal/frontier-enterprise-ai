// Trusted server adapter. No guest-provided database identity or arbitrary query interface.
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { canonicalGatewayJSON } from './agent-gateway.mjs';
const HEX = /^[a-f0-9]{64}$/;
const hash = (x) => createHash('sha256').update(canonicalGatewayJSON(x)).digest('hex');
const DENIALS = [
  'REPLAY',
  'IDEMPOTENCY_REPLAY',
  'IDEMPOTENCY_CONFLICT',
  'EXPIRED',
  'INVALID_RESERVATION',
  'STORE_UNAVAILABLE',
];
export function createHostedGuestPool(connectionString, ca) {
  const u = new URL(connectionString);
  if (
    !['postgres:', 'postgresql:'].includes(u.protocol) ||
    !u.hostname ||
    ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ||
    u.search ||
    u.hash ||
    !u.username ||
    !u.password ||
    typeof ca !== 'string' ||
    !ca.includes('-----BEGIN CERTIFICATE-----')
  )
    throw Error('Explicit hosted TLS connection and CA required');
  return new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true, ca },
    max: 4,
    connectionTimeoutMillis: 3000,
    query_timeout: 4000,
    statement_timeout: 3500,
    idleTimeoutMillis: 10000,
  });
}
export function createMockGuestStore(db) {
  if (typeof db?.query !== 'function') throw Error('Trusted scoped DB connection required');
  return Object.freeze({
    async admit(guest, workflow, scenario) {
      try {
        if (!HEX.test(guest) || !HEX.test(workflow)) return 'DENY';
        const r = await db.query('SELECT mock_guest_private.admit($1,$2,$3) AS status', [
          guest,
          workflow,
          scenario,
        ]);
        const status = r.rows[0]?.status;
        return r.rowCount === 1 &&
          ['ADMITTED', 'REPLAY', 'LIMIT', 'RETAINED_LIMIT', 'DENY'].includes(status)
          ? status
          : 'UNAVAILABLE';
      } catch {
        return 'UNAVAILABLE';
      }
    },
    scope(guest, workflow) {
      if (!HEX.test(guest) || !HEX.test(workflow)) throw Error('Invalid scoped identity');
      return Object.freeze({
        store: Object.freeze({
          async reserve(r) {
            try {
              if (
                r.tenant !== 'mock_guest' ||
                r.actor !== guest ||
                ![workflow + '-read', workflow + '-commit'].includes(r.idempotencyKey)
              )
                return { accepted: false, reason: 'INVALID_RESERVATION' };
              const result = await db.query(
                'SELECT mock_guest_private.reserve($1,$2,$3,$4,$5,$6) AS reason',
                [guest, workflow, r.idempotencyKey, r.requestHash, r.nonce, r.expiresAt],
              );
              if (result.rowCount !== 1)
                return { accepted: false, reason: 'STORE_UNAVAILABLE' };
              const reason = result.rows[0]?.reason;
              if (reason === 'RESERVED') return { accepted: true, reason };
              return {
                accepted: false,
                reason: DENIALS.includes(reason) ? reason : 'STORE_UNAVAILABLE',
              };
            } catch {
              return { accepted: false, reason: 'STORE_UNAVAILABLE' };
            }
          },
        }),
        journal: Object.freeze({
          async append(body) {
            if (body.workflowId !== workflow) throw Error('Out-of-scope workflow');
            const digest = hash(body);
            const r = await db.query(
              'SELECT mock_guest_private.append_event($1,$2,$3,$4::jsonb,$5) AS ok',
              [guest, workflow, body.seq, canonicalGatewayJSON(body), digest],
            );
            if (r.rowCount !== 1 || r.rows[0]?.ok !== true) throw Error('Journal unavailable');
            return digest;
          },
          async read(id) {
            if (id !== workflow) throw Error('Out-of-scope workflow');
            return (
              await db.query('SELECT * FROM mock_guest_private.read_events($1,$2)', [
                guest,
                workflow,
              ])
            ).rows;
          },
        }),
      });
    },
  });
}

// Call before admitting any hosted guest. A hosted role check has not been run.
export async function verifyMockGuestRole(db) {
  const result =
    await db.query(`SELECT r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,
    pg_has_role(current_user,'mock_guest_runtime','MEMBER') AS guest,
    ARRAY(SELECT other.rolname::text FROM pg_roles other
      WHERE other.rolname NOT IN (current_user,'mock_guest_runtime')
      AND pg_has_role(current_user,other.oid,'MEMBER')) AS extra_roles,
    EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.admin_option
      AND m.member IN (r.oid,(SELECT oid FROM pg_roles WHERE rolname='mock_guest_runtime'))) AS role_admin,
    EXISTS(SELECT 1 FROM pg_namespace n
      WHERE n.nspname IN ('mock_guest_private','agent_gateway_private','mock_workflow_audit')
      AND has_schema_privilege(current_user,n.oid,'CREATE')) AS schema_create,
    EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('mock_guest_private','agent_gateway_private','mock_workflow_audit')
      AND c.relkind IN ('r','p','v','m','f')
      AND (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
      AS direct_tables,
    ARRAY(SELECT p.proname||'('||oidvectortypes(p.proargtypes)||')'
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='mock_guest_private' AND has_function_privilege(current_user,p.oid,'EXECUTE')
      ORDER BY 1) AS allowed_functions,
    EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('agent_gateway_private','mock_workflow_audit')
      AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS legacy_functions
    FROM pg_roles r WHERE r.rolname=current_user`);
  const row = result.rows[0];
  const expected = [
    'admit(text, text, text)',
    'append_event(text, text, integer, jsonb, text)',
    'read_events(text, text)',
    'reserve(text, text, text, text, text, bigint)',
  ];
  if (
    result.rowCount !== 1 ||
    row.guest !== true ||
    !Array.isArray(row.extra_roles) ||
    row.extra_roles.length ||
    JSON.stringify(row.allowed_functions) !== JSON.stringify(expected) ||
    [
      'rolsuper',
      'rolbypassrls',
      'rolcreaterole',
      'rolcreatedb',
      'rolreplication',
      'role_admin',
      'schema_create',
      'direct_tables',
      'legacy_functions',
    ].some((k) => row[k] !== false)
  )
    throw Error('Guest DB role scope rejected');
  return true;
}

// Explicit hypothetical hosted startup boundary; not called by tests or production.
export async function createVerifiedHostedGuestStore(connectionString, ca) {
  const pool = createHostedGuestPool(connectionString, ca);
  try {
    await verifyMockGuestRole(pool);
    return Object.freeze({ store: createMockGuestStore(pool), close: () => pool.end() });
  } catch {
    await pool.end();
    throw Error('Hosted guest storage unavailable or role rejected');
  }
}
