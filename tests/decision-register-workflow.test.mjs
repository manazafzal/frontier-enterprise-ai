import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createActorRegistry, parseStrictJson } from '../register-server/http.mjs';
import { localDatabasePool } from '../register-server/store.mjs';
import { appendEvent, transition, verifyHistory } from '../register-server/policy.mjs';
import { CASES } from '../web/decision-register/register.mjs';

const scope = CASES.find((item) => item.id === 'individual-lease').assumptions;
const versions = { vendor: 'vendor-v1', data: 'data-v1', rules: 'rules-v1' };
const body = { caseId: 'individual-lease', assumptions: scope, policyVersions: versions };
const actor = { id: 'author', workspace: 'demo-a', roles: ['author'] };
const at = '2026-12-29T00:00:00.000Z';

test('strict JSON rejects escaped duplicates, invalid nesting and malformed values', () => {
  assert.deepEqual(parseStrictJson(' {"array":[{"key":"a\\\"b"},1,false,null]} '), {
    array: [{ key: 'a"b' }, 1, false, null],
  });
  for (const raw of [
    '{"x":1,"\\u0078":2}',
    '{"a":{"z":1,"z":2}}',
    '{',
    '['.repeat(18) + '0' + ']'.repeat(18),
  ]) {
    assert.throws(() => parseStrictJson(raw), /JSON|nesting/);
  }
});

test('configured identity is server-owned, tokens and actor identifiers unique', () => {
  const a = { ...actor, token: randomBytes(32).toString('base64url') };
  const b = {
    id: 'reviewer',
    workspace: 'demo-a',
    roles: ['reviewer'],
    token: randomBytes(32).toString('base64url'),
  };
  const auth = createActorRegistry([a, b]);
  assert.deepEqual(auth('Bearer ' + a.token), actor);
  assert.throws(() => auth('Bearer ' + randomBytes(32).toString('base64url')), /token/);
  assert.throws(() => createActorRegistry([a, { ...b, token: a.token }]), /Duplicate/);
  assert.throws(() => createActorRegistry([a, { ...b, id: a.id }]), /Duplicate/);
  assert.throws(() => createActorRegistry([a, { ...b, roles: ['admin'] }]), /Invalid/);
});

test('hash chain rejects event removal, malformed history and projection changes', () => {
  const created = transition('create', null, body, actor, at, randomUUID());
  const first = appendEvent(created.record, created.eventType, actor, at, null);
  const firstRecord = { ...created.record, headHash: first.hash };
  const submitted = transition('submit', firstRecord, { expectedVersion: 1 }, actor, at);
  const second = appendEvent(submitted.record, submitted.eventType, actor, at, first.hash);
  const record = { ...submitted.record, headHash: second.hash };
  assert.equal(verifyHistory(record, [first, second]), true);
  assert.equal(verifyHistory(record, [second]), false);
  assert.equal(verifyHistory(record, [second, first]), false);
  assert.equal(verifyHistory(record, [first, null]), false);
  assert.equal(verifyHistory(record, null), false);
  assert.equal(verifyHistory(null, [first]), false);
  assert.equal(verifyHistory({ ...record, state: 'APPROVED' }, [first, second]), false);
  assert.equal(verifyHistory(record, [first, { ...second, at: 'changed' }]), false);
});

test('refuse hosted, credential options, and malformed database URLs before connection', () => {
  for (const url of [
    'postgresql://user@example.invalid/data',
    'postgresql://user@localhost/data',
    'postgresql://user@127.0.0.1/data?host=example.invalid',
    'postgresql://user@127.0.0.1/',
    'http://127.0.0.1/data',
    'bad',
  ])
    assert.throws(() => localDatabasePool(url), /loopback|Local PostgreSQL/);
});

test('legacy event projection remains verifiable when return reason metadata is introduced', () => {
  const created = transition('create', null, body, actor, at, randomUUID());
  // Old schema projections did not have a returnReview field; do not rewrite stored history.
  delete created.record.returnReview;
  const first = appendEvent(created.record, created.eventType, actor, at, null);
  const legacy = { ...created.record, headHash: first.hash };
  assert.ok(verifyHistory(legacy, [first]));
  const submitted = transition('submit', legacy, { expectedVersion: 1 }, actor, at);
  assert.equal(submitted.record.returnReview, null);
  const second = appendEvent(submitted.record, submitted.eventType, actor, at, first.hash);
  assert.ok(verifyHistory({ ...submitted.record, headHash: second.hash }, [first, second]));
});
