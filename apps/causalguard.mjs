/* Deterministic observational causal diagnostics. No causal identification from association alone. */
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const variance = (a) =>
  a.length < 2 ? 0 : a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1);
const smd = (a, b) => {
  const denom = Math.sqrt((variance(a) + variance(b)) / 2),
    delta = mean(a) - mean(b);
  return denom ? delta / denom : delta === 0 ? 0 : null;
};
const finite = (x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e9;
const diff = (a, b) => mean(a) - mean(b);
const baseLimits = [
  'Observational estimates rely on conditional exchangeability, ' +
    'consistency, no interference and correctly measured covariates; these ' +
    'assumptions cannot be demonstrated by these diagnostics.',
  'No extrapolation into missing treatment strata. Statistical uncertainty ' +
    'does not capture confounding or model misspecification.',
  'Synthetic bundled data only; no genuine policy or production decision should be made from this example.',
];
const refuse = (summary, metrics = {}, details = {}) => ({
  decision: 'REFUSE',
  summary,
  metrics,
  details,
  limitations: baseLimits,
});
export function fixture() {
  const out = [];
  // Simpson reversal: treatment overrepresented in low-baseline group.
  for (const [stratum, t, n, base] of [
    ['L', 1, 80, 20],
    ['L', 0, 20, 10],
    ['H', 1, 20, 80],
    ['H', 0, 80, 70],
  ]) {
    for (let i = 0; i < n; i++)
      out.push({
        id: stratum + '-' + t + '-' + i,
        treatment: t,
        stratum,
        x: stratum === 'L' ? 0 : 1,
        outcome: base + (i % 5) - 2,
      });
  }
  return out;
}
export function estimateATE(
  rows,
  { minCell = 5, minPropensity = 0.05, maxBalance = 0.1 } = {},
) {
  if (
    !Number.isInteger(minCell) ||
    minCell < 2 ||
    minCell > 5000 ||
    !finite(minPropensity) ||
    minPropensity <= 0 ||
    minPropensity > 0.5 ||
    !finite(maxBalance) ||
    maxBalance < 0 ||
    maxBalance > 1
  )
    return refuse('Invalid support or balance thresholds');
  if (!Array.isArray(rows) || rows.length < 10 || rows.length > 10000)
    return refuse('Invalid or insufficient rows');
  if (
    rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r)) ||
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    rows.some(
      (r) =>
        typeof r.id !== 'string' ||
        !r.id ||
        ![0, 1].includes(r.treatment) ||
        typeof r.stratum !== 'string' ||
        !r.stratum ||
        !finite(r.x) ||
        !finite(r.outcome),
    )
  )
    return refuse('Invalid fields or duplicate unit IDs');
  const t = rows.filter((r) => r.treatment === 1),
    c = rows.filter((r) => r.treatment === 0);
  if (!t.length || !c.length) return refuse('No observed treatment overlap');
  const strata = [...new Set(rows.map((r) => r.stratum))].sort();
  const unadjusted = diff(
    t.map((r) => r.outcome),
    c.map((r) => r.outcome),
  );
  const before = smd(
    t.map((r) => r.x),
    c.map((r) => r.x),
  );
  let est = 0,
    varEst = 0;
  const slices = [],
    weightedT = [],
    weightedC = [];
  for (const key of strata) {
    const a = t.filter((r) => r.stratum === key),
      b = c.filter((r) => r.stratum === key),
      n = a.length + b.length,
      p = a.length / n,
      w = n / rows.length;
    if (a.length < minCell || b.length < minCell || p < minPropensity || p > 1 - minPropensity)
      return refuse(
        'Positivity or minimum cell support violated',
        { units: rows.length, unadjusted, smdBefore: before },
        { stratum: key, treated: a.length, control: b.length, propensity: p },
      );
    const xT = a.map((r) => r.x),
      xC = b.map((r) => r.x),
      yT = a.map((r) => r.outcome),
      yC = b.map((r) => r.outcome);
    const balance = smd(xT, xC),
      effect = diff(yT, yC);
    if (balance === null || Math.abs(balance) > maxBalance)
      return refuse(
        'Residual covariate imbalance within stratum',
        { units: rows.length, smdBefore: before },
        { stratum: key, smd: balance },
      );
    est += w * effect;
    varEst += w * w * (variance(yT) / a.length + variance(yC) / b.length);
    weightedT.push(w * mean(xT));
    weightedC.push(w * mean(xC));
    slices.push({
      stratum: key,
      treated: a.length,
      control: b.length,
      propensity: p,
      weight: w,
      effect,
      smd: balance,
    });
  }
  const se = Math.sqrt(varEst),
    simpson =
      unadjusted * est < 0 && slices.every((s) => Math.sign(s.effect) === Math.sign(est));
  // Standardize adjusted means by the pooled observed covariate SD.
  const sd = Math.sqrt((variance(t.map((r) => r.x)) + variance(c.map((r) => r.x))) / 2),
    gap = weightedT.reduce((a, b) => a + b, 0) - weightedC.reduce((a, b) => a + b, 0);
  const after = sd ? gap / sd : gap === 0 ? 0 : null;
  if (after === null || Math.abs(after) > maxBalance)
    return refuse('Adjusted covariate imbalance', { smdBefore: before, smdAfter: after });
  return {
    decision: 'ESTIMATE',
    summary: simpson
      ? 'Simpson reversal detected: crude association disagrees with stratum-adjusted estimate.'
      : 'Stratified ATE estimated under explicit assumptions.',
    metrics: {
      units: rows.length,
      unadjusted,
      ate: est,
      se,
      ci95: [est - 1.95996398454 * se, est + 1.95996398454 * se],
      smdBefore: before,
      smdAfter: after,
      simpson,
    },
    details: {
      strata: slices,
      estimand: 'ATE over empirical stratum mix',
      method: 'Exact stratification + conditional independent-unit normal approximation',
    },
    limitations: baseLimits,
  };
}
export function estimateDiD(rows, { preTrendTolerance = 1 } = {}) {
  // One row per unit, three matched measurements; no attrition or staggered treatment.
  if (
    !Array.isArray(rows) ||
    rows.length < 10 ||
    rows.length > 10000 ||
    !finite(preTrendTolerance) ||
    preTrendTolerance < 0 ||
    rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r)) ||
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    rows.some(
      (r) =>
        typeof r.id !== 'string' ||
        !r.id ||
        ![0, 1].includes(r.treatment) ||
        ![r.pre2, r.pre1, r.post].every(finite),
    )
  )
    return refuse('Invalid paired panel');
  const a = rows.filter((r) => r.treatment),
    b = rows.filter((r) => !r.treatment);
  if (a.length < 5 || b.length < 5) return refuse('Insufficient treated or control units');
  const preA = a.map((r) => r.pre1 - r.pre2),
    preB = b.map((r) => r.pre1 - r.pre2);
  const preGap = diff(preA, preB),
    preSE = Math.sqrt(variance(preA) / a.length + variance(preB) / b.length),
    preCI = [preGap - 1.95996398454 * preSE, preGap + 1.95996398454 * preSE];
  // Entire pretrend interval must lie inside predeclared practical margin, not just zero p-value.
  if (preCI[0] < -preTrendTolerance || preCI[1] > preTrendTolerance)
    return refuse('Pre-trend equivalence not demonstrated', {
      preGap,
      preCI,
      preTrendTolerance,
    });
  const da = a.map((r) => r.post - r.pre1),
    db = b.map((r) => r.post - r.pre1),
    att = diff(da, db),
    se = Math.sqrt(variance(da) / a.length + variance(db) / b.length);
  return {
    decision: 'ESTIMATE',
    summary:
      'Matched-panel difference-in-differences estimate; pre-trend gate passed, not proof of parallel trends.',
    metrics: {
      units: rows.length,
      att,
      se,
      ci95: [att - 1.95996398454 * se, att + 1.95996398454 * se],
      preGap,
      preCI,
      preTrendTolerance,
    },
    details: {
      method: 'Two-group common treatment time, paired changes, independent units',
      estimand: 'ATT under parallel trends and no anticipation',
    },
    limitations: [
      ...baseLimits,
      'Only one pre-period change is observed; no clustered errors or staggered treatment support.',
    ],
  };
}
export async function run(input = {}, ctx = {}) {
  if (
    input === null ||
    typeof input !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
    (input.method !== undefined && !['ate', 'did'].includes(input.method)) ||
    (Object.hasOwn(input, 'rows') && !Array.isArray(input.rows))
  )
    return refuse('Invalid input, method or observations.');
  const did = input.method === 'did';
  const options = did
    ? ['preTrendTolerance']
    : ['minCell', 'minPropensity', 'maxBalance'];
  const allowed = new Set(['method', 'rows', 'mode', ...options]);
  if (Object.keys(input).some((key) => !allowed.has(key)))
    return refuse('Unknown or incompatible option.');
  const settings = Object.fromEntries(
    options.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]),
  );
  const r =
    did
      ? estimateDiD(
          input.rows ??
            Array.from({ length: 40 }, (_, i) => ({
              id: String(i),
              treatment: i < 20 ? 1 : 0,
              pre2: 20 + (i % 5),
              pre1: 21 + (i % 5),
              post: 23 + (i % 5) + (i < 20 ? 4 : 0),
            })),
          settings,
        )
      : estimateATE(input.rows ?? fixture(), settings);
  return {
    ...r,
    details: {
      ...r.details,
      provenance: input.rows ? 'USER-SUPPLIED OBSERVATIONS' : 'BUNDLED FIXTURE',
    },
  };
}
