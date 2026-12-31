import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { canonical } from '../server-core.mjs';
import {
  appendEvent,
  hash,
  MAX_RECORDS,
  MAX_EVENTS,
  projection,
  RegisterError,
  verifyHistory,
  SCOPE,
  needRole,
} from './policy.mjs';
import { enterpriseTransition } from './control.mjs';

const TABLE = 'decision_register_private';
function notFound() {
  return new RegisterError('NOT_FOUND', 'Record not found', 404);
}
function integrityError() {
  return new RegisterError(
    'INTEGRITY_ERROR',
    'Stored research record cannot be verified',
    409,
  );
}

export function localDatabasePool(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw Error('Local PostgreSQL URL required');
  }
  if (
    !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
    parsed.hostname !== '127.0.0.1' ||
    !parsed.pathname ||
    parsed.pathname === '/' ||
    !parsed.username ||
    parsed.search ||
    parsed.hash
  )
    throw Error('Only a dedicated loopback PostgreSQL database is supported');
  return new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 3000 });
}

export function createRegisterStore(pool, reviewerRoster) {
  async function assertRuntimeRole() {
    const result = await pool.query(
      'SELECT current_user = session_user AS direct_login, ' +
        'NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted, ' +
        "pg_has_role(current_user,'decision_register_runtime','MEMBER') AS runtime_member, " +
        "pg_has_role(current_user,'decision_register_owner','MEMBER') AS owner_member, " +
        "has_schema_privilege(current_user,'decision_register_private','CREATE') AS schema_create, " +
        "has_table_privilege(current_user,'decision_register_private.events'," +
        "'UPDATE, DELETE, TRUNCATE') AS event_edit, " +
        "has_table_privilege(current_user,'decision_register_private.idempotency'," +
        "'UPDATE, DELETE, TRUNCATE') AS idem_edit, " +
        "has_table_privilege(current_user,'decision_register_private.records','DELETE, TRUNCATE') AS record_delete, " +
        "pg_has_role(current_user,'pg_read_all_data','MEMBER') AS global_read, " +
        "pg_has_role(current_user,'pg_write_all_data','MEMBER') AS global_write " +
        'FROM pg_roles WHERE rolname=current_user',
    );
    const role = result.rows[0];
    if (
      !role?.direct_login ||
      !role.restricted ||
      !role.runtime_member ||
      role.owner_member ||
      role.schema_create ||
      role.event_edit ||
      role.idem_edit ||
      role.record_delete ||
      role.global_read ||
      role.global_write
    ) {
      throw Error(
        'A dedicated least-privilege local Decision Register runtime role is required',
      );
    }
  }
  async function tx(actor, run) {
    const db = await pool.connect();
    let destroy = false;
    try {
      await db.query('BEGIN');
      await db.query("SET LOCAL statement_timeout = '5s'; SET LOCAL lock_timeout = '5s'");
      await db.query("SELECT set_config('decision_register.workspace',$1,true)", [
        actor.workspace,
      ]);
      await db.query("SELECT set_config('decision_register.actor',$1,true)", [actor.id]);
      const result = await run(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await db.query('ROLLBACK');
      } catch {
        destroy = true;
      }
      throw error;
    } finally {
      db.release(destroy);
    }
  }
  async function lock(db, key) {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [key]);
  }
  async function recordWithHistory(db, workspace, id, mutate = false) {
    const result = await db.query(
      'SELECT payload FROM ' +
        TABLE +
        '.records WHERE workspace=$1 AND id=$2 ' +
        (mutate ? 'FOR UPDATE' : 'FOR SHARE'),
      [workspace, id],
    );
    if (!result.rows.length) throw notFound();
    const record = result.rows[0].payload;
    const rows = await db.query(
      'SELECT payload FROM ' +
        TABLE +
        '.events WHERE workspace=$1 AND record_id=$2 ORDER BY sequence',
      [workspace, id],
    );
    const events = rows.rows.map((row) => row.payload);
    if (!verifyHistory(record, events)) throw integrityError();
    return { record, events };
  }
  async function health() {
    const result = await pool.query('SELECT to_regclass($1) IS NOT NULL AS configured', [
      TABLE + '.records',
    ]);
    return result.rows[0]?.configured === true;
  }
  async function list(actor) {
    return tx(actor, async (db) => {
      const rows = await db.query(
        'SELECT id FROM ' + TABLE + '.records WHERE workspace=$1 ORDER BY id LIMIT $2',
        [actor.workspace, MAX_RECORDS],
      );
      const records = [];
      for (const { id } of rows.rows)
        records.push((await recordWithHistory(db, actor.workspace, id)).record);
      return { records };
    });
  }
  async function get(actor, id) {
    return tx(actor, async (db) => ({
      record: (await recordWithHistory(db, actor.workspace, id)).record,
    }));
  }
  async function audit(actor, id) {
    return tx(actor, async (db) => {
      const { record, events } = await recordWithHistory(db, actor.workspace, id);
      return {
        record,
        events,
        chain: { valid: true, eventCount: events.length, headHash: record.headHash },
        scopeDisclaimer: SCOPE,
      };
    });
  }

  async function mutate(actor, action, id, body, key) {
    needRole(actor, action === 'review' ? 'reviewer' : 'author');
    const requestHash = hash({
      workspace: actor.workspace,
      actor: actor.id,
      action,
      id,
      body,
    });
    return tx(actor, async (db) => {
      // Transaction-scoped advisory lock serializes the durable idempotency key,
      // including concurrent retries before the unique row is inserted.
      await lock(db, 'idem:' + actor.workspace + ':' + actor.id + ':' + key);
      const replay = await db.query(
        'SELECT request_hash,response,record_id FROM ' +
          TABLE +
          '.idempotency ' +
          'WHERE workspace=$1 AND actor=$2 AND key=$3',
        [actor.workspace, actor.id, key],
      );
      if (replay.rows.length) {
        const prior = replay.rows[0];
        if (prior.request_hash !== requestHash) {
          throw new RegisterError(
            'IDEMPOTENCY_CONFLICT',
            'Key is already bound to another request',
            409,
          );
        }
        const latest = await recordWithHistory(db, actor.workspace, prior.record_id);
        const snapshot = prior.response;
        const event = latest.events[snapshot?.version - 1];
        if (
          !event ||
          event.hash !== snapshot.headHash ||
          canonical(event.projection) !== canonical(projection(snapshot))
        )
          throw integrityError();
        return { record: snapshot, replayed: true };
      }

      // Serialize admission and release decisions in the workspace. A second
      // transaction cannot observe a stale count and admit another review.
      await lock(db, 'workspace-review-capacity:' + actor.workspace);
      let old = null,
        recordId = id;
      if (action === 'create') {
        // Also serialize creation quota for distinct keys in the same workspace.
        await lock(db, 'workspace-create:' + actor.workspace);
        const count = await db.query(
          'SELECT count(*)::integer AS n FROM ' + TABLE + '.records WHERE workspace=$1',
          [actor.workspace],
        );
        if (count.rows[0].n >= MAX_RECORDS) {
          throw new RegisterError(
            'RECORD_LIMIT',
            'Research workspace record limit reached',
            409,
          );
        }
        recordId = randomUUID();
      } else {
        old = (await recordWithHistory(db, actor.workspace, id, true)).record;
        if (old.version >= MAX_EVENTS) {
          throw new RegisterError('RECORD_LIMIT', 'Research record event limit reached', 409);
        }
      }
      const clock = await db.query('SELECT clock_timestamp() AS at');
      const at = new Date(clock.rows[0].at).toISOString();
      const occupied = await db.query(
        'SELECT count(*)::integer AS n FROM ' +
          TABLE +
          '.records ' +
          "WHERE workspace=$1 AND payload->>'state'='IN_REVIEW'",
        [actor.workspace],
      );
      const result = enterpriseTransition(action, old, body, actor, at, recordId, {
        used: occupied.rows[0].n,
        reviewerIds: reviewerRoster.get(actor.workspace) ?? [],
      });
      const event = appendEvent(
        result.record,
        result.eventType,
        actor,
        at,
        old?.headHash ?? null,
      );
      const record = { ...result.record, headHash: event.hash };
      if (old) {
        const changed = await db.query(
          'UPDATE ' +
            TABLE +
            '.records SET version=$3,head_hash=$4,payload=$5::jsonb ' +
            'WHERE workspace=$1 AND id=$2 AND version=$6',
          [
            actor.workspace,
            recordId,
            record.version,
            event.hash,
            JSON.stringify(record),
            old.version,
          ],
        );
        if (changed.rowCount !== 1) {
          throw new RegisterError('STALE_VERSION', 'Refresh the latest record version', 409);
        }
      } else {
        await db.query(
          'INSERT INTO ' +
            TABLE +
            '.records (workspace,id,version,head_hash,payload) VALUES ($1,$2,$3,$4,$5::jsonb)',
          [actor.workspace, recordId, record.version, event.hash, JSON.stringify(record)],
        );
      }
      await db.query(
        'INSERT INTO ' +
          TABLE +
          '.events (workspace,record_id,sequence,event_hash,previous_hash,payload) ' +
          'VALUES ($1,$2,$3,$4,$5,$6::jsonb)',
        [
          actor.workspace,
          recordId,
          event.sequence,
          event.hash,
          event.previousHash,
          JSON.stringify(event),
        ],
      );
      await db.query(
        'INSERT INTO ' +
          TABLE +
          '.idempotency (workspace,actor,key,request_hash,record_id,response) ' +
          'VALUES ($1,$2,$3,$4,$5,$6::jsonb)',
        [actor.workspace, actor.id, key, requestHash, recordId, JSON.stringify(record)],
      );
      return { record, replayed: false };
    });
  }

  return { health, assertRuntimeRole, list, get, audit, mutate };
}
