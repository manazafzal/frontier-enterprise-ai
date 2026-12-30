// Development planning only. Independent cases with fixed stratum counts.
// Joint cells: both correct, baseline only, candidate only, neither.
import { tango, klEventInterval, wilson } from '../../apps/evaldiff.mjs';
import { exactLower } from '../../apps/release-gate-review.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const spec = JSON.parse(
  readFileSync(
    new URL('../../evidence/fresh-release-gate-repeat/preregistration.json', import.meta.url),
  ),
);
const abs = spec.absoluteThresholds;
const alpha = 0.05 / 9;
const memo = new Map();
function cache(k, fn) {
  if (!memo.has(k)) memo.set(k, fn());
  return memo.get(k);
}
const bound = (k, n) => cache('e' + [k, n], () => klEventInterval(k, n, alpha / 8));
const lower = (w, l, n) => cache('t' + [w, l, n], () => tango(w, l, n, alpha).lower);
function ok(k, n, limit) {
  return (
    n > 0 &&
    k / n >= limit.point &&
    cache('a' + [k, n], () => exactLower(k, n, 0.05 / 12)) >= limit.lower
  );
}
function check([p, n, l, w, b, x, y, d], absolute = true) {
  if (p + n < 100 || p < 20 || n < 1) return 'supply';
  if (absolute) {
    for (const [role, fn, fp] of [
      ['baseline', w + b, y + d],
      ['candidate', l + b, x + d],
    ]) {
      if (
        !ok(p - fn, p, abs.recall) ||
        !ok(n - fp, n, abs.specificity) ||
        !ok(p - fn, p - fn + fp, abs.precision)
      )
        return role;
    }
  }
  const up = (worse, better) => bound(worse, p + n).upper - bound(better, p + n).lower;
  if (10 * up(l, w) + up(x, y) > 1e-12) return 'cost';
  if (lower(w + y, l + x, n + p) < -0.1 || lower(w, l, p) < -0.1) return 'paired';
  return 'PASS';
}
const seed = 1709;
let state = seed;
function uniform() {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return state / 2 ** 32;
}
function draw(n, [a, b, c]) {
  let l = 0,
    w = 0,
    both = 0;
  for (let i = 0; i < n; i++) {
    const u = uniform();
    if (u < a) continue;
    if (u < a + b) l++;
    else if (u < a + b + c) w++;
    else both++;
  }
  return [l, w, both];
}
const benefit = [0.96, 0.001, 0.029, 0.01],
  harm = [0.96, 0.029, 0.001, 0.01],
  tie = [0.96, 0.01, 0.01, 0.02];
const reps = 10000;
console.log({
  seed,
  reps,
  benefit,
  harm,
  tie,
  criterion: 'benefit Wilson low >= .80, null/harm high <= .05, supply required',
});
for (const size of [800, 4000]) {
  const p = size / 2;
  const best = [p, p, 0, p / 20, 0, 0, p / 20, 0];
  assert.equal(check(best), 'PASS');
  assert.equal(check([p, p, 0, 0, 0, 0, p, 0]), 'baseline');
  assert.equal(check([p, p, p, 0, 0, 0, 0, 0]), 'candidate');
  for (const [name, a, b, rate] of [
    ['benefit', benefit, benefit, 0.5],
    ['null', tie, tie, 0.5],
    ['harm', harm, harm, 0.5],
    ['priorityRegression', benefit, harm, 0.5],
    ['rarePositive', benefit, benefit, 0.1],
  ]) {
    const counts = { PASS: 0 };
    for (let i = 0; i < reps; i++) {
      const m = size * rate;
      const group = (z) => [m, size - m, ...draw(m, z), ...draw(size - m, z)];
      const f = group(a),
        s = group(b);
      let result = check(f);
      if (result === 'PASS') result = check(s);
      if (result === 'PASS')
        result = check(
          f.map((x, j) => x + s[j]),
          false,
        );
      counts[result] = (counts[result] || 0) + 1;
    }
    console.log(
      JSON.stringify({ size, name, rate, firstStop: counts, interval: wilson(counts.PASS, reps) }),
    );
  }
}
