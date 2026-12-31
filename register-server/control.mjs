// Versioned control envelope for the local, fictional review workflow. Keep the
// prior transition function as the historical scenario replay implementation.
import {
  exactObject,
  hash,
  intake,
  needRole,
  projection,
  RegisterError,
  RULESET,
  MAX_EVENTS,
  MAX_RECORDS,
  SCOPE,
  transition,
} from './policy.mjs';
import { CASES, FIELD_NAMES } from '../web/decision-register/register.mjs';

export const CONTROL_VERSION = 'decision-register-control-v1';
export const REVIEW_QUEUE_LIMIT = 4;
const fail = (code, message) => {
  throw new RegisterError(code, message, 409);
};

function evidenceSnapshot(record) {
  const selected = CASES.find((item) => item.id === record.caseId);
  const evidence = Object.keys(FIELD_NAMES)
    .sort()
    .map((field) => {
      const value = record.assumptions[field];
      const declared = value !== 'unknown';
      const payload = {
        field,
        value,
        caseId: record.caseId,
        policyVersions: record.policyVersions,
      };
      return {
        field,
        value,
        digest: hash(payload),
        kind: 'FICTIONAL_AUTHOR_DECLARATION',
        state: declared ? 'DECLARED' : 'MISSING',
        fixtureDigest: hash(selected),
      };
    });
  const disclosure = record.classification.status === 'DISCLOSURE_REVIEW';
  const applicability = [
    {
      field: 'decisionKind',
      state:
        disclosure && selected.assumptions.role !== record.assumptions.role
          ? 'MISSING'
          : 'DECLARED_OR_NOT_APPLICABLE',
    },
    {
      field: 'personalInformationCategories',
      state:
        disclosure &&
        record.assumptions.personal === 'yes' &&
        selected.assumptions.personal !== 'yes'
          ? 'MISSING'
          : 'DECLARED_OR_NOT_APPLICABLE',
    },
  ];
  const required = [...evidence, ...applicability];
  const missingDeclarations = required
    .filter((item) => item.state === 'MISSING')
    .map((item) => item.field);
  const scope = {
    kind: 'FICTIONAL_APP_DISCLOSURE_SCOPE',
    boundary: SCOPE,
    caseId: record.caseId,
    classifierVersion: record.classifierVersion,
    policyVersions: record.policyVersions,
    classification: record.classification,
  };
  return {
    scope,
    evidence,
    applicability,
    missingDeclarations,
    evidenceCompleteness: {
      complete: required.length - missingDeclarations.length,
      required: required.length,
      // Exact fraction. A high declaration score is NOT confidence or human evidence.
      measure: 'FICTIONAL_DECLARATION_COMPLETENESS_NOT_CONFIDENCE',
    },
    evidenceDigest: hash({ scope, evidence, applicability }),
  };
}
function reviewEvidence(record, snapshot) {
  const confirmed =
    ['APPROVED', 'PUBLISHED'].includes(record.state) &&
    record.approval?.reviewerId &&
    record.approval.reviewerId !== record.authorId &&
    record.approval.decisionDigest === snapshot.evidenceDigest;
  const missingEvidence = [
    ...snapshot.missingDeclarations,
    ...(confirmed ? [] : ['independentReview']),
  ];
  return {
    missingEvidence,
    independentReview: confirmed
      ? { status: 'SIMULATED_REVIEW_CONFIRMED', reviewerId: record.approval.reviewerId }
      : { status: 'MISSING', reviewerId: null },
    // Full evidence checklist, including the simulated independent review.
    completeness: {
      complete: snapshot.evidenceCompleteness.required + 1 - missingEvidence.length,
      required: snapshot.evidenceCompleteness.required + 1,
      measure: 'FICTIONAL_CHECKLIST_COMPLETENESS_NOT_CONFIDENCE',
    },
  };
}
function capacityCheck(observation, record) {
  if (
    !observation ||
    !Number.isInteger(observation.used) ||
    observation.used < 0 ||
    observation.used > MAX_RECORDS ||
    !Array.isArray(observation.reviewerIds) ||
    observation.reviewerIds.some((id) => typeof id !== 'string') ||
    new Set(observation.reviewerIds).size !== observation.reviewerIds.length
  )
    return {
      status: 'UNKNOWN',
      limit: REVIEW_QUEUE_LIMIT,
      used: null,
      independentReviewers: null,
    };
  const independentReviewers = observation.reviewerIds.filter(
    (id) => id !== record.authorId,
  ).length;
  const status =
    independentReviewers === 0
      ? 'NO_INDEPENDENT_REVIEWER'
      : observation.used >= REVIEW_QUEUE_LIMIT
        ? 'EXHAUSTED'
        : 'AVAILABLE';
  return { status, limit: REVIEW_QUEUE_LIMIT, used: observation.used, independentReviewers };
}

export function isCapacityHold(record) {
  return record?.state === 'HOLD' && record.decisionObject?.holdKind === 'REVIEW_CAPACITY';
}
function checkOldEvidence(old) {
  if (!old?.decisionObject)
    fail('REOPEN_REQUIRED', 'Open a new version before using legacy approval');
  const expected = evidenceSnapshot(old);
  const review = reviewEvidence(old, expected);
  if (
    old.decisionObject.schemaVersion !== CONTROL_VERSION ||
    old.decisionObject.version !== old.version ||
    old.decisionObject.evidenceDigest !== expected.evidenceDigest ||
    hash(old.decisionObject.evidence) !== hash(expected.evidence) ||
    hash(old.decisionObject.scope) !== hash(expected.scope) ||
    hash(old.decisionObject.applicability) !== hash(expected.applicability) ||
    hash(old.decisionObject.missingDeclarations) !== hash(expected.missingDeclarations) ||
    hash(old.decisionObject.missingEvidence) !== hash(review.missingEvidence) ||
    hash(old.decisionObject.independentReview) !== hash(review.independentReview) ||
    hash(old.decisionObject.completeness) !== hash(review.completeness) ||
    old.decisionObject.state !== old.state ||
    hash(old.decisionObject.evidenceCompleteness) !== hash(expected.evidenceCompleteness)
  )
    fail('INTEGRITY_ERROR', 'Stored control envelope cannot be verified');
}

/**
 * The private server supplies the observed queue occupancy and configured
 * reviewers while holding its workspace transaction lock. No client-controlled
 * capacity, confirmation, evidence hash or actor identity is accepted.
 */
export function enterpriseTransition(action, old, body, actor, at, id, observation) {
  let next;
  if (old && (old.decisionObject || action !== 'edit')) checkOldEvidence(old);
  if (old && action === 'edit' && !old.decisionObject) {
    // Additive upgrade of an old record, even when declarations do not change.
    // Never rewrite its historical event or reuse its approval.
    needRole(actor, 'author');
    if (old.authorId !== actor.id)
      throw new RegisterError('FORBIDDEN', 'Only the author may edit', 403);
    exactObject(body, ['expectedVersion', 'assumptions', 'policyVersions']);
    if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
      throw new RegisterError(
        'INVALID_INPUT',
        'A positive integer expectedVersion is required',
      );
    if (body.expectedVersion !== old.version)
      fail('STALE_VERSION', 'Refresh the latest record version');
    if (old.version >= MAX_EVENTS) fail('RECORD_LIMIT', 'Research record event limit reached');
    const result = intake(old.caseId, body.assumptions, body.policyVersions);
    next = {
      eventType: 'REOPENED',
      record: {
        ...projection(old),
        ...result,
        version: old.version + 1,
        updatedAt: at,
        approval: null,
        returnReview: null,
        state: result.holdReason ? 'HOLD' : 'DRAFT',
      },
    };
  } else {
    // Capacity HOLD can be retried on the current exact version without changing
    // evidence. All other HOLDs retain the original strict review gate.
    const retry = action === 'submit' && isCapacityHold(old);
    const input = retry ? { ...old, state: 'DRAFT', holdReason: null } : old;
    next = transition(action, input, body, actor, at, id);
  }
  const record = next.record;
  const evidence = evidenceSnapshot(record);
  if (record.classifierVersion !== RULESET)
    fail('REOPEN_REQUIRED', 'Classifier version changed');
  const capacity = capacityCheck(observation, record);
  let holdKind = record.state === 'HOLD' ? 'EVIDENCE' : null;
  if (action === 'submit') {
    if (evidence.missingDeclarations.length || record.holdReason)
      fail('HOLD_REQUIRES_EVIDENCE', 'Resolve all missing fictional declarations first');
    if (capacity.status !== 'AVAILABLE') {
      record.state = 'HOLD';
      record.holdReason =
        'Review capacity unavailable: ' + capacity.status + '. Retry when capacity returns.';
      next.eventType = 'CAPACITY_HELD';
      holdKind = 'REVIEW_CAPACITY';
    }
  }
  if (action === 'review' && body.decision === 'APPROVE') {
    if (
      evidence.missingDeclarations.length ||
      old.decisionObject.reviewerCapacity.status !== 'AVAILABLE'
    )
      fail('HOLD_REQUIRES_EVIDENCE', 'No complete, admitted review envelope');
    record.approval.decisionDigest = evidence.evidenceDigest;
  }
  if (action === 'publish' && old.approval?.decisionDigest !== evidence.evidenceDigest)
    fail('STALE_APPROVAL', 'Approval does not cover the current evidence envelope');
  record.decisionObject = {
    schemaVersion: CONTROL_VERSION,
    version: record.version,
    ...evidence,
    ...reviewEvidence(record, evidence),
    reviewerCapacity: capacity,
    holdKind,
    state: record.state,
    // A non-HOLD disclosure outcome is always conditional on simulated independent approval.
    outcome: ['APPROVED', 'PUBLISHED'].includes(record.state)
      ? record.classification.status
      : 'HOLD',
    scopeKind: 'LOCAL_FICTIONAL_REVIEW_ONLY',
  };
  return next;
}
