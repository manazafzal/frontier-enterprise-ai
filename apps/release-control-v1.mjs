// Versioned offline release control. No authority to deploy or call a model.
import { createHash } from 'node:crypto';
import { canonical } from '../server-core.mjs';

export const POLICY_VERSION = 'release-control/v1';
const MAX_ROWS = 10_000;
const MAX_GROUPS = 100;
const FIXED = Object.freeze({
  maxPartitionRows: MAX_ROWS,
  maxGroups: MAX_GROUPS,
  httpRequestBytes: 524288,
  minSliceN: 100,
  minPositiveN: 20,
  minNegativeN: 20,
  accuracy: Object.freeze({ point: 0.90, lower: 0.85 }),
  alertCapture: Object.freeze({ point: 0.95, lower: 0.85 }),
  precision: Object.freeze({ point: 0.85, lower: 0.75 }),
  falseAlarmRate: Object.freeze({ point: 0.15, upper: 0.25 }),
  maxReviewFraction: 0.60,
  maxSliceMixTV: 0.10,
  maxPositiveShareDelta: 0.10,
  absoluteAlpha: 0.05,
  paired: Object.freeze({
    minSliceN: 100,
    minPositiveN: 20,
    margin: 0.10,
    recallMargin: 0.10,
    alpha: 0.05,
    maxCostIncrease: 0,
    falseNegativeCost: 10,
    falsePositiveCost: 1,
  }),
});

const isObj = (v) => v !== null && typeof v === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const exact = (obj, keys) =>
  isObj(obj) && Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
const name = (s, max = 120) =>
  typeof s === 'string' && s.length > 0 && s.length <= max && s.trim() === s;
const hexDigest = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const digest = (v) => createHash('sha256').update(canonical(v)).digest('hex');
const order = (rows) => rows.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function fail(code, message) {
  const error = new Error(message);
  error.reasonCode = code;
  throw error;
}

function validate(input) {
  if (!exact(input, [
    'mode', 'policyVersion', 'decisionAt', 'requiredSlices', 'expectedPairsBySlice', 'rows',
    'evaluationSource', 'reference',
  ])) fail('INVALID_ENVELOPE', 'Declare the exact controlled-input envelope.');
  if (input.mode !== 'controlled' || input.policyVersion !== POLICY_VERSION) {
    fail('UNSUPPORTED_POLICY', 'Unknown control policy; no threshold substitution is allowed.');
  }
  const timestamp = input.decisionAt;
  if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) ||
      new Date(timestamp).toISOString() !== timestamp) {
    fail('INVALID_TIME', 'Freeze an ISO-8601 UTC decision timestamp.');
  }
  const slices = input.requiredSlices;
  if (!Array.isArray(slices) || !slices.length || slices.length > MAX_GROUPS ||
      new Set(slices).size !== slices.length || !slices.every((s) => name(s, 80)) ||
      slices.includes('Overall')) {
    fail('INVALID_GROUPS', 'Declare one to 100 unique group names (Overall is reserved).');
  }
  const checkSource = (source) => exact(source, ['name', 'sha256']) &&
    name(source.name, 240) && hexDigest(source.sha256);
  if (!checkSource(input.evaluationSource) || !exact(input.reference, ['source', 'rows']) ||
      !checkSource(input.reference.source)) {
    fail('MISSING_SOURCE', 'Reference and evaluation partitions require source names and SHA-256.');
  }
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > MAX_ROWS ||
      !Array.isArray(input.reference.rows) || !input.reference.rows.length ||
      input.reference.rows.length > MAX_ROWS) {
    fail('ROW_LIMIT', 'Both partitions require one to 10,000 rows.');
  }
  if (!exact(input.expectedPairsBySlice, slices) ||
      !slices.every((s) => Number.isSafeInteger(input.expectedPairsBySlice[s]) &&
        input.expectedPairsBySlice[s] >= 1 && input.expectedPairsBySlice[s] <= MAX_ROWS) ||
      Object.values(input.expectedPairsBySlice).reduce((a, b) => a + b, 0) > MAX_ROWS) {
    fail('INVALID_EXPECTED_COUNTS', 'Declare at most 10,000 intended pairs across required groups.');
  }
  const evalIds = new Set();
  for (const r of input.rows) {
    if (!exact(r, ['id', 'slice', 'truth', 'baseline', 'candidate']) || !name(r.id) ||
      evalIds.has(r.id) || !slices.includes(r.slice) || ![0, 1].includes(r.truth) ||
      ![0, 1, null].includes(r.baseline) || ![0, 1, null].includes(r.candidate)) {
      fail('INVALID_EVALUATION_ROW', 'Evaluation rows require unique IDs, known slice and binary labels.');
    }
    evalIds.add(r.id);
  }
  const refIds = new Set();
  for (const r of input.reference.rows) {
    if (!exact(r, ['id', 'slice', 'truth']) || !name(r.id) ||
      refIds.has(r.id) || !slices.includes(r.slice) || ![0, 1].includes(r.truth)) {
      fail('INVALID_REFERENCE_ROW', 'Reference rows require unique IDs, known slice and binary truth.');
    }
    if (evalIds.has(r.id)) fail('OVERLAPPING_IDS', 'Reference and evaluation IDs must be disjoint.');
    refIds.add(r.id);
  }
  return {
    slices,
    rows: order(input.rows),
    referenceRows: order(input.reference.rows),
    referenceSource: input.reference.source,
    evaluationSource: input.evaluationSource,
    expected: input.expectedPairsBySlice,
    decisionAt: timestamp,
  };
}

function proportions(rows, slices) {
  return slices.map((slice) => {
    const group = rows.filter((r) => r.slice === slice);
    const positive = group.reduce((n, r) => n + r.truth, 0);
    return { slice, n: group.length, positive, negative: group.length - positive,
      share: group.length / rows.length, positiveShare: group.length ? positive / group.length : null };
  });
}

function shiftCheck(rows, referenceRows, slices) {
  const reference = proportions(referenceRows, slices), current = proportions(rows, slices);
  const bySlice = reference.map((r, i) => {
    const c = current[i];
    const adequate = r.n >= FIXED.minSliceN &&
      r.positive >= FIXED.minPositiveN && r.negative >= FIXED.minNegativeN;
    const delta = r.positiveShare === null || c.positiveShare === null
      ? null : Math.abs(r.positiveShare - c.positiveShare);
    return {
      slice: r.slice, reference: r, current: c, referenceAdequate: adequate,
      positiveShareDelta: delta,
      pass: adequate && delta !== null && delta <= FIXED.maxPositiveShareDelta + 1e-12,
    };
  });
  const mixTV = bySlice.reduce((n, s) => n + Math.abs(s.reference.share - s.current.share), 0) / 2;
  return {
    referenceRows: referenceRows.length, observedRows: rows.length, bySlice, mixTV,
    mixTVTarget: FIXED.maxSliceMixTV, positiveShareDeltaTarget: FIXED.maxPositiveShareDelta,
    decision: mixTV <= FIXED.maxSliceMixTV + 1e-12 && bySlice.every((s) => s.pass) ? 'PASS' : 'BLOCK',
  };
}

function lowerGate(k, n, target, lower, alpha, exactLower) {
  const estimate = n ? k / n : null;
  const bound = n ? exactLower(k, n, alpha) : null;
  return { numerator: k, denominator: n, estimate, lowerBound: bound, target,
    boundTarget: lower, pass: estimate !== null && bound !== null && estimate >= target && bound >= lower };
}

function checks(rows, model, alpha, exactLower) {
  let tp = 0, tn = 0, fp = 0, fn = 0, invalidPositive = 0, invalidNegative = 0;
  for (const r of rows) {
    if (r.truth === 1) {
      if (r[model] === 1) tp++;
      else if (r[model] === 0) fn++;
      else invalidPositive++;
    } else {
      if (r[model] === 0) tn++;
      else if (r[model] === 1) fp++;
      else invalidNegative++;
    }
  }
  const n = rows.length, totalPositive = tp + fn + invalidPositive;
  const totalNegative = tn + fp + invalidNegative;
  const lowerSpec = totalNegative ? exactLower(tn, totalNegative, alpha) : null;
  const falseAlarm = totalNegative ? (fp + invalidNegative) / totalNegative : null;
  const worstCaseReview = n ? (tp + fp + invalidPositive + invalidNegative) / n : null;
  const metrics = {
    accuracy: lowerGate(tp + tn, n,
      FIXED.accuracy.point, FIXED.accuracy.lower, alpha, exactLower),
    alertCapture: lowerGate(tp, totalPositive,
      FIXED.alertCapture.point, FIXED.alertCapture.lower, alpha, exactLower),
    precision: lowerGate(tp, tp + fp + invalidPositive + invalidNegative,
      FIXED.precision.point, FIXED.precision.lower, alpha, exactLower),
    falseAlarmRate: {
      numerator: fp + invalidNegative, denominator: totalNegative,
      estimate: falseAlarm, upperBound: lowerSpec === null ? null : 1 - lowerSpec,
      target: FIXED.falseAlarmRate.point, boundTarget: FIXED.falseAlarmRate.upper,
      pass: falseAlarm !== null && lowerSpec !== null &&
        falseAlarm <= FIXED.falseAlarmRate.point && 1 - lowerSpec <= FIXED.falseAlarmRate.upper,
    },
    reviewerCapacity: {
      numerator: tp + fp + invalidPositive + invalidNegative, denominator: n,
      estimate: worstCaseReview, target: FIXED.maxReviewFraction,
      pass: worstCaseReview !== null && worstCaseReview <= FIXED.maxReviewFraction,
    },
  };
  const reasons = Object.entries(metrics).filter(([, m]) => !m.pass).map(([k]) => k);
  if (invalidPositive + invalidNegative) reasons.push('incomplete_predictions');
  if (!(tp + fp && tn + fn)) reasons.push('one_answer_or_no_predictions');
  if (n < FIXED.minSliceN || totalPositive < FIXED.minPositiveN || totalNegative < FIXED.minNegativeN) {
    reasons.push('insufficient_class_coverage');
  }
  return { model, n, confusion: { tp, tn, fp, fn, invalidPositive, invalidNegative },
    metrics, reasons, decision: reasons.length ? 'BLOCK' : 'PASS' };
}

function snapshot(slices) {
  return {
    policyVersion: POLICY_VERSION,
    requiredSlices: slices,
    ...FIXED,
    absoluteOneSidedAlpha: FIXED.absoluteAlpha / (2 * (slices.length + 1) * 4),
  };
}

function attachReceipt(result, prepared, policy, requestHash) {
  const policyHash = digest(policy);
  const outputHash = digest(result);
  const core = {
    version: 'release-control-receipt/v1', decision: result.decision,
    policyVersion: POLICY_VERSION, policyHash, requestHash, outputHash,
    evidenceHashes: prepared ? {
      referenceRows: digest(prepared.referenceRows), evaluationRows: digest(prepared.rows),
      referenceSource: prepared.referenceSource.sha256, evaluationSource: prepared.evaluationSource.sha256,
    } : {},
    actor: 'UNAUTHENTICATED_OFFLINE_REVIEW',
    timestamp: prepared?.decisionAt ?? null,
    residualRiskFlags: [
      'NO_PRODUCTION_AUTHORITY', 'CALLER_SOURCE_HASHES_UNVERIFIED_BY_ENGINE',
      'LABEL_AND_SAMPLING_INDEPENDENCE_UNVERIFIED', 'UNSIGNED_LOCAL_REPLAY',
    ],
    signature: null,
  };
  const receipt = { ...core, receiptHash: digest(core) };
  return { ...result, details: { ...result.details, controlReceipt: receipt } };
}

// Verification requires the replay evidence and code; an unsigned hash is not
// authentication or a trusted timestamp. Runtime receipt is separate.
export function verifyControlReceipt(result, input) {
  try {
    const { controlReceipt: receipt, ...details } = result.details;
    const { receiptHash, ...core } = receipt;
    return receipt.version === 'release-control-receipt/v1' &&
      (input === undefined || receipt.requestHash === digest(input)) &&
      receipt.policyHash === digest(details.controlPolicy) &&
      receipt.decision === result.decision &&
      receipt.outputHash === digest({ ...result, details }) && receiptHash === digest(core);
  } catch {
    return false;
  }
}

export async function runControlled(input, { legacyRun, exactLower }) {
  let p, policy = snapshot([]), requestHash = null;
  try {
    const frozenInput = structuredClone(input);
    requestHash = digest(frozenInput);
    p = validate(frozenInput);
    policy = snapshot(p.slices);
    // Freeze all comparative settings as well as the absolute and shift criteria.
    const paired = await legacyRun({
      mode: 'paired', policy: { ...FIXED.paired, requiredSlices: p.slices },
      expectedPairsBySlice: p.expected, rows: p.rows,
    });
    const reasonCodes = [];
    const coverage = p.slices.map((s) => {
      const submitted = p.rows.filter((r) => r.slice === s).length;
      return { slice: s, submitted, intended: p.expected[s], pass: submitted === p.expected[s] };
    });
    if (coverage.some((c) => !c.pass)) reasonCodes.push('COUNT_MISMATCH');
    const subgroup = [
      ...p.slices.map((slice) => ({ slice, rows: p.rows.filter((r) => r.slice === slice) })),
      { slice: 'Overall', rows: p.rows },
    ].map(({ slice, rows }) => ({
      slice, baseline: checks(rows, 'baseline', policy.absoluteOneSidedAlpha, exactLower),
      candidate: checks(rows, 'candidate', policy.absoluteOneSidedAlpha, exactLower),
    }));
    for (const g of subgroup) {
      for (const arm of ['baseline', 'candidate']) {
        if (g[arm].decision !== 'PASS') reasonCodes.push('ABSOLUTE_CONTROL_FAILED');
      }
    }
    const shift = shiftCheck(p.rows, p.referenceRows, p.slices);
    if (shift.decision !== 'PASS') reasonCodes.push('DISTRIBUTION_SHIFT_OR_INSUFFICIENT_REFERENCE');
    if (paired.decision !== 'PASS') reasonCodes.push('PAIRED_REVIEW_BLOCK');
    const decision = reasonCodes.length ? 'BLOCK' : 'PASS';
    const result = {
      ...paired, decision,
      summary: decision === 'PASS'
        ? 'All pinned offline controls passed; no deployment authority.'
        : 'At least one mandatory offline control failed; release withheld.',
      metrics: { ...paired.metrics, controlDecision: decision, shiftDecision: shift.decision },
      details: {
        ...paired.details,
        controlPolicy: policy,
        control: {
          decision, reasonCodes: [...new Set(reasonCodes)], coverage, subgroup, shift,
          referenceSource: p.referenceSource, evaluationSource: p.evaluationSource,
        },
      },
      limitations: [
        ...paired.limitations,
        'Shift is a deterministic observed mix/prevalence check, not a proof of generalization.',
        'Review capacity is an explicit experimental sample fraction, not a staffing or live SLA prediction.',
        'Reference source hashes and labels are caller assertions; exact ID disjointness does not prove independence.',
      ],
    };
    return attachReceipt(result, p, policy, requestHash);
  } catch (error) {
    return attachReceipt({
      decision: 'BLOCK', summary: 'Controlled evidence invalid; release withheld.', metrics: {},
      details: {
        absoluteDecision: 'NOT EVALUATED', relativeDecision: 'NOT EVALUATED',
        reason: error.message, controlPolicy: policy,
        control: { decision: 'BLOCK', reasonCodes: [error.reasonCode ?? 'CONTROL_UNAVAILABLE'] },
      },
      limitations: ['No release may be inferred from incomplete evidence.'],
    }, p, policy, requestHash);
  }
}
