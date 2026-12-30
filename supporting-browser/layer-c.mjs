/* Browser-adapted executable slices of Layer C; synthetic data, no external calls. */
const num = (v, lo, hi, def) =>
  Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) && v !== '' ? Number(v) : def));
const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const pct = (x) => (x === null ? 'N/A' : (100 * x).toFixed(1) + '%');
const fixed = (x) => (x === null ? 'N/A' : x.toFixed(3));
const metric = (label, value) => ({ label, value: String(value) });
const test = (label, ok, detail) => ({ label, detail, status: ok ? 'pass' : 'block' });
const limits =
  'Browser-adapted executable slice using independent deterministic ' +
  'JavaScript fixtures. Not a production system or the full Python engine. ';
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(1664525, a) + 1013904223) >>> 0;
    return (a + 0.5) / 4294967296;
  };
}
function kappa(a, b) {
  const labels = [...new Set([...a, ...b])],
    po = mean(a.map((x, i) => +(x === b[i]))),
    pe =
      sum(
        labels.map((l) => a.filter((x) => x === l).length * b.filter((x) => x === l).length),
      ) /
      a.length ** 2;
  return pe < 1 ? (po - pe) / (1 - pe) : null;
}
function checksum(v) {
  let h = 2166136261;
  for (const c of JSON.stringify(v)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}
export async function labelforge(inputs = {}) {
  const noise = num(inputs.noise, 0, 0.8, 0.15),
    count = Math.round(num(inputs.count, 30, 500, 160)),
    r = rng(175),
    labels = ['billing', 'access', 'delivery'],
    a = [],
    b = [],
    truth = [],
    result = [],
    journal = [];
  let disputes = 0;
  function record(item, actor, label) {
    const v = {
      item,
      actor,
      label,
      revision: journal.length,
      prior: journal.at(-1)?.checksum || 'GENESIS',
    };
    journal.push({ ...v, checksum: checksum(v) });
  }
  for (let i = 0; i < count; i++) {
    const y = labels[i % 3],
      vote = () => (r() < noise ? labels.filter((x) => x !== y)[Math.floor(r() * 2)] : y),
      v = vote(),
      w = vote();
    truth.push(y);
    a.push(v);
    b.push(w);
    record(i, 'sim-A', v);
    record(i, 'sim-B', w);
    if (v !== w) {
      disputes++;
      const z = vote();
      record(i, 'sim-adjudicator', z);
      result.push(z);
    } else result.push(v);
  }
  const agreement = kappa(a, b),
    reviewed = mean(result.map((x, i) => +(x === truth[i]))),
    raw = mean(a.map((x, i) => +(x === truth[i]))),
    quarantine = disputes / count > 0.25;
  const events = [
    test('Dispute rate ≤ 25%', !quarantine, disputes + ' / ' + count + ' items'),
    test(
      'Every item resolved exactly once',
      result.length === count,
      result.length + ' items resolved',
    ),
    {
      label: 'Journal continuity',
      detail: journal.length + ' versioned mock events; FNV checksum (not cryptographic)',
      status: 'info',
    },
  ];
  return {
    summary:
      (quarantine ? 'QUARANTINE' : 'REVIEW') +
      ' · Simulated annotators, no human labor or real label-quality claim.',
    metrics: [
      metric('Disputes', disputes),
      metric('Inter-rater kappa', fixed(agreement)),
      metric('Raw reviewer accuracy', pct(raw)),
      metric('Reviewed accuracy', pct(reviewed)),
      metric('Journal events', journal.length),
      metric('Journal head', journal.at(-1).checksum),
    ],
    events,
    details: {
      noise,
      count,
      disputes,
      agreement,
      reviewed,
      raw,
      quarantine,
      head: journal.at(-1).checksum,
      sampleEvents: journal.slice(0, 15),
    },
  };
}
const number = (name, label, min, max, step, def) => ({
  name,
  label,
  type: 'number',
  min,
  max,
  step,
  default: def,
});
export const apps = [
  {
    id: 'labelforge',
    title: 'LabelForge · Reviewer agreement',
    description: 'Measure synthetic reviewer disputes, adjudication, and journal continuity.',
    limits: limits + 'Simulated reviewers; lightweight checksum, not tamper-proof audit.',
    controls: [
      number('noise', 'Reviewer error probability', 0, 0.8, 0.01, 0.15),
      number('count', 'Items', 30, 500, 10, 160),
    ],
    run: labelforge,
  },
];
