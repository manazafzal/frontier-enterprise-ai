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
const LABELS = ['billing', 'access', 'delivery'];
async function checksum(v) {
  const canonical = JSON.stringify([
    'labelforge-v2',
    v.item,
    v.actor,
    v.label,
    v.revision,
    v.prior,
  ]);
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(raw), (x) => x.toString(16).padStart(2, '0')).join('');
}
/** Replay the exported journal against the expected count and head. No signing or identity proof. */
export async function verifyLabelJournal(journal, count, head) {
  try {
    if (
      !Number.isInteger(count) ||
      count < 30 ||
      count > 500 ||
      !Array.isArray(journal) ||
      journal.length < count * 2 ||
      journal.length > count * 3
    )
      return { ok: false, resolved: [] };
    let cursor = 0,
      prior = 'GENESIS';
    const resolved = [];
    async function next(item, actor) {
      const event = journal[cursor];
      if (
        !event ||
        Object.keys(event).sort().join('|') !== 'actor|checksum|item|label|prior|revision' ||
        event.item !== item ||
        event.actor !== actor ||
        !LABELS.includes(event.label) ||
        event.revision !== cursor ||
        event.prior !== prior ||
        (await checksum(event)) !== event.checksum
      )
        throw Error('Journal replay mismatch');
      cursor++;
      prior = event.checksum;
      return event.label;
    }
    for (let item = 0; item < count; item++) {
      const first = await next(item, 'sim-A'),
        second = await next(item, 'sim-B');
      resolved.push(first === second ? first : await next(item, 'sim-adjudicator'));
    }
    return cursor === journal.length && prior === head
      ? { ok: true, resolved }
      : { ok: false, resolved: [] };
  } catch {
    return { ok: false, resolved: [] };
  }
}
export async function labelforge(inputs = {}) {
  const noise = num(inputs.noise, 0, 0.8, 0.15),
    count = Math.round(num(inputs.count, 30, 500, 160)),
    r = rng(175),
    labels = LABELS,
    a = [],
    b = [],
    truth = [],
    result = [],
    journal = [];
  let disputes = 0;
  async function record(item, actor, label) {
    const v = {
      item,
      actor,
      label,
      revision: journal.length,
      prior: journal.at(-1)?.checksum || 'GENESIS',
    };
    journal.push({ ...v, checksum: await checksum(v) });
  }
  for (let i = 0; i < count; i++) {
    const y = labels[i % 3],
      vote = () => (r() < noise ? labels.filter((x) => x !== y)[Math.floor(r() * 2)] : y),
      v = vote(),
      w = vote();
    truth.push(y);
    a.push(v);
    b.push(w);
    await record(i, 'sim-A', v);
    await record(i, 'sim-B', w);
    if (v !== w) {
      disputes++;
      const z = vote();
      await record(i, 'sim-adjudicator', z);
      result.push(z);
    } else result.push(v);
  }
  const replay = await verifyLabelJournal(journal, count, journal.at(-1).checksum);
  if (!replay.ok || replay.resolved.some((x, i) => x !== result[i]))
    throw Error('Journal replay failed; no label decision issued');
  const agreement = kappa(a, b),
    reviewed = mean(result.map((x, i) => +(x === truth[i]))),
    raw = mean(a.map((x, i) => +(x === truth[i]))),
    quarantine = disputes / count > 0.25;
  const events = [
    test('Dispute rate ≤ 25%', !quarantine, disputes + ' / ' + count + ' items'),
    test(
      'Every item resolved exactly once',
      replay.ok && replay.resolved.length === count,
      result.length + ' items resolved',
    ),
    {
      label: 'Journal continuity',
      detail:
        journal.length +
        ' mock events independently replayed against SHA-256 chain; no signature',
      status: replay.ok ? 'pass' : 'block',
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
      journal,
      journalVerified: replay.ok,
      receiptScope:
        'Unsigned SHA-256 chain; integrity checked against supplied head, not identity or authenticity.',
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
    limits:
      limits +
      'Simulated reviewers; independently replayed unsigned SHA-256 chain, not authenticated audit.',
    controls: [
      number('noise', 'Reviewer error probability', 0, 0.8, 0.01, 0.15),
      number('count', 'Items', 30, 500, 10, 160),
    ],
    run: labelforge,
  },
];
