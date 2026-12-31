// Reviewer-facing absolute-plus-relative decision wrapper. Original paired engine is immutable.
import { evaluate, fixture } from './evaldiff.mjs';
import { runControlled } from './release-control-v1.mjs';

const DEFAULT_SLICES = ['standard', 'priority'];
const MAX_PAIRS = 10000;
const policyKeys = [
  'requiredSlices',
  'minSliceN',
  'minPositiveN',
  'margin',
  'recallMargin',
  'alpha',
  'maxCostIncrease',
  'falseNegativeCost',
  'falsePositiveCost',
];
const requestKeys = ['mode', 'policy', 'rows', 'expectedPairsBySlice'];
const rowKeys = ['id', 'slice', 'truth', 'baseline', 'candidate'];
const thresholds = Object.freeze({
  recall: Object.freeze({ point: 0.95, lower: 0.85 }),
  precision: Object.freeze({ point: 0.85, lower: 0.75 }),
  specificity: Object.freeze({ point: 0.85, lower: 0.75 }),
});
const obj = (v) =>
  v !== null &&
  typeof v === 'object' &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const exactKeys = (v, allowed) => obj(v) && Object.keys(v).every((k) => allowed.includes(k));
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const ratio = (k, n) => (n > 0 ? k / n : null);
const arms = ['baseline', 'candidate'];

function checkPolicy(policy) {
  if (policy === undefined) return {};
  if (!exactKeys(policy, policyKeys))
    throw Error('Unknown or malformed paired policy setting.');
  for (const [k, v] of Object.entries(policy)) {
    if (k === 'requiredSlices') {
      if (
        !Array.isArray(v) ||
        !v.length ||
        v.length > 100 ||
        new Set(v).size !== v.length ||
        v.some((s) => typeof s !== 'string' || !s.trim() || s !== s.trim() || s.length > 80)
      ) {
        throw Error('Required slices must be unique named groups.');
      }
    } else if (k === 'minSliceN' && (!Number.isSafeInteger(v) || !inRange(v, 20, MAX_PAIRS))) {
      throw Error('Minimum pairs must be an integer from 20 to 10,000.');
    } else if (
      k === 'minPositiveN' &&
      (!Number.isSafeInteger(v) || !inRange(v, 10, MAX_PAIRS))
    ) {
      throw Error('Minimum positive cases must be an integer from 10 to 10,000.');
    } else if (['margin', 'recallMargin'].includes(k) && !inRange(v, 0, 0.25)) {
      throw Error(k + ' must be a fraction between 0 and 0.25.');
    } else if (
      k === 'alpha' &&
      (!inRange(v, Number.MIN_VALUE, 0.1) ||
        !(v / (3 * ((policy.requiredSlices ?? DEFAULT_SLICES).length + 1)) / 8 > 0))
    ) {
      throw Error('Paired alpha must be positive and at most 0.1.');
    } else if (
      ['maxCostIncrease', 'falseNegativeCost', 'falsePositiveCost'].includes(k) &&
      !inRange(v, 0, 1e6)
    ) {
      throw Error(k + ' must be finite and between 0 and 1,000,000.');
    }
  }
  if ((policy.falseNegativeCost ?? 10) + (policy.falsePositiveCost ?? 1) === 0) {
    throw Error('At least one error cost must be positive.');
  }
  return policy;
}

function prepare(input) {
  if (!exactKeys(input, requestKeys))
    throw Error('Unknown request field or malformed request.');
  const policy = checkPolicy(input.policy);
  const slices = policy.requiredSlices ?? DEFAULT_SLICES;
  const mode = Object.hasOwn(input, 'mode')
    ? input.mode
    : (input.rows === undefined ? 'fixture' : 'paired');
  if (!['fixture', 'paired'].includes(mode))
    throw Error('Select fixture or paired review mode.');
  let rows, expected;
  if (mode === 'fixture') {
    if (Object.hasOwn(input, 'rows') || Object.hasOwn(input, 'expectedPairsBySlice')) {
      throw Error('Fixture mode cannot accept caller rows or counts. Select paired mode.');
    }
    if (slices.length !== 2 || !DEFAULT_SLICES.every((s) => slices.includes(s))) {
      throw Error('The bundled fixture has exactly standard and priority slices.');
    }
    rows = fixture();
    expected = { standard: 800, priority: 800 };
  } else {
    rows = input.rows;
    expected = input.expectedPairsBySlice;
    if (
      !exactKeys(expected, slices) ||
      Object.keys(expected).length !== slices.length ||
      !slices.every(
        (s) =>
          Object.hasOwn(expected, s) &&
          Number.isSafeInteger(expected[s]) &&
          inRange(expected[s], 1, MAX_PAIRS),
      )
    ) {
      throw Error('Declare the intended integer pair count for every required slice.');
    }
    if (Object.values(expected).reduce((a, b) => a + b, 0) > MAX_PAIRS) {
      throw Error('The reviewer workflow accepts at most 10,000 intended cases.');
    }
    if (!Array.isArray(rows) || rows.length > MAX_PAIRS) {
      throw Error('Provide an array of at most 10,000 paired rows.');
    }
  }
  const seen = new Set();
  for (const row of rows) {
    if (
      !exactKeys(row, rowKeys) ||
      Object.keys(row).length !== rowKeys.length ||
      typeof row.id !== 'string' ||
      !row.id.trim() ||
      row.id !== row.id.trim() ||
      row.id.length > 120 ||
      seen.has(row.id) ||
      !slices.includes(row.slice) ||
      ![0, 1].includes(row.truth) ||
      ![0, 1, null].includes(row.baseline) ||
      ![0, 1, null].includes(row.candidate)
    ) {
      throw Error(
        'Rows must have unique IDs, declared slices, binary truth, and binary or null predictions.',
      );
    }
    seen.add(row.id);
  }
  const coverage = slices.map((slice) => {
    const actual = rows.filter((r) => r.slice === slice);
    const intended = expected[slice];
    const complete = actual.filter((r) => r.baseline !== null && r.candidate !== null).length;
    return {
      slice,
      intended,
      submitted: actual.length,
      complete,
      incomplete: actual.length - complete,
      countMatches: actual.length === intended,
    };
  });
  return { mode, policy, slices, rows, coverage };
}

// Finite-binomial upper tail. Bisection inverts it to a one-sided exact CP lower bound.
function upperTail(k, n, p) {
  if (k === 0 || p === 1) return 1;
  if (p === 0) return 0;
  let sum = 0,
    logChoose = 0;
  const lp = Math.log(p),
    lq = Math.log1p(-p);
  for (let i = 0; i <= n; i++) {
    if (i >= k) sum += Math.exp(logChoose + i * lp + (n - i) * lq);
    if (i < n) logChoose += Math.log(n - i) - Math.log(i + 1);
  }
  return Math.min(1, sum);
}
export function exactLower(k, n, alpha) {
  if (
    !Number.isSafeInteger(k) ||
    !Number.isSafeInteger(n) ||
    k < 0 ||
    n < 1 ||
    k > n ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1
  )
    return null;
  if (k === 0) return 0;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (upperTail(k, n, mid) < alpha) lo = mid;
    else hi = mid;
  }
  return lo;
}
function metric(k, n, threshold, alpha) {
  const value = ratio(k, n),
    lower = exactLower(k, n, alpha);
  return {
    numerator: k,
    denominator: n,
    value,
    lower,
    target: threshold.point,
    lowerTarget: threshold.lower,
    pass:
      value !== null && lower !== null && value >= threshold.point && lower >= threshold.lower,
  };
}
function absolute(rows, role, alpha) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0,
    invalidPositive = 0,
    invalidNegative = 0;
  for (const row of rows) {
    const p = row[role];
    if (row.truth === 1) {
      if (p === 1) tp++;
      else if (p === 0) fn++;
      else invalidPositive++;
    } else {
      if (p === 0) tn++;
      else if (p === 1) fp++;
      else invalidNegative++;
    }
  }
  const valid = tp + tn + fp + fn,
    labelCoverage = tp + fp > 0 && tn + fn > 0;
  const metrics = {
    recall: metric(tp, tp + fn + invalidPositive, thresholds.recall, alpha),
    precision: metric(tp, tp + fp, thresholds.precision, alpha),
    specificity: metric(tn, tn + fp + invalidNegative, thresholds.specificity, alpha),
  };
  const reasons = [];
  if (valid !== rows.length) reasons.push('Invalid or missing predictions.');
  if (!labelCoverage) reasons.push('Model does not return both answer labels.');
  if (tp + fn + invalidPositive === 0 || tn + fp + invalidNegative === 0)
    reasons.push('Both reference classes required.');
  for (const [name, m] of Object.entries(metrics))
    if (!m.pass) reasons.push(name + ' below threshold or unavailable.');
  return {
    intended: rows.length,
    valid,
    invalid: rows.length - valid,
    labelCoverage,
    confusion: { tp, tn, fp, fn, invalidPositive, invalidNegative },
    strictAccuracy: ratio(tp + tn, rows.length),
    metrics,
    reasons,
    decision: reasons.length ? 'BLOCK' : 'PASS',
  };
}
function blocked(summary, details = {}) {
  return {
    decision: 'BLOCK',
    summary,
    metrics: {},
    details,
    limitations: ['Research review only. No production release authority or model inference.'],
  };
}
export async function run(input = {}) {
  if (input?.mode === 'controlled') return runControlled(input, { legacyRun: run, exactLower });
  try {
    const { mode, policy, slices, rows, coverage } = prepare(input);
    const provenance =
      mode === 'fixture' ? 'BUNDLED SYNTHETIC FIXTURE' : 'CALLER SUPPLIED / NOT VERIFIED';
    if (coverage.some((c) => !c.countMatches)) {
      return blocked('Intended case counts do not match submitted rows. Review withheld.', {
        coverage,
        provenance,
        absoluteDecision: 'NOT EVALUATED',
        relativeDecision: 'NOT EVALUATED',
        reason:
          'Correct missing or extra rows against the predeclared counts before reviewing.',
      });
    }
    const alpha = 0.05 / (2 * slices.length * 3);
    const absoluteBySlice = slices.map((slice) => ({
      slice,
      ...Object.fromEntries(
        arms.map((role) => [
          role,
          absolute(
            rows.filter((r) => r.slice === slice),
            role,
            alpha,
          ),
        ]),
      ),
    }));
    const basePass = absoluteBySlice.every((s) => s.baseline.decision === 'PASS');
    const candidatePass = absoluteBySlice.every((s) => s.candidate.decision === 'PASS');
    const complete = rows.filter((r) => r.baseline !== null && r.candidate !== null);
    // Never let a complete-case paired estimate override incomplete intended coverage.
    const paired = complete.length ? evaluate(complete, policy) : null;
    const absPass = basePass && candidatePass;
    const decision =
      absPass && complete.length === rows.length && paired?.decision === 'PASS'
        ? 'PASS'
        : 'BLOCK';
    const relativeDecision =
      complete.length !== rows.length
        ? 'DIAGNOSTIC ONLY'
        : (paired?.decision ?? 'NOT EVALUATED');
    // Preserve existing comparative headline metrics only when every intended pair is valid.
    // In incomplete reviews, the diagnostic retains them behind an explicit scope label.
    const comparative =
      complete.length === rows.length && paired
        ? {
            pairs: paired.overall.n,
            baselineAccuracy: paired.overall.baselineAccuracy,
            candidateAccuracy: paired.overall.candidateAccuracy,
            pairedDelta: paired.overall.pairedDelta,
            baselineLoss: paired.overall.baselineLoss,
            candidateLoss: paired.overall.candidateLoss,
            mcnemarExactP: paired.overall.mcnemarExactP,
            lossUpperBound: paired.overall.lossInterval.upper,
            recallDelta: paired.overall.recallScore?.estimate ?? null,
            worstSlice: paired.worstSlice,
          }
        : {};
    const baseDisposition = basePass ? 'ABSOLUTE GATE PASSED' : 'REJECT COMPARATOR';
    const candidateDisposition = candidatePass ? 'ABSOLUTE GATE PASSED' : 'WITHHOLD';
    return {
      decision,
      summary:
        decision === 'PASS'
          ? 'Both models and paired comparison pass this offline policy only.'
          : !basePass
            ? 'Comparator rejected. Candidate deployment must not be inferred from relative improvement.'
            : !candidatePass
              ? 'Candidate fails an absolute quality threshold. Release withheld.'
              : 'Relative evidence or intended coverage is inadequate. Release withheld.',
      metrics: {
        ...comparative,
        intendedPairs: rows.length,
        completePairs: complete.length,
        absoluteDecision: absPass ? 'PASS' : 'BLOCK',
        relativeDecision,
        baselineDisposition: baseDisposition,
        candidateDisposition,
      },
      details: {
        provenance,
        coverage,
        absoluteBySlice,
        absolutePolicy: { thresholds, oneSidedExactAlpha: alpha },
        relativeDecision,
        baseDisposition,
        candidateDisposition,
        pairedDiagnostic: paired,
        evidenceScope: 'Offline data; not production model validation or approval.',
      },
      limitations: [
        'Absolute floors are fixed research defaults; not universally safe thresholds.',
        'Confidence bounds are conditional on independent sampling. Case selection and labels are caller claims.',
        'Invalid predictions stay in intended denominators, and complete-pair statistics are diagnostic only.',
        'No model inference or production release action is performed.',
      ],
    };
  } catch (error) {
    return blocked('Invalid review setup. Release withheld.', {
      reason: error.message,
      absoluteDecision: 'NOT EVALUATED',
      relativeDecision: 'NOT EVALUATED',
    });
  }
}
