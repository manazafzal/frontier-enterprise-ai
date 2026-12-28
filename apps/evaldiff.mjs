const FAIL = 'BLOCK';
const Z95 = 1.959963984540054;
export function wilson(k, n, z = Z95) {
  if (
    !Number.isSafeInteger(k) ||
    !Number.isSafeInteger(n) ||
    k < 0 ||
    n <= 0 ||
    k > n ||
    !Number.isFinite(z) ||
    z <= 0
  )
    throw new Error('invalid proportion');
  const p = k / n,
    z2 = z * z,
    den = 1 + z2 / n,
    mid = (p + z2 / (2 * n)) / den,
    half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
// Two-sided exact binomial test under H0. Log-sum-exp avoids underflow during summation.
export function mcnemar(wins, losses) {
  if (
    !Number.isSafeInteger(wins) ||
    !Number.isSafeInteger(losses) ||
    wins < 0 ||
    losses < 0 ||
    wins + losses > 100000
  )
    throw new Error('invalid discordance counts');
  const n = wins + losses,
    k = Math.min(wins, losses);
  if (n === 0) return 1;
  let lp = -n * Math.log(2),
    sum = lp;
  for (let i = 1; i <= k; i++) {
    lp += Math.log(n - i + 1) - Math.log(i);
    const max = Math.max(lp, sum);
    sum = max + Math.log(Math.exp(lp - max) + Math.exp(sum - max));
  }
  return Math.min(1, 2 * Math.exp(sum));
}
const DEFAULT = {
  minSliceN: 100,
  margin: 0.1,
  alpha: 0.05,
  maxCostIncrease: 0,
  falseNegativeCost: 10,
  falsePositiveCost: 1,
  requiredSlices: ['standard', 'priority'],
};
export function fixture() {
  const rows = [];
  for (const slice of DEFAULT.requiredSlices) {
    for (let i = 0; i < 800; i++) {
      const truth = i % 2,
        baseCorrect = i % 10 !== 0,
        candidateCorrect = slice === 'standard' ? i % 50 !== 0 : i % 20 !== 0 && i % 10 !== 5;
      rows.push({
        id: slice + '-' + i,
        slice,
        truth,
        baseline: baseCorrect ? truth : 1 - truth,
        candidate: candidateCorrect ? truth : 1 - truth,
      });
    }
  }
  return rows;
}
function validate(rows, policy) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100000)
    throw new Error('provide 1–100000 paired rows');
  if (
    !Array.isArray(policy.requiredSlices) ||
    !policy.requiredSlices.length ||
    policy.requiredSlices.length > 100 ||
    new Set(policy.requiredSlices).size !== policy.requiredSlices.length ||
    policy.requiredSlices.some((s) => typeof s !== 'string' || !s || s.length > 80)
  )
    throw new Error('invalid predeclared slices');
  if (
    !Number.isSafeInteger(policy.minSliceN) ||
    policy.minSliceN < 20 ||
    policy.minSliceN > 100000 ||
    !Number.isFinite(policy.margin) ||
    policy.margin < 0 ||
    policy.margin > 0.25 ||
    !Number.isFinite(policy.alpha) ||
    policy.alpha <= 0 ||
    policy.alpha > 0.1
  )
    throw new Error('invalid gate policy');
  for (const k of ['maxCostIncrease', 'falseNegativeCost', 'falsePositiveCost'])
    if (!Number.isFinite(policy[k]) || policy[k] < 0 || policy[k] > 1e6)
      throw new Error('invalid loss matrix');
  if (policy.falseNegativeCost + policy.falsePositiveCost === 0)
    throw new Error('loss matrix cannot be all zero');
  const ids = new Set();
  for (const row of rows) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !row.id ||
      row.id.length > 120 ||
      ids.has(row.id) ||
      !policy.requiredSlices.includes(row.slice) ||
      ![row.truth, row.baseline, row.candidate].every((x) => x === 0 || x === 1)
    )
      throw new Error('invalid/duplicate pair or undeclared slice');
    ids.add(row.id);
  }
}
function stats(rows, p, sliceCount) {
  const n = rows.length;
  let b = 0,
    c = 0,
    wins = 0,
    losses = 0,
    bfn = 0,
    bfp = 0,
    cfn = 0,
    cfp = 0,
    positives = 0;
  for (const r of rows) {
    const bc = r.baseline === r.truth,
      cc = r.candidate === r.truth;
    b += +bc;
    c += +cc;
    wins += +(!bc && cc);
    losses += +(bc && !cc);
    positives += r.truth;
    if (!bc) {
      if (r.truth === 1) bfn++;
      else bfp++;
    }
    if (!cc) {
      if (r.truth === 1) cfn++;
      else cfp++;
    }
  }
  if (!n) return { n, decision: FAIL, reason: 'missing required slice' };
  const baselineLoss = (bfn * p.falseNegativeCost + bfp * p.falsePositiveCost) / n,
    candidateLoss = (cfn * p.falseNegativeCost + cfp * p.falsePositiveCost) / n,
    delta = (wins - losses) / n;
  // X_i in [-1,1], distribution-free bound on paired mean: exp(-n t²/2).
  // Union bound across all predeclared slices (and overall).
  const lower = Math.max(-1, delta - Math.sqrt((2 * Math.log(sliceCount / p.alpha)) / n));
  const reasons = [];
  if (n < p.minSliceN) reasons.push('insufficient pairs');
  if (positives === 0 || positives === n) reasons.push('single-class slice');
  if (lower < -p.margin) reasons.push('non-inferiority not demonstrated');
  if (candidateLoss - baselineLoss > p.maxCostIncrease + 1e-12)
    reasons.push('cost-weighted loss exceeds tolerance');
  return {
    n,
    baselineAccuracy: b / n,
    candidateAccuracy: c / n,
    baselineWilson95: wilson(b, n),
    candidateWilson95: wilson(c, n),
    wins,
    losses,
    mcnemarExactP: mcnemar(wins, losses),
    pairedDelta: delta,
    simultaneousLowerBound: lower,
    baselineLoss,
    candidateLoss,
    deltaLoss: candidateLoss - baselineLoss,
    baselineErrors: { falseNegatives: bfn, falsePositives: bfp },
    candidateErrors: { falseNegatives: cfn, falsePositives: cfp },
    decision: reasons.length ? FAIL : 'PASS',
    reasons,
  };
}
export function evaluate(rows, policy = {}) {
  const p = { ...DEFAULT, ...policy };
  validate(rows, p);
  const multiplicity = p.requiredSlices.length + 1;
  const slices = p.requiredSlices.map((slice) => ({
    slice,
    ...stats(
      rows.filter((r) => r.slice === slice),
      p,
      multiplicity,
    ),
  }));
  const overall = stats(rows, p, multiplicity);
  const worst = slices.reduce((a, b) =>
    (a.simultaneousLowerBound ?? -Infinity) <= (b.simultaneousLowerBound ?? -Infinity) ? a : b,
  );
  const blocked = overall.decision === FAIL || slices.some((s) => s.decision === FAIL);
  return {
    decision: blocked ? FAIL : 'PASS',
    overall,
    slices,
    worstSlice: worst.slice,
    policy: p,
  };
}
export async function run(input = {}, ctx = {}) {
  try {
    const bundled = input.rows === undefined;
    // Policy settings here are research controls, not authenticated release policy.
    const result = evaluate(bundled ? fixture() : input.rows, input.policy);
    const { overall, slices, worstSlice, policy, decision } = result;
    return {
      decision,
      summary:
        decision === 'BLOCK'
          ? 'Candidate withheld: at least one predeclared release control failed.'
          : 'Candidate passes this configured offline gate only.',
      metrics: {
        pairs: overall.n,
        baselineAccuracy: overall.baselineAccuracy,
        candidateAccuracy: overall.candidateAccuracy,
        pairedDelta: overall.pairedDelta,
        mcnemarExactP: overall.mcnemarExactP,
        baselineLoss: overall.baselineLoss,
        candidateLoss: overall.candidateLoss,
        worstSlice,
      },
      details: {
        overall,
        slices,
        policy,
        provenance: bundled ? 'BUNDLED FIXTURE' : 'CALLER SUPPLIED',
        method:
          'Wilson 95% marginal intervals; exact paired McNemar; simultaneous ' +
          'one-sided Bonferroni-Hoeffding non-inferiority bounds',
      },
      limitations: [
        'Offline synthetic or caller-provided data. No claim of actual production release readiness.',
        'Requires independently sampled paired cases and predeclared ' +
          'thresholds/slices; repeated, clustered or adaptive sampling invalidates ' +
          'coverage.',
        'Wilson intervals are marginal; McNemar significance is not proof of ' +
          'non-inferiority. Cost-loss control is deterministic point estimate, not ' +
          'a significance test.',
      ],
    };
  } catch (e) {
    return {
      decision: FAIL,
      summary: 'Invalid or incomplete evaluation; release withheld.',
      metrics: {},
      details: { reason: e.message },
      limitations: ['No release decision may be inferred from malformed evidence.'],
    };
  }
}
