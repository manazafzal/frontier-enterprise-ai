import { createHash } from 'node:crypto';
import { classify, CASES, FIELD_NAMES } from '../web/decision-register/register.mjs';
import { reviewHoldReason } from '../web/decision-register/review-hold.mjs';
import { isReturnReason } from '../web/decision-register/review-reasons.mjs';
import { canonical } from '../server-core.mjs';

export const SCOPE =
  'Fictional research workflow only. No real personal data, decision about a person, ' +
  'external publication, legal advice or compliance certification.';
export const RULESET = 'APP-1.7-1.9-scope-v1';
export const MAX_EVENTS = 100;
export const MAX_RECORDS = 50;
export const GENESIS = null;

export class RegisterError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const reject = (code, message, status) => {
  throw new RegisterError(code, message, status);
};
const own = (o, key) => Object.hasOwn(o, key);
export const hash = (value) =>
  createHash('sha256').update(canonical(value), 'utf8').digest('hex');

export function exactObject(value, keys) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !own(value, key))
  )
    reject('INVALID_INPUT', 'Unexpected or missing fields in request');
}
const versions = Object.freeze({
  vendor: ['vendor-v1', 'vendor-v2'],
  data: ['data-v1', 'data-v2'],
  rules: ['rules-v1', 'rules-v2'],
});

export function intake(caseId, assumptions, policyVersions) {
  if (!CASES.some((c) => c.id === caseId)) reject('INVALID_INPUT', 'Unknown fictional case');
  exactObject(assumptions, Object.keys(FIELD_NAMES));
  exactObject(policyVersions, Object.keys(versions));
  for (const [key, allowed] of Object.entries(versions)) {
    if (!allowed.includes(policyVersions[key]))
      reject('INVALID_INPUT', 'Unsupported fictional version');
  }
  let classification;
  try {
    classification = classify(caseId, assumptions);
  } catch {
    reject('INVALID_INPUT', 'Unsupported fictional assumption');
  }
  // Keep the legal scope classifier unchanged; refuse review when an
  // actual decision kind or data category is unconfirmed by the case.
  const holdReason = reviewHoldReason(caseId, assumptions, classification);
  return {
    caseId,
    assumptions,
    policyVersions,
    classification,
    classifierVersion: RULESET,
    holdReason,
  };
}
export const projection = ({ headHash, ...record }) => record;
function scopeHash(record) {
  return hash({
    caseId: record.caseId,
    assumptions: record.assumptions,
    policyVersions: record.policyVersions,
    classification: record.classification,
    classifierVersion: record.classifierVersion,
  });
}
export function needRole(actor, role) {
  if (!actor.roles.includes(role))
    reject('FORBIDDEN', 'Actor is not authorized for this operation', 403);
}
function needAuthor(record, actor) {
  needRole(actor, 'author');
  if (record.authorId !== actor.id)
    reject('FORBIDDEN', 'Only the record author can perform this operation', 403);
}
function expectedVersion(body, record) {
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) {
    reject('INVALID_INPUT', 'A positive integer expectedVersion is required');
  }
  if (body.expectedVersion !== record.version)
    reject('STALE_VERSION', 'Refresh the latest record version', 409);
}
function needState(record, state) {
  if (record.state === 'HOLD')
    reject(
      'HOLD_REQUIRES_EVIDENCE',
      'Resolve missing scope or draft evidence before review',
      409,
    );
  if (record.state !== state)
    reject('INVALID_TRANSITION', 'Operation not allowed in current state', 409);
}

export function transition(action, old, body, actor, at, id) {
  if (!old) {
    if (action !== 'create') reject('NOT_FOUND', 'Record not found', 404);
    needRole(actor, 'author');
    exactObject(body, ['caseId', 'assumptions', 'policyVersions']);
    const result = intake(body.caseId, body.assumptions, body.policyVersions);
    return {
      eventType: 'CREATED',
      record: {
        id,
        workspace: actor.workspace,
        authorId: actor.id,
        version: 1,
        ...result,
        state: result.holdReason ? 'HOLD' : 'DRAFT',
        approval: null,
        returnReview: null,
        createdAt: at,
        updatedAt: at,
      },
    };
  }
  if (old.version >= MAX_EVENTS)
    reject('RECORD_LIMIT', 'Research record event limit reached', 409);
  const next = { ...projection(old), version: old.version + 1, updatedAt: at };
  if (action === 'edit') {
    needAuthor(old, actor);
    exactObject(body, ['expectedVersion', 'assumptions', 'policyVersions']);
    expectedVersion(body, old);
    const result = intake(old.caseId, body.assumptions, body.policyVersions);
    const candidate = { ...next, ...result };
    if (scopeHash(old) === scopeHash(candidate))
      reject('NO_CHANGE', 'No material intake change', 409);
    return {
      eventType: 'REOPENED',
      record: {
        ...candidate,
        approval: null,
        state: result.holdReason ? 'HOLD' : 'DRAFT',
      },
    };
  }
  if (action === 'review') {
    exactObject(
      body,
      body?.decision === 'RETURN'
        ? ['expectedVersion', 'decision', 'reasonCode']
        : ['expectedVersion', 'decision'],
    );
    needRole(actor, 'reviewer');
    if (old.authorId === actor.id)
      reject('SELF_APPROVAL', 'Author cannot independently review their own record', 403);
    expectedVersion(body, old);
    needState(old, 'IN_REVIEW');
    if (!['APPROVE', 'RETURN'].includes(body.decision))
      reject('INVALID_INPUT', 'Unsupported review decision');
    if (body.decision === 'RETURN') {
      if (!isReturnReason(body.reasonCode))
        reject('INVALID_INPUT', 'Select a bounded fictional clarification reason');
      return {
        eventType: 'RETURNED',
        record: {
          ...next,
          state: 'DRAFT',
          approval: null,
          returnReview: {
            reasonCode: body.reasonCode,
            reviewerId: actor.id,
            reviewedVersion: old.version,
            returnedVersion: next.version,
            returnedAt: at,
            scopeHash: scopeHash(old),
          },
        },
      };
    }
    return {
      eventType: 'APPROVED',
      record: {
        ...next,
        state: 'APPROVED',
        returnReview: null,
        approval: {
          reviewerId: actor.id,
          approvedAt: at,
          approvedVersion: next.version,
          scopeHash: scopeHash(old),
        },
      },
    };
  }
  needAuthor(old, actor);
  exactObject(body, ['expectedVersion']);
  expectedVersion(body, old);
  if (action === 'submit') {
    needState(old, 'DRAFT');
    return {
      eventType: 'SUBMITTED',
      record: { ...next, state: 'IN_REVIEW', approval: null, returnReview: null },
    };
  }
  if (action === 'publish') {
    needState(old, 'APPROVED');
    if (
      !old.approval ||
      old.approval.reviewerId === old.authorId ||
      old.approval.approvedVersion !== old.version ||
      old.approval.scopeHash !== scopeHash(old)
    )
      reject('STALE_APPROVAL', 'Independent approval no longer applies', 409);
    return { eventType: 'PUBLISHED_LOCAL', record: { ...next, state: 'PUBLISHED' } };
  }
  reject('INVALID_INPUT', 'Unsupported record operation');
}

export function appendEvent(record, eventType, actor, at, previousHash) {
  const payload = {
    schemaVersion: 1,
    sequence: record.version,
    eventType,
    workspace: record.workspace,
    recordId: record.id,
    actorId: actor.id,
    actorRoles: [...actor.roles].sort(),
    at,
    previousHash,
    projection: projection(record),
  };
  return { ...payload, hash: hash(payload) };
}

export function verifyHistory(record, events) {
  if (
    !record ||
    typeof record !== 'object' ||
    !Array.isArray(events) ||
    !events.length ||
    events.length !== record.version ||
    events.length > MAX_EVENTS
  )
    return false;
  let prev = GENESIS;
  for (let i = 0; i < events.length; i++) {
    if (!events[i] || typeof events[i] !== 'object' || Array.isArray(events[i])) return false;
    const { hash: digest, ...payload } = events[i];
    if (
      payload.schemaVersion !== 1 ||
      payload.sequence !== i + 1 ||
      payload.workspace !== record.workspace ||
      payload.recordId !== record.id ||
      payload.previousHash !== prev ||
      payload.projection?.version !== i + 1 ||
      payload.projection?.workspace !== record.workspace ||
      payload.projection?.id !== record.id ||
      hash(payload) !== digest
    )
      return false;
    prev = digest;
  }
  return (
    prev === record.headHash &&
    canonical(events.at(-1).projection) === canonical(projection(record))
  );
}
