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
// Acklam inverse-normal approximation evaluated at the lower-tail probability.
// Avoid computing 1-tail, which rounds to one for very small alpha.
function normalUpperCritical(tail) {
  if (!Number.isFinite(tail) || tail <= 0 || tail >= 0.5)
    throw new Error('invalid one-sided tail probability');
  if (tail < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(tail));
    const a = [
      -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
      4.374664141464968, 2.938163982698783,
    ];
    const b = [
      0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416, 1,
    ];
    return -a.reduce((r, v) => r * q + v, 0) / b.reduce((r, v) => r * q + v, 0);
  }
  const q = tail - 0.5,
    r = q * q;
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269,
    -30.66479806614716, 2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572, 1,
  ];
  return (-q * a.reduce((z, v) => z * r + v, 0)) / b.reduce((z, v) => z * r + v, 0);
}
// Tango (1998), Stat Med 17:891-908, DOI:
// 10.1002/(SICI)1097-0258(19980430)17:8<891::AID-SIM780>3.0.CO;2-B.
// For d=p(win)-p(loss), nuisance q=p(win)+p(loss) has restricted
// multinomial MLE maximizing w log((q+d)/2)+l log((q-d)/2)+a log(1-q).
// q in [|d|,1] is the larger feasible quadratic root (or boundary).
function restrictedDiscordance(wins, losses, n, d) {
  const s = (wins + losses) / n,
    t = (wins - losses) / n,
    b = s + t * d,
    c = t * d - (1 - s) * d * d;
  const discriminant = Math.max(0, b * b - 4 * c);
  return Math.max(Math.abs(d), Math.min(1, (b + Math.sqrt(discriminant)) / 2));
}
function scoreAt(wins, losses, n, d) {
  const delta = (wins - losses) / n,
    q = restrictedDiscordance(wins, losses, n, d),
    variance = Math.max(0, q - d * d);
  if (variance === 0) return delta === d ? 0 : Math.sign(delta - d) * Infinity;
  return (delta - d) / Math.sqrt(variance / n);
}
// Invert the score test on both sides. Here tail is each one-sided alpha;
// the lower endpoint alone is the non-inferiority gate. Endpoints handled
// without injecting pseudo-observations, including no discordant pairs.
export function tango(wins, losses, n, tail = 0.025) {
  if (
    ![wins, losses, n].every(Number.isSafeInteger) ||
    wins < 0 ||
    losses < 0 ||
    n < 1 ||
    n > 100000 ||
    wins + losses > n
  )
    throw new Error('invalid paired counts');
  const z = normalUpperCritical(tail),
    delta = (wins - losses) / n;
  let lo = -1,
    hi = delta;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (scoreAt(wins, losses, n, mid) > z) lo = mid;
    else hi = mid;
  }
  const lower = (lo + hi) / 2;
  lo = delta;
  hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (scoreAt(wins, losses, n, mid) < -z) hi = mid;
    else lo = mid;
  }
  return { lower, upper: (lo + hi) / 2, estimate: delta, z, oneSidedAlpha: tail };
}
// For iid Bernoulli event indicators use the finite-sample Chernoff bound
// Pr_p(Xbar <= x) <= exp(-n KL(x||p)) for x < p, and the symmetric upper tail.
// Inverting each direction yields conservative event-probability bounds;
// unlike a percentile bootstrap at zero events, they do not collapse.
function bernoulliKl(x, p) {
  if (x === p) return 0;
  if (p === 0 || p === 1) return Infinity;
  return (
    (x === 0 ? 0 : x * Math.log(x / p)) +
    (x === 1 ? 0 : (1 - x) * (Math.log1p(-x) - Math.log1p(-p)))
  );
}
export function klEventInterval(k, n, tail) {
  if (
    ![k, n].every(Number.isSafeInteger) ||
    n < 1 ||
    k < 0 ||
    k > n ||
    !Number.isFinite(tail) ||
    tail <= 0 ||
    tail >= 0.5
  )
    throw new Error('invalid event interval inputs');
  const x = k / n,
    target = -Math.log(tail) / n;
  let lo = 0,
    hi = x;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (bernoulliKl(x, mid) > target) lo = mid;
    else hi = mid;
  }
  const lower = lo;
  lo = x;
  hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (bernoulliKl(x, mid) > target) hi = mid;
    else lo = mid;
  }
  return { lower, upper: hi };
}
function pairedLossInterval(n, counts, policy, alpha) {
  // Four paired, disjoint error-change events; both tails use alpha/8.
  // Bonferroni does not require independent event counts. Cases themselves
  // must be iid. Transform simultaneous bounds into a bounded-cost CI.
  const tail = alpha / 8,
    event = Object.fromEntries(
      Object.entries(counts).map(([name, k]) => [name, klEventInterval(k, n, tail)]),
    ),
    fn = policy.falseNegativeCost,
    fp = policy.falsePositiveCost,
    max = Math.max(fn, fp);
  const lower = Math.max(
    -max,
    fn * (event.fnWorse.lower - event.fnBetter.upper) +
      fp * (event.fpWorse.lower - event.fpBetter.upper),
  );
  const upper = Math.min(
    max,
    fn * (event.fnWorse.upper - event.fnBetter.lower) +
      fp * (event.fpWorse.upper - event.fpBetter.lower),
  );
  return {
    lower,
    upper,
    confidence: 1 - alpha,
    oneSidedCellAlpha: tail,
    counts,
    event,
    method: 'paired change-event KL-Chernoff inversion with Bonferroni',
  };
}
const DEFAULT = {
  minSliceN: 100,
  margin: 0.1,
  recallMargin: 0.1,
  minPositiveN: 20,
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
    !Number.isSafeInteger(policy.minPositiveN) ||
    policy.minPositiveN < 10 ||
    policy.minPositiveN > 100000 ||
    !Number.isFinite(policy.recallMargin) ||
    policy.recallMargin < 0 ||
    policy.recallMargin > 0.25 ||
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
function stats(rows, p, endpointAlpha) {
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
  const counts = { fnWorse: 0, fnBetter: 0, fpWorse: 0, fpBetter: 0 };
  for (const r of rows) {
    const bc = r.baseline === r.truth,
      cc = r.candidate === r.truth;
    b += +bc;
    c += +cc;
    wins += +(!bc && cc);
    losses += +(bc && !cc);
    positives += r.truth;
    if (bc && !cc) counts[r.truth === 1 ? 'fnWorse' : 'fpWorse']++;
    if (!bc && cc) counts[r.truth === 1 ? 'fnBetter' : 'fpBetter']++;
    if (!bc) {
      if (r.truth === 1) bfn++;
      else bfp++;
    }
    if (!cc) {
      if (r.truth === 1) cfn++;
      else cfp++;
    }
  }
  if (!n)
    return {
      n,
      decision: FAIL,
      reason: 'missing required slice',
      reasons: ['missing required slice'],
    };
  const baselineLoss = (bfn * p.falseNegativeCost + bfp * p.falsePositiveCost) / n,
    candidateLoss = (cfn * p.falseNegativeCost + cfp * p.falsePositiveCost) / n,
    delta = (wins - losses) / n;
  // Each endpoint receives the same predeclared Bonferroni allocation:
  // accuracy lower, positive-case recall lower and cost interval, for every
  // required slice and overall. Upper score endpoints are descriptive.
  const accuracyScore = tango(wins, losses, n, endpointAlpha),
    lower = accuracyScore.lower,
    recallScore = positives
      ? tango(counts.fnBetter, counts.fnWorse, positives, endpointAlpha)
      : null,
    lossInterval = pairedLossInterval(n, counts, p, endpointAlpha);
  // A mathematically correct paired comparison is not proof that either arm
  // discriminates between classes. A constant positive classifier can achieve
  // 100% recall on valid positives while falsely alarming every negative.
  // This non-statistical, non-configurable veto applies overall and to mixed-
  // truth slices. Single-class truth is separately blocked as insufficient
  // evidence; constant predictions matching that class are not mislabelled
  // as demonstrated model collapse.
  const negatives = n - positives;
  const mixedTruth = positives > 0 && negatives > 0;
  const coverage = (fn, fp) => {
    const tp = positives - fn;
    const tn = negatives - fp;
    const predictedPositive = tp + fp;
    const predictedNegative = tn + fn;
    return {
      predictedNegative,
      predictedPositive,
      distinctLabels: Number(predictedNegative > 0) + Number(predictedPositive > 0),
      oneAnswerObserved: predictedNegative === 0 || predictedPositive === 0,
      degenerateOnMixedTruth:
        mixedTruth && (predictedNegative === 0 || predictedPositive === 0),
      precision: predictedPositive ? tp / predictedPositive : null,
      specificity: negatives ? tn / negatives : null,
      truePositives: tp,
      trueNegatives: tn,
    };
  };
  const predictionCoverage = {
    mixedTruth,
    baseline: coverage(bfn, bfp),
    candidate: coverage(cfn, cfp),
  };
  const reasons = [];
  if (predictionCoverage.baseline.degenerateOnMixedTruth)
    reasons.push('one-answer baseline on mixed truth; comparison withheld');
  if (predictionCoverage.candidate.degenerateOnMixedTruth)
    reasons.push('one-answer candidate on mixed truth; release withheld');
  if (n < p.minSliceN) reasons.push('insufficient pairs');
  if (positives === 0 || positives === n) reasons.push('single-class slice');
  if (positives < p.minPositiveN) reasons.push('insufficient positive cases for recall');
  if (lower < -p.margin) reasons.push('non-inferiority not demonstrated');
  if (recallScore && recallScore.lower < -p.recallMargin)
    reasons.push('recall non-inferiority not demonstrated');
  if (lossInterval.upper > p.maxCostIncrease + 1e-12)
    reasons.push('cost-weighted loss upper confidence bound exceeds tolerance');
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
    accuracyScore,
    positives,
    predictionCoverage,
    baselineRecall: positives ? (positives - bfn) / positives : null,
    candidateRecall: positives ? (positives - cfn) / positives : null,
    recallScore,
    lossInterval,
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
  const sliceCount = p.requiredSlices.length + 1;
  const endpointCount = 3 * sliceCount;
  const endpointAlpha = p.alpha / endpointCount;
  if (!(endpointAlpha / 8 > 0)) throw new Error('alpha too small for multiplicity adjustment');
  const slices = p.requiredSlices.map((slice) => ({
    slice,
    ...stats(
      rows.filter((r) => r.slice === slice),
      p,
      endpointAlpha,
    ),
  }));
  const overall = stats(rows, p, endpointAlpha);
  const worst = slices.reduce((a, b) =>
    (a.simultaneousLowerBound ?? -Infinity) <= (b.simultaneousLowerBound ?? -Infinity) ? a : b,
  );
  const blocked = overall.decision === FAIL || slices.some((s) => s.decision === FAIL);
  return {
    decision: blocked ? FAIL : 'PASS',
    overall,
    slices,
    worstSlice: worst.slice,
    blockingSlices: slices.filter((s) => s.decision === FAIL).map((s) => s.slice),
    multiplicity: {
      families: sliceCount,
      endpointsPerFamily: 3,
      endpointCount,
      endpointAlpha,
      nominalFamilyAlpha: p.alpha,
    },
    policy: p,
  };
}
export async function run(input = {}, ctx = {}) {
  try {
    const bundled = input.rows === undefined;
    // Policy settings here are research controls, not authenticated release policy.
    const result = evaluate(bundled ? fixture() : input.rows, input.policy);
    const { overall, slices, worstSlice, policy, decision, blockingSlices, multiplicity } =
      result;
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
        lossUpperBound: overall.lossInterval.upper,
        recallDelta: overall.recallScore?.estimate ?? null,
        worstSlice,
      },
      details: {
        overall,
        slices,
        policy,
        blockingSlices,
        multiplicity,
        provenance: bundled ? 'BUNDLED FIXTURE' : 'CALLER SUPPLIED',
        method:
          'Wilson 95% marginal intervals; exact paired McNemar; simultaneous ' +
          'Bonferroni-adjusted Tango asymptotic score lower bounds for accuracy and recall; ' +
          'paired loss KL-Chernoff interval with Bonferroni event bounds; ' +
          'fail-closed one-answer prediction veto on mixed truth',
      },
      limitations: [
        'Offline synthetic or caller-provided data. No claim of actual production release readiness.',
        'Prediction collapse is a hard observed-data veto, not statistical evidence ' +
          'that both-label predictions generalize or are safe.',
        'Requires independently sampled paired cases and predeclared ' +
          'thresholds/slices; repeated, clustered or adaptive sampling invalidates ' +
          'coverage.',
        'Wilson intervals are marginal; McNemar significance is not proof of ' +
          'non-inferiority. Tango score limits are asymptotic, with nominal coverage; ' +
          'loss confidence is conservative for iid paired cases. Zero observed change is not ' +
          'proof of zero population cost increase; strict zero loss tolerance may block identical predictions.',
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
