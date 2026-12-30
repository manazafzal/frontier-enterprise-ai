// Pure pre-inference check for the historical policy. No model imports.
import { exactLower } from './release-gate-review.mjs';
import { evaluate } from './evaldiff.mjs';

export function preflight(groups, spec) {
  const { pairedPolicy: policy, absoluteThresholds: floors } = spec;
  const keys = policy.requiredSlices;
  if (
    Object.keys(groups).length !== keys.length ||
    keys.some(
      (k) =>
        !Array.isArray(groups[k]) ||
        groups[k].length !== 2 ||
        groups[k].some((x) => !Number.isSafeInteger(x) || x < 0),
    )
  )
    return { status: 'DESIGN_ERROR' };
  const alpha = floors.familyAlpha / floors.endpoints;
  for (const slice of keys) {
    const [p, n] = groups[slice];
    if (!p || !n) return { status: 'INSUFFICIENT_DATA', slice };
    const bestRecall = exactLower(p, p, alpha);
    if (p + n < policy.minSliceN || p < policy.minPositiveN || bestRecall < floors.recall.lower)
      return {
        status: 'DESIGN_INFEASIBLE',
        slice,
        n: p + n,
        minimum: policy.minSliceN,
        bestRecall,
        required: floors.recall.lower,
      };
  }
  if (keys.length !== 2 || keys.some((k) => groups[k].join() !== '60,60'))
    return { status: 'UNKNOWN' };
  const ok = (k, n, t) => n > 0 && k / n >= t.point && exactLower(k, n, alpha) >= t.lower;
  const valid = [];
  for (let fn = 0; fn <= 60; fn++)
    for (let fp = 0; fp <= 60; fp++) {
      if (
        ok(60 - fn, 60, floors.recall) &&
        ok(60 - fp, 60, floors.specificity) &&
        ok(60 - fn, 60 - fn + fp, floors.precision)
      )
        valid.push([fn, fp]);
    }
  let tables = 0,
    best = null;
  for (const b of valid)
    for (const c of valid) {
      for (let x = Math.max(0, b[0] + c[0] - 60); x <= Math.min(b[0], c[0]); x++)
        for (let y = Math.max(0, b[1] + c[1] - 60); y <= Math.min(b[1], c[1]); y++) {
          const rows = keys.flatMap((slice) =>
            Array.from({ length: 120 }, (_, i) => {
              const k = Number(i >= 60),
                j = i % 60,
                truth = 1 - k;
              const wrong = j < (k ? y : x) || (j >= b[k] && j < b[k] + c[k] - (k ? y : x));
              return {
                id: slice + i,
                slice,
                truth,
                baseline: j < b[k] ? k : truth,
                candidate: wrong ? k : truth,
              };
            }),
          );
          const upper = evaluate(rows, policy).slices[0].lossInterval.upper;
          tables++;
          if (!Number.isFinite(upper)) throw Error('nonfinite bound');
          if (!best || upper < best.upper) best = { b, c, x, y, upper };
        }
    }
  const tolerance = policy.maxCostIncrease;
  return {
    status: !best || best.upper > tolerance + 1e-12 ? 'DESIGN_INFEASIBLE' : 'UNKNOWN',
    qualified: valid.length,
    tables,
    best,
    tolerance,
  };
}

export function bind(intended, predictions) {
  const map = new Map(intended.map((r) => [r.id, r]));
  if (!map.size || map.size !== intended.length || predictions.length !== map.size)
    throw Error('denominator');
  return predictions.map((row) => {
    const ref = map.get(row.id);
    if (
      !ref ||
      !map.delete(row.id) ||
      ref.slice !== row.slice ||
      ref.truth !== row.truth ||
      ![0, 1].includes(ref.truth) ||
      ![0, 1, null].includes(row.baseline) ||
      ![0, 1, null].includes(row.candidate)
    )
      throw Error('invalid pair');
    return row;
  });
}
