// Reassess the original immutable recorded inference outputs. Do not run new models or invent
// binary predictions from reference labels. This is a deterministic evidence correction.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { evaluate } from '../../apps/evaldiff.mjs';

export const originalResults = new URL(
  '../phase4/model-benchmark/results.json',
  import.meta.url,
);
const historicalGate = new URL('../phase4/model-benchmark/gate-result.json', import.meta.url);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const labels = ['A', 'B'];
const roles = ['baseline', 'candidate'];

function validateCases(cases) {
  if (!Array.isArray(cases) || cases.length !== 120)
    throw new Error('expected 120 recorded cases');
  const ids = new Set();
  for (const r of cases) {
    if (typeof r.id !== 'string' || !r.id || ids.has(r.id) || !labels.includes(r.expected))
      throw new Error('invalid or duplicate source case');
    if (!['standard', 'priority'].includes(r.slice)) throw new Error('unknown slice');
    ids.add(r.id);
    for (const role of roles) {
      const out = r[role];
      if (typeof out?.output !== 'string') throw new Error('missing raw model output');
      const strictLabel = labels.includes(out.output.trim()) ? out.output.trim() : null;
      if (out.label !== strictLabel || out.correct !== (strictLabel === r.expected))
        throw new Error('raw output and stored label or correctness disagree');
    }
  }
}
const ratio = (a, b) => (b === 0 ? null : a / b);
function summarize(cases, role) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0,
    invalidPositive = 0,
    invalidNegative = 0;
  for (const r of cases) {
    if (r.expected === 'A') {
      if (r[role].label === 'A') tp++;
      else if (r[role].label === 'B') fn++;
      else invalidPositive++;
    } else if (r[role].label === 'A') fp++;
    else if (r[role].label === 'B') tn++;
    else invalidNegative++;
  }
  const n = cases.length;
  const positives = tp + fn + invalidPositive;
  const negatives = tn + fp + invalidNegative;
  const predictedA = tp + fp;
  const predictedB = tn + fn;
  const invalid = invalidPositive + invalidNegative;
  const valid = predictedA + predictedB;
  const distinctValidLabels = Number(predictedA > 0) + Number(predictedB > 0);
  const mixedTruth = positives > 0 && negatives > 0;
  const degeneration = mixedTruth && distinctValidLabels === 1;
  return {
    intendedCases: n,
    expected: { A: positives, B: negatives },
    valid,
    invalid,
    invalidPositive,
    invalidNegative,
    predictions: { A: predictedA, B: predictedB },
    distinctValidLabels,
    oneAnswerObserved: distinctValidLabels === 1,
    mixedTruth,
    degeneracyControl: degeneration
      ? 'BLOCK'
      : mixedTruth && valid > 0
        ? 'PASS OBSERVED ONLY'
        : 'NOT ESTABLISHED',
    confusionOnValid: { tp, fp, fn, tn },
    strictAccuracy: ratio(tp + tn, n),
    securityRecallAllIntendedPositives: ratio(tp, positives),
    validEscalationPrecision: ratio(tp, predictedA),
    specificityAllIntendedNegatives: ratio(tn, negatives),
    validPositiveRecall: ratio(tp, tp + fn),
    validNegativeSpecificity: ratio(tn, tn + fp),
    unresolvedOrMissedSecurityAlerts: fn + invalidPositive,
    completenessControl: invalid ? 'BLOCK' : 'PASS',
  };
}

export function reassess(bytes = readFileSync(originalResults)) {
  const data = JSON.parse(bytes);
  validateCases(data.cases);
  if (digest(bytes) !== '2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb')
    throw new Error('not the pinned original recorded-output artifact');
  const byArm = Object.fromEntries(
    roles.map((role) => [
      role,
      {
        ...summarize(data.cases, role),
        slices: Object.fromEntries(
          ['standard', 'priority'].map((slice) => [
            slice,
            summarize(
              data.cases.filter((r) => r.slice === slice),
              role,
            ),
          ]),
        ),
      },
    ]),
  );
  const rows = [];
  const incomplete = [];
  for (const item of data.cases) {
    if (!labels.includes(item.baseline.label) || !labels.includes(item.candidate.label)) {
      incomplete.push(item.id);
      continue;
    }
    rows.push({
      id: item.id,
      slice: item.slice,
      truth: Number(item.expected === 'A'),
      baseline: Number(item.baseline.label === 'A'),
      candidate: Number(item.candidate.label === 'A'),
    });
  }
  const completePairsDiagnostic = rows.length ? evaluate(rows) : null;
  const reasons = [];
  for (const role of roles) {
    const output = byArm[role];
    if (output.completenessControl === 'BLOCK') reasons.push(role + ' invalid outputs');
    if (output.degeneracyControl === 'BLOCK')
      reasons.push(role + ' one-answer outputs over mixed intended truth');
  }
  if (incomplete.length) reasons.push('incomplete binary prediction pairs');
  if (!completePairsDiagnostic || completePairsDiagnostic.decision !== 'PASS')
    reasons.push('configured complete-pair release gate fails');
  return {
    version: 1,
    scope:
      'Recorded-output reassessment only; no new inference and no real banking or production decisions.',
    originalResultsSha256: digest(bytes),
    historicalGateSha256: digest(readFileSync(historicalGate)),
    intendedPairs: data.cases.length,
    completePairs: rows.length,
    incompletePairCount: incomplete.length,
    incompleteIds: incomplete,
    byArm,
    completePairsDiagnostic,
    releaseDecision: reasons.length ? 'BLOCK' : 'REVIEW',
    armDisposition: {
      baseline: {
        decision:
          byArm.baseline.completenessControl === 'BLOCK' ||
          byArm.baseline.degeneracyControl === 'BLOCK'
            ? 'REJECT COMPARATOR'
            : 'NOT VALIDATED',
        reason:
          'Invalid output and constant escalation cannot establish a capable comparison baseline.',
      },
      candidate: {
        decision: reasons.length ? 'WITHHOLD' : 'NOT VALIDATED',
        reason:
          'The paired recall and release controls fail; raw misses remain unacceptable evidence for release.',
        missedSecurityAlerts: byArm.candidate.unresolvedOrMissedSecurityAlerts,
        intendedSecurityAlerts: byArm.candidate.expected.A,
      },
    },
    reasons,
    interpretation: [
      'Baseline is unsuitable as a release comparator: invalid outputs and one-answer escalation collapse.',
      'Candidate remains withheld. Higher strict accuracy is not evidence of a safe security-triage system.',
      'Neither model is established usable under this experiment; a capable comparator, broader test data,',
      'independent adjudication and justified prospective acceptance thresholds are needed.',
      'Alert recall uses all intended positives, including invalid outputs as failures.',
      'Precision uses valid A predictions as the denominator; invalid predictions are not assigned a class.',
      'Mixed-truth one-answer prediction checks apply even when comparative statistics look favourable.',
      'A non-degenerate result only establishes observed label diversity, not generalisation or readiness.',
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(reassess(), null, 2));
