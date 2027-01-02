// Local durable Decision Register extension for skill activation.
// Only a trusted authenticated service may supply principal/role or signing keys.
import { DatabaseSync } from 'node:sqlite';
import { hash, replayVerified, validateManifest } from '../apps/skill-assurance.mjs';
import { issueActivation } from '../apps/skill-activation.mjs';

const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const HEX = /^[a-f0-9]{64}$/;
const validId = v => typeof v === 'string' && ID.test(v);
const digest = v => typeof v === 'string' && HEX.test(v);
const check = (ok, reason) => { if (!ok) throw Error(reason); };

function principal(p, role) {
  check(p && validId(p.tenant) && validId(p.id) && p.role === role, 'Trusted role required');
  return p;
}

export function createSkillReviewStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 1000;
    CREATE TABLE IF NOT EXISTS skill_review_events (
      tenant TEXT NOT NULL,
      report_hash TEXT NOT NULL,
      event_kind TEXT NOT NULL CHECK(event_kind IN ('PROPOSED','APPROVED','REVOKED')),
      event_json TEXT NOT NULL,
      event_hash TEXT NOT NULL UNIQUE,
      PRIMARY KEY (tenant, report_hash, event_kind)
    );
    CREATE TRIGGER IF NOT EXISTS skill_review_no_update BEFORE UPDATE ON skill_review_events
    BEGIN SELECT RAISE(ABORT,'append-only skill reviews'); END;
    CREATE TRIGGER IF NOT EXISTS skill_review_no_delete BEFORE DELETE ON skill_review_events
    BEGIN SELECT RAISE(ABORT,'append-only skill reviews'); END;
  `);
  const get = db.prepare(`SELECT event_kind, event_json, event_hash FROM skill_review_events
    WHERE tenant=? AND report_hash=? ORDER BY rowid`);
  const insert = db.prepare(`INSERT INTO skill_review_events
    (tenant,report_hash,event_kind,event_json,event_hash) VALUES (?,?,?,?,?)`);

  function read(tenant, reportHash) {
    check(validId(tenant) && digest(reportHash), 'Invalid review scope');
    let prev = null;
    const events = get.all(tenant, reportHash).map(r => {
      const e = JSON.parse(r.event_json);
      check(e.tenant === tenant && e.reportHash === reportHash && e.previousHash === prev &&
        e.kind === r.event_kind && hash(e) === r.event_hash, 'Review journal integrity failure');
      prev = r.event_hash;
      return { ...e, eventHash: r.event_hash };
    });
    check(events.length <= 3 && (!events.length || events[0].kind === 'PROPOSED') &&
      (!events[1] || ['APPROVED', 'REVOKED'].includes(events[1].kind)) &&
      (!events[2] || (events[1].kind === 'APPROVED' && events[2].kind === 'REVOKED')),
      'Review journal state failure');
    return events;
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function append(e) {
    const eventHash = hash(e);
    insert.run(e.tenant, e.reportHash, e.kind, JSON.stringify(e), eventHash);
    return { ...e, eventHash };
  }
  return {
    propose({ author, plan, rows, report, manifest, at }) {
      principal(author, 'author');
      validateManifest(manifest);
      check(Number.isSafeInteger(at) && replayVerified(plan, rows, report) &&
        report.manifestHashes.includes(hash(manifest)), 'Evidence or manifest mismatch');
      return transaction(() => {
        check(read(author.tenant, report.receiptHash).length === 0, 'Review already exists');
        return append({ tenant: author.tenant, reportHash: report.receiptHash, kind: 'PROPOSED',
          actor: author.id, manifestHash: hash(manifest), disposition: report.disposition,
          at, previousHash: null });
      });
    },
    async approve({ reviewer, plan, rows, report, manifest, at, expiresAt, signer }) {
      principal(reviewer, 'reviewer');
      const reportHash = report.receiptHash;
      const events = read(reviewer.tenant, reportHash);
      const proposed = events[0];
      check(events.length === 1 && proposed.actor !== reviewer.id && proposed.disposition === 'PASS' &&
        proposed.manifestHash === hash(manifest) && at >= proposed.at, 'Review unavailable or not independent');
      const approval = await issueActivation({ signer, tenant: reviewer.tenant, actor: proposed.actor,
        reviewer: reviewer.id, plan, rows, report, manifest, issuedAt: at, expiresAt });
      return transaction(() => {
        const current = read(reviewer.tenant, reportHash);
        check(current.length === 1 && current[0].eventHash === proposed.eventHash, 'Review changed');
        // Do not return an approval until the signed bytes and state commit.
        return append({ tenant: reviewer.tenant, reportHash, kind: 'APPROVED',
          actor: proposed.actor, reviewer: reviewer.id, approval, expiresAt, at, previousHash: proposed.eventHash });
      });
    },
    revoke({ reviewer, reportHash, at }) {
      principal(reviewer, 'reviewer');
      return transaction(() => {
        const events = read(reviewer.tenant, reportHash);
        const last = events.at(-1);
        check(last && ['PROPOSED', 'APPROVED'].includes(last.kind) && events[0].actor !== reviewer.id &&
          Number.isSafeInteger(at) && at >= last.at, 'Cannot revoke review');
        return append({ tenant: reviewer.tenant, reportHash, kind: 'REVOKED',
          actor: events[0].actor, reviewer: reviewer.id, at, previousHash: last.eventHash });
      });
    },
    active({ tenant, actor, reportHash, now }) {
      const last = read(tenant, reportHash).at(-1);
      return last?.kind === 'APPROVED' && last.actor === actor && Number.isSafeInteger(now) &&
        now >= last.at && now < last.expiresAt ? { approval: last.approval, expiresAt: last.expiresAt } : null;
    },
    journal: read,
    close: () => db.close(),
  };
}
