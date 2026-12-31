import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { request as rawHttpRequest } from 'node:http';
import { Pool } from 'pg';
import { localDatabasePool } from '../register-server/store.mjs';
import { startDecisionRegisterHttp } from '../register-server/http.mjs';
import { hash, verifyHistory } from '../register-server/policy.mjs';
import { CASES } from '../web/decision-register/register.mjs';

const runtimeUrl = process.env.DECISION_REGISTER_TEST_DATABASE_URL;
const adminUrl = process.env.DECISION_REGISTER_TEST_ADMIN_URL;
if (!runtimeUrl || !adminUrl) throw Error('Use disposable local PostgreSQL test script');
const mkActor = (id, workspace, roles) => ({
  id,
  workspace,
  roles,
  token: randomBytes(32).toString('base64url'),
});
const author = mkActor('author', 'fictional-a', ['author']);
const reviewer = mkActor('reviewer', 'fictional-a', ['reviewer']);
const other = mkActor('other-author', 'fictional-a', ['author']);
const dual = mkActor('dual', 'fictional-a', ['author', 'reviewer']);
const outside = mkActor('outside', 'fictional-b', ['author', 'reviewer']);
const capacityAuthor = mkActor('capacity-author', 'capacity-demo', ['author']);
const capacityReviewer = mkActor('capacity-reviewer', 'capacity-demo', ['reviewer']);
const actors = [author, reviewer, other, dual, outside, capacityAuthor, capacityReviewer];
const scope = CASES.find((c) => c.id === 'individual-lease').assumptions;
const versions = { vendor: 'vendor-v1', data: 'data-v1', rules: 'rules-v1' };
const input = (assumptions = scope, policyVersions = versions) => ({
  caseId: 'individual-lease',
  assumptions,
  policyVersions,
});

test('durable local Decision Register HTTP + PostgreSQL acceptance gate', async (t) => {
  let pool = localDatabasePool(runtimeUrl);
  const admin = new Pool({ connectionString: adminUrl, max: 2 });
  let server = await startDecisionRegisterHttp({ pool, actors, port: 0 });
  const route = (suffix) => server.origin + '/api/decision-register/v1' + suffix;
  async function request(actor, path, method = 'GET', body, options = {}) {
    const headers = {
      ...(actor ? { authorization: 'Bearer ' + actor.token } : {}),
      ...(method !== 'GET' && options.key !== false
        ? { 'idempotency-key': options.key ?? randomUUID() }
        : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
    };
    const response = await fetch(route(path), {
      method,
      headers,
      ...(body !== undefined ? { body: options.raw ? body : JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  const create = (actor = author, body = input(), options) =>
    request(actor, '/records', 'POST', body, options);
  const recordRoute = (record, action = '') => '/records/' + record.id + action;
  const read = (actor, record) => request(actor, recordRoute(record));
  const audit = (actor, record) => request(actor, recordRoute(record, '/export'));
  const edit = (
    actor,
    record,
    assumptions = record.assumptions,
    policyVersions = record.policyVersions,
    options,
  ) =>
    request(
      actor,
      recordRoute(record),
      'PATCH',
      {
        expectedVersion: record.version,
        assumptions,
        policyVersions,
      },
      options,
    );
  const apply = (actor, record, action, body = {}, options) =>
    request(
      actor,
      recordRoute(record, '/' + action),
      'POST',
      { expectedVersion: record.version, ...body },
      options,
    );
  function ok(result, code = 200) {
    assert.equal(result.status, code, JSON.stringify(result.body));
    return result.body;
  }
  function rejected(result, status, code) {
    assert.equal(result.status, status, JSON.stringify(result.body));
    assert.equal(result.body.error.code, code);
  }
  async function publishable(record) {
    let next = ok(await apply(author, record, 'submit')).record;
    next = ok(await apply(reviewer, next, 'review', { decision: 'APPROVE' })).record;
    return next;
  }
  let record;
  let initialKey = randomUUID();
  let original;
  try {
    await t.test(
      '01 health and authenticated session return scope, never bearer credentials',
      async () => {
        const health = ok(await request(null, '/health'));
        assert.equal(health.status, 'LOCAL_RESEARCH');
        assert.match(health.scope, /No real personal data/);
        const session = ok(await request(author, '/session'));
        assert.deepEqual(session.actor, {
          id: author.id,
          workspace: author.workspace,
          roles: author.roles,
        });
        assert.ok(!JSON.stringify(session).includes(author.token));
      },
    );
    await t.test('02 missing or forged bearer token fails closed', async () => {
      rejected(await request(null, '/records'), 401, 'UNAUTHORIZED');
      rejected(await request({ token: 'x'.repeat(32) }, '/session'), 401, 'UNAUTHORIZED');
    });
    await t.test('03 foreign origin and host denied', async () => {
      rejected(
        await request(author, '/session', 'GET', undefined, {
          headers: { origin: 'https://external.invalid' },
        }),
        403,
        'ORIGIN_REJECTED',
      );
      // Fetch intentionally normalizes Host. A raw HTTP client must actually
      // put the foreign Host header on the wire for this boundary check.
      const foreignHost = await new Promise((resolve, reject) => {
        const req = rawHttpRequest(
          route('/session'),
          {
            headers: { host: 'external.invalid', authorization: 'Bearer ' + author.token },
          },
          (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              body += chunk;
            });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
          },
        );
        req.on('error', reject);
        req.end();
      });
      rejected(foreignHost, 403, 'ORIGIN_REJECTED');
    });
    await t.test('04 mutations require idempotency keys and JSON media type', async () => {
      rejected(await create(author, input(), { key: false }), 400, 'IDEMPOTENCY_REQUIRED');
      rejected(
        await create(author, input(), { headers: { 'content-type': 'text/plain' } }),
        415,
        'UNSUPPORTED_MEDIA',
      );
    });
    await t.test(
      '05 invalid case, arbitrary personal field and spoofed reviewer rejected',
      async () => {
        rejected(
          await create(author, { ...input(), caseId: 'actual-person' }),
          400,
          'INVALID_INPUT',
        );
        rejected(
          await create(author, { ...input(), personName: 'fictional-extra' }),
          400,
          'INVALID_INPUT',
        );
        rejected(
          await create(author, { ...input(), authorId: 'reviewer' }),
          400,
          'INVALID_INPUT',
        );
        rejected(
          await create(author, { ...input(), workspace: 'fictional-b' }),
          400,
          'INVALID_INPUT',
        );
      },
    );
    await t.test(
      '06 malformed JSON, duplicate escaped keys and oversized input refused',
      async () => {
        rejected(await create(author, '{', { raw: true }), 400, 'INVALID_JSON');
        rejected(
          await create(author, '{"caseId":"x","case\\u0049d":"y"}', { raw: true }),
          400,
          'INVALID_JSON',
        );
        rejected(await create(author, { blob: 'x'.repeat(17000) }), 413, 'BODY_LIMIT');
        const chunked = await new Promise((resolve, reject) => {
          const req = rawHttpRequest(
            route('/records'),
            {
              method: 'POST',
              headers: {
                authorization: 'Bearer ' + author.token,
                'idempotency-key': randomUUID(),
                'content-type': 'application/json',
                'transfer-encoding': 'chunked',
              },
            },
            (res) => {
              let body = '';
              res.setEncoding('utf8');
              res.on('data', (chunk) => {
                body += chunk;
              });
              res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
            },
          );
          req.on('error', reject);
          req.write('x'.repeat(8500));
          req.end('x'.repeat(8500));
        });
        rejected(chunked, 413, 'BODY_LIMIT');
      },
    );
    await t.test(
      '07 validated schema refuses missing assumptions and arbitrary version labels',
      async () => {
        rejected(
          await create(author, input({ ...scope, personal: true })),
          400,
          'INVALID_INPUT',
        );
        rejected(await create(author, input({}, versions)), 400, 'INVALID_INPUT');
        rejected(
          await create(author, input(scope, { ...versions, vendor: 'custom-vendor' })),
          400,
          'INVALID_INPUT',
        );
      },
    );
    await t.test(
      '08 blank guided intake classifies HOLD and cannot be submitted',
      async () => {
        const blank = Object.fromEntries(Object.keys(scope).map((key) => [key, 'unknown']));
        const hold = ok(await create(author, input(blank)), 201).record;
        assert.equal(hold.state, 'HOLD');
        assert.equal(hold.classification.status, 'HOLD');
        assert.match(hold.holdReason, /unknown assumptions/);
        rejected(await apply(author, hold, 'submit'), 409, 'HOLD_REQUIRES_EVIDENCE');
        const resolved = ok(await edit(author, hold, scope)).record;
        assert.equal(resolved.state, 'DRAFT');
        assert.equal(resolved.approval, null);
      },
    );
    await t.test(
      '09 unknown plus definite negative retains classifier NOT_TRIGGERED but workflow holds',
      async () => {
        const held = ok(
          await create(author, input({ ...scope, personal: 'no', significant: 'unknown' })),
          201,
        ).record;
        assert.equal(held.classification.status, 'NOT_TRIGGERED');
        assert.equal(held.state, 'HOLD');
        rejected(await apply(author, held, 'submit'), 409, 'HOLD_REQUIRES_EVIDENCE');
      },
    );
    await t.test('10 create exact fictional scope and idempotent retry', async () => {
      const created = ok(await create(author, input(), { key: initialKey }), 201);
      original = record = created.record;
      assert.equal(record.version, 1);
      assert.equal(record.state, 'DRAFT');
      assert.equal(record.authorId, author.id);
      assert.equal(record.classification.status, 'DISCLOSURE_REVIEW');
      const retry = ok(await create(author, input(), { key: initialKey }));
      assert.equal(retry.replayed, true);
      assert.deepEqual(retry.record, record);
    });
    await t.test(
      '11 reused key with changed request is conflict, not a second creation',
      async () => {
        rejected(
          await create(author, input({ ...scope, significant: 'no' }), { key: initialKey }),
          409,
          'IDEMPOTENCY_CONFLICT',
        );
      },
    );
    await t.test(
      '12 reviewer cannot create; same workspace non-owner cannot edit',
      async () => {
        rejected(await create(reviewer), 403, 'FORBIDDEN');
        rejected(await edit(other, record, { ...scope, significant: 'no' }), 403, 'FORBIDDEN');
        rejected(
          await edit(reviewer, record, { ...scope, significant: 'no' }),
          403,
          'FORBIDDEN',
        );
      },
    );
    await t.test('13 current version required and no-op does not append events', async () => {
      rejected(
        await edit(author, { ...record, version: 2 }, { ...scope, significant: 'no' }),
        409,
        'STALE_VERSION',
      );
      rejected(await edit(author, record), 409, 'NO_CHANGE');
      assert.equal(ok(await audit(author, record)).chain.eventCount, 1);
    });
    await t.test('14 submit draft with durable version and replay', async () => {
      const key = randomUUID();
      const submitted = ok(await apply(author, record, 'submit', {}, { key }));
      assert.equal(submitted.record.state, 'IN_REVIEW');
      const repeat = ok(await apply(author, record, 'submit', {}, { key }));
      assert.equal(repeat.replayed, true);
      assert.deepEqual(repeat.record, submitted.record);
      record = submitted.record;
    });
    await t.test('15 author cannot approve, including actor holding both roles', async () => {
      rejected(
        await apply(author, record, 'review', { decision: 'APPROVE' }),
        403,
        'FORBIDDEN',
      );
      const authored = ok(await create(dual), 201).record;
      const submitted = ok(await apply(dual, authored, 'submit')).record;
      rejected(
        await apply(dual, submitted, 'review', { decision: 'APPROVE' }),
        403,
        'SELF_APPROVAL',
      );
      assert.equal(ok(await audit(dual, submitted)).chain.eventCount, 2);
    });
    await t.test(
      '16 cross-workspace read, review and export indistinguishable from absence',
      async () => {
        rejected(await read(outside, record), 404, 'NOT_FOUND');
        rejected(await audit(outside, record), 404, 'NOT_FOUND');
        rejected(
          await apply(outside, record, 'review', { decision: 'APPROVE' }),
          404,
          'NOT_FOUND',
        );
        assert.equal(ok(await request(outside, '/records')).records.length, 0);
      },
    );
    await t.test(
      '17 independent return binds a bounded clarification to the reviewed version',
      async () => {
        const previous = record;
        for (const details of [
          { decision: 'RETURN' },
          { decision: 'RETURN', reasonCode: 'arbitrary text' },
          { decision: 'RETURN', reasonCode: 'constructor' },
          { decision: 'RETURN', reasonCode: ['PROGRAM_ROLE'] },
          { decision: 'RETURN', reasonCode: 'PROGRAM_ROLE', reviewerId: 'spoof' },
          { decision: 'APPROVE', reasonCode: 'PROGRAM_ROLE' },
        ])
          rejected(await apply(reviewer, previous, 'review', details), 400, 'INVALID_INPUT');
        const details = { decision: 'RETURN', reasonCode: 'PROGRAM_ROLE' };
        rejected(
          await apply(
            reviewer,
            { ...previous, version: previous.version - 1 },
            'review',
            details,
          ),
          409,
          'STALE_VERSION',
        );
        rejected(await apply(author, previous, 'review', details), 403, 'FORBIDDEN');
        rejected(await apply(outside, previous, 'review', details), 404, 'NOT_FOUND');
        assert.equal(ok(await audit(author, previous)).chain.eventCount, 2);
        const key = randomUUID();
        record = ok(await apply(reviewer, previous, 'review', details, { key })).record;
        assert.equal(record.state, 'DRAFT');
        assert.equal(record.approval, null);
        assert.equal(record.version, 3);
        assert.deepEqual(record.returnReview, {
          reasonCode: 'PROGRAM_ROLE',
          reviewerId: reviewer.id,
          reviewedVersion: previous.version,
          returnedVersion: record.version,
          returnedAt: record.updatedAt,
          scopeHash: hash({
            caseId: previous.caseId,
            assumptions: previous.assumptions,
            policyVersions: previous.policyVersions,
            classification: previous.classification,
            classifierVersion: previous.classifierVersion,
          }),
        });
        const repeated = ok(await apply(reviewer, previous, 'review', details, { key }));
        assert.equal(repeated.replayed, true);
        assert.deepEqual(repeated.record, record);
        rejected(
          await apply(
            reviewer,
            previous,
            'review',
            { ...details, reasonCode: 'DATA_CATEGORIES' },
            { key },
          ),
          409,
          'IDEMPOTENCY_CONFLICT',
        );
        const exported = ok(await audit(author, record));
        assert.ok(verifyHistory(exported.record, exported.events));
        assert.deepEqual(exported.events.at(-1).projection.returnReview, record.returnReview);
        const tampered = structuredClone(exported.events);
        tampered.at(-1).projection.returnReview.reasonCode = 'SCOPE_EVIDENCE';
        assert.equal(verifyHistory(exported.record, tampered), false);
      },
    );
    await t.test(
      '18 reviewer cannot forge approval metadata and must use latest version',
      async () => {
        record = ok(await apply(author, record, 'submit')).record;
        assert.equal(record.returnReview, null);
        const priorReview = ok(await audit(author, record)).events.find(
          (event) => event.eventType === 'RETURNED',
        );
        assert.equal(priorReview.projection.returnReview.reasonCode, 'PROGRAM_ROLE');
        rejected(
          await apply(reviewer, record, 'review', { decision: 'APPROVE', reviewerId: 'fake' }),
          400,
          'INVALID_INPUT',
        );
        rejected(
          await apply(reviewer, { ...record, version: record.version - 1 }, 'review', {
            decision: 'APPROVE',
          }),
          409,
          'STALE_VERSION',
        );
        record = ok(await apply(reviewer, record, 'review', { decision: 'APPROVE' })).record;
        assert.equal(record.state, 'APPROVED');
        assert.equal(record.approval.reviewerId, reviewer.id);
        assert.equal(record.approval.approvedVersion, record.version);
        assert.match(record.approval.scopeHash, /^[0-9a-f]{64}$/);
      },
    );
    await t.test(
      '19 local publish only after independent approval by record author',
      async () => {
        rejected(await apply(reviewer, record, 'publish'), 403, 'FORBIDDEN');
        rejected(await apply(other, record, 'publish'), 403, 'FORBIDDEN');
        record = ok(await apply(author, record, 'publish')).record;
        assert.equal(record.state, 'PUBLISHED');
        const exported = ok(await audit(author, record));
        assert.equal(exported.events.at(-1).eventType, 'PUBLISHED_LOCAL');
        assert.match(exported.scopeDisclaimer, /external publication/);
      },
    );
    await t.test(
      '20 vendor change reopens published record and stale publication rejected',
      async () => {
        const stale = { ...record };
        record = ok(
          await edit(author, record, scope, { ...versions, vendor: 'vendor-v2' }),
        ).record;
        assert.equal(record.state, 'DRAFT');
        assert.equal(record.approval, null);
        rejected(await apply(author, stale, 'publish'), 409, 'STALE_VERSION');
        rejected(await apply(author, record, 'publish'), 409, 'INVALID_TRANSITION');
      },
    );
    await t.test(
      '21 data change after approval revokes approval and blocks stale reviewer',
      async () => {
        record = await publishable(record);
        const approved = record;
        record = ok(
          await edit(author, record, scope, { ...record.policyVersions, data: 'data-v2' }),
        ).record;
        assert.equal(record.approval, null);
        assert.equal(record.state, 'DRAFT');
        rejected(await apply(author, approved, 'publish'), 409, 'STALE_VERSION');
      },
    );
    await t.test(
      '22 rules change and material assumption change reopen and HOLD conservatively',
      async () => {
        record = await publishable(record);
        record = ok(
          await edit(
            author,
            record,
            { ...scope, role: 'unknown' },
            { ...record.policyVersions, rules: 'rules-v2' },
          ),
        ).record;
        assert.equal(record.state, 'HOLD');
        assert.equal(record.approval, null);
        rejected(await apply(author, record, 'submit'), 409, 'HOLD_REQUIRES_EVIDENCE');
        record = ok(await edit(author, record, scope)).record;
      },
    );
    await t.test(
      '23 concurrent identical creation requests result in one durable record',
      async () => {
        const key = randomUUID();
        const results = await Promise.all(
          Array.from({ length: 8 }, () => create(author, input(), { key })),
        );
        assert.equal(results.filter((x) => x.status === 201).length, 1);
        assert.equal(results.filter((x) => x.status === 200 && x.body.replayed).length, 7);
        const ids = new Set(results.map((x) => x.body.record.id));
        assert.equal(ids.size, 1);
      },
    );
    await t.test(
      '24 concurrent distinct updates using same version allow only one change',
      async () => {
        const x = ok(await create(author), 201).record;
        const results = await Promise.all([
          edit(author, x, { ...scope, significant: 'no' }),
          edit(author, x, { ...scope, role: 'clerical' }),
        ]);
        assert.equal(results.filter((r) => r.status === 200).length, 1);
        assert.equal(
          results.filter((r) => r.status === 409 && r.body.error.code === 'STALE_VERSION')
            .length,
          1,
        );
        assert.equal(ok(await audit(author, x)).chain.eventCount, 2);
      },
    );
    await t.test(
      '25 full hash chain export verifies and changed character invalidates',
      async () => {
        const exported = ok(await audit(reviewer, record));
        assert.equal(exported.chain.valid, true);
        assert.equal(exported.chain.headHash, record.headHash);
        assert.equal(exported.chain.eventCount, record.version);
        assert.ok(verifyHistory(exported.record, exported.events));
        const tampered = structuredClone(exported.events);
        tampered[0].actorId = tampered[0].actorId + 'x';
        assert.equal(verifyHistory(exported.record, tampered), false);
      },
    );
    await t.test(
      '26 database runtime grants prohibit history edits/deletes and direct cross-workspace reads',
      async () => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query("SELECT set_config('decision_register.workspace',$1,true)", [
            outside.workspace,
          ]);
          const result = await client.query(
            'SELECT id FROM decision_register_private.records WHERE workspace=$1',
            [author.workspace],
          );
          assert.equal(result.rowCount, 0);
          await client.query('ROLLBACK');
          await assert.rejects(
            client.query('DELETE FROM decision_register_private.events'),
            /permission denied/,
          );
          await assert.rejects(
            client.query('UPDATE decision_register_private.events SET sequence=sequence'),
            /permission denied/,
          );
          await assert.rejects(
            client.query('UPDATE decision_register_private.idempotency SET key=key'),
            /permission denied/,
          );
        } finally {
          client.release();
        }
      },
    );
    await t.test(
      '27 privileged snapshot tamper is detected and mutations refused',
      async () => {
        const x = ok(await create(author), 201).record;
        await admin.query(
          "UPDATE decision_register_private.records SET payload=jsonb_set(payload,'{holdReason}',to_jsonb($3::text)) " +
            'WHERE workspace=$1 AND id=$2',
          [author.workspace, x.id, 'tampered'],
        );
        rejected(await read(author, x), 409, 'INTEGRITY_ERROR');
        rejected(await audit(author, x), 409, 'INTEGRITY_ERROR');
        rejected(await apply(author, x, 'submit'), 409, 'INTEGRITY_ERROR');
        // Even privileged UPDATE still encounters the immutable event trigger unless deliberately disabled.
        await assert.rejects(
          admin.query(
            'UPDATE decision_register_private.events SET sequence=sequence WHERE workspace=$1 AND record_id=$2',
            [author.workspace, x.id],
          ),
          /append-only research ledger/,
        );
      },
    );
    await t.test(
      '28 restart and fresh pool preserve record chain and old idempotent response',
      async () => {
        await server.close();
        await pool.end();
        pool = localDatabasePool(runtimeUrl);
        server = await startDecisionRegisterHttp({ pool, actors, port: 0 });
        const latest = ok(await read(author, record)).record;
        assert.deepEqual(latest, record);
        const retry = ok(await create(author, input(), { key: initialKey }));
        assert.equal(retry.replayed, true);
        assert.deepEqual(retry.record, original);
        assert.equal(ok(await audit(author, record)).chain.eventCount, record.version);
      },
    );
    await t.test(
      '29 changed decision kind stays HOLD and cannot be approved or published',
      async () => {
        const changed = ok(
          await create(author, input({ ...scope, role: 'substantial' })),
          201,
        ).record;
        assert.equal(changed.classification.status, 'DISCLOSURE_REVIEW');
        assert.equal(changed.state, 'HOLD');
        assert.match(changed.holdReason, /decision kind unconfirmed/);
        rejected(await apply(author, changed, 'submit'), 409, 'HOLD_REQUIRES_EVIDENCE');
        rejected(
          await apply(reviewer, changed, 'review', { decision: 'APPROVE' }),
          409,
          'HOLD_REQUIRES_EVIDENCE',
        );
        rejected(await apply(author, changed, 'publish'), 409, 'HOLD_REQUIRES_EVIDENCE');
      },
    );
    await t.test(
      '30 newly introduced personal information categories cannot be cleared',
      async () => {
        const company = CASES.find((item) => item.id === 'company-lease');
        const changed = ok(
          await create(author, {
            caseId: company.id,
            assumptions: { ...company.assumptions, personal: 'yes', significant: 'yes' },
            policyVersions: versions,
          }),
          201,
        ).record;
        assert.equal(changed.classification.status, 'DISCLOSURE_REVIEW');
        assert.equal(changed.state, 'HOLD');
        assert.match(
          changed.holdReason,
          /personal information categories are not established/,
        );
        rejected(await apply(author, changed, 'submit'), 409, 'HOLD_REQUIRES_EVIDENCE');
        rejected(
          await apply(reviewer, changed, 'review', { decision: 'APPROVE' }),
          409,
          'HOLD_REQUIRES_EVIDENCE',
        );
        rejected(await apply(author, changed, 'publish'), 409, 'HOLD_REQUIRES_EVIDENCE');
      },
    );
    await t.test(
      '31 service rejects superuser, schema owner membership and BYPASSRLS roles at startup',
      async () => {
        await assert.rejects(
          startDecisionRegisterHttp({ pool: admin, actors, port: 0 }),
          /least-privilege/,
        );
        await admin.query(
          'CREATE ROLE bad_owner LOGIN IN ROLE decision_register_owner,decision_register_runtime',
        );
        await admin.query(
          'CREATE ROLE bad_bypass LOGIN BYPASSRLS IN ROLE decision_register_runtime',
        );
        for (const username of ['bad_owner', 'bad_bypass']) {
          const url = new URL(runtimeUrl);
          url.username = username;
          const unsafe = localDatabasePool(url.href);
          try {
            await assert.rejects(
              startDecisionRegisterHttp({ pool: unsafe, actors, port: 0 }),
              /least-privilege/,
            );
          } finally {
            await unsafe.end();
          }
        }
      },
    );
    await t.test(
      '32 versioned evidence contract binds reviewer and material input',
      async () => {
        let current = ok(await create(author), 201).record;
        const d = current.decisionObject;
        assert.equal(d.schemaVersion, 'decision-register-control-v1');
        assert.equal(d.evidence.length, 6);
        assert.deepEqual(d.missingEvidence, ['independentReview']);
        assert.equal(d.completeness.complete, 8);
        assert.equal(d.completeness.required, 9);
        assert.equal(d.outcome, 'HOLD');
        current = await publishable(current);
        assert.equal(current.decisionObject.completeness.complete, 9);
        assert.equal(current.decisionObject.outcome, 'DISCLOSURE_REVIEW');
        assert.equal(current.approval.decisionDigest, d.evidenceDigest);
        const prior = current;
        current = ok(
          await edit(author, current, scope, { ...versions, vendor: 'vendor-v2' }),
        ).record;
        assert.equal(current.approval, null);
        assert.notEqual(
          current.decisionObject.evidenceDigest,
          prior.decisionObject.evidenceDigest,
        );
        assert.equal(current.decisionObject.outcome, 'HOLD');
        rejected(await apply(author, prior, 'publish'), 409, 'STALE_VERSION');
        assert.ok(verifyHistory(current, ok(await audit(author, current)).events));
      },
    );
    await t.test(
      '33 concurrent capacity admission holds surplus and retries after release',
      async () => {
        const records = await Promise.all(
          Array.from({ length: 7 }, () => create(capacityAuthor)),
        );
        const drafts = records.map((response) => ok(response, 201).record);
        const requests = await Promise.all(
          drafts.map((draft) => apply(capacityAuthor, draft, 'submit')),
        );
        const decisions = requests.map((response) => ok(response).record);
        const admitted = decisions.filter((x) => x.state === 'IN_REVIEW');
        const held = decisions.filter((x) => x.state === 'HOLD');
        assert.equal(admitted.length, 4);
        assert.equal(held.length, 3);
        for (const item of held) {
          assert.equal(item.decisionObject.reviewerCapacity.status, 'EXHAUSTED');
          assert.equal(item.decisionObject.holdKind, 'REVIEW_CAPACITY');
          assert.equal(item.approval, null);
          assert.equal(
            ok(await audit(capacityAuthor, item)).events.at(-1).eventType,
            'CAPACITY_HELD',
          );
        }
        const approved = ok(
          await apply(capacityReviewer, admitted[0], 'review', { decision: 'APPROVE' }),
        ).record;
        assert.equal(approved.state, 'APPROVED');
        const replayKey = randomUUID();
        const [newSlot, repeated] = await Promise.all([
          apply(capacityAuthor, held[0], 'submit', {}, { key: replayKey }),
          apply(capacityAuthor, held[0], 'submit', {}, { key: replayKey }),
        ]);
        assert.deepEqual(ok(newSlot).record, ok(repeated).record);
        assert.equal(ok(newSlot).record.state, 'IN_REVIEW');
        assert.equal([newSlot, repeated].filter((x) => x.body.replayed).length, 1);
        const rows = ok(await request(capacityAuthor, '/records')).records;
        assert.equal(rows.filter((x) => x.state === 'IN_REVIEW').length, 4);
        assert.ok(
          verifyHistory(ok(newSlot).record, ok(await audit(capacityAuthor, held[0])).events),
        );
      },
    );
    await t.test(
      '34 author with no independent reviewer gets durable capacity HOLD',
      async () => {
        const draft = ok(await create(outside), 201).record;
        const held = ok(await apply(outside, draft, 'submit')).record;
        assert.equal(held.state, 'HOLD');
        assert.equal(held.decisionObject.reviewerCapacity.status, 'NO_INDEPENDENT_REVIEWER');
        assert.equal(held.decisionObject.reviewerCapacity.independentReviewers, 0);
        assert.equal(ok(await audit(outside, held)).events.at(-1).eventType, 'CAPACITY_HELD');
        rejected(
          await apply(outside, held, 'review', { decision: 'APPROVE' }),
          403,
          'SELF_APPROVAL',
        );
      },
    );
    await t.test(
      '35 database outage refuses success without exposing internal error',
      async () => {
        await pool.end();
        const result = await apply(author, record, 'submit');
        rejected(result, 503, 'DATABASE_UNAVAILABLE');
        assert.ok(!JSON.stringify(result.body).includes(runtimeUrl));
      },
    );
  } finally {
    await server.close();
    // pool.end() in the final outage scenario is intentional.
    if (!pool.ended) await pool.end();
    await admin.end();
  }
});
