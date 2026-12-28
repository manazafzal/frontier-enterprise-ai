const API = 'https://api.fda.gov/drug/event.json';
const LIMITATIONS = [
  'Exploratory pharmacovigilance report screening only. Not clinical ' +
    'advice, incidence, prevalence, causality, or a determination that a ' +
    'medicine is safe.',
  'FAERS is a spontaneous reporting system: incomplete, duplicate and ' +
    'follow-up reports, reporting bias, confounding and publicity can distort ' +
    'estimates. The unit is a matching report, not a person.',
  'Drug and reaction co-mention does not establish that this drug caused ' +
    'this reaction; different drugs and reactions can coexist in the same ' +
    'report.',
  'Comparator is reports without the chosen exact harmonized generic-name ' +
    'match, including other products and unmatched names. Drug harmonization ' +
    'coverage is incomplete.',
  'Reported sex is a limited recorded field; residual includes unreported ' +
    'and other codes. No age/indication/dose adjustment; no correction for ' +
    'multiple exploration. Intervals assume independent counts and are ' +
    'descriptive only.',
  'Four date-count queries per slice are compared at a common upstream ' +
    'last-updated date. This is not a transactionally frozen FAERS snapshot.',
];
const SLICES = [
  ['all', null],
  ['male', '1'],
  ['female', '2'],
];
const Z = 1.959963984540054;
const isCount = (x) => Number.isSafeInteger(x) && x >= 0;
function term(raw, name) {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 ,.-]{0,79}$/.test(raw))
    throw Error(
      'Invalid ' + name + '; enter an exact public drug/reaction name (80 characters max)',
    );
  return raw.trim().toUpperCase();
}
function day(raw) {
  if (typeof raw !== 'string' || !/^\d{8}$/.test(raw)) throw Error('Date must be YYYYMMDD');
  const iso = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6);
  const ms = Date.parse(iso + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso)
    throw Error('Invalid calendar date');
  return ms;
}
export function normalize(input = {}) {
  const drug = term(input.drug ?? 'ASPIRIN', 'drug'),
    reaction = term(input.reaction ?? 'HEADACHE', 'reaction');
  const start = input.start ?? '20240101',
    end = input.end ?? '20241231';
  const from = day(start),
    to = day(end);
  if (from < day('20040101') || to < from || to - from > 365 * 86400000 || to > Date.now())
    throw Error('Select a completed date window of at most 366 days, starting from 2004');
  const mode = input.mode ?? 'live';
  if (!['live', 'fixture'].includes(mode)) throw Error('Mode must be live or fixture');
  if (
    mode === 'fixture' &&
    (drug !== 'ASPIRIN' ||
      reaction !== 'HEADACHE' ||
      start !== '20240101' ||
      end !== '20241231')
  )
    throw Error('Bundled fictional fixture is fixed; use default drug, reaction and dates');
  return { drug, reaction, start, end, mode };
}
export function queries(input, sex) {
  const base =
    'receivedate:[' +
    input.start +
    ' TO ' +
    input.end +
    ']' +
    (sex ? ' AND patient.patientsex:' + sex : '');
  const d = 'patient.drug.openfda.generic_name.exact:"' + input.drug + '"';
  const e = 'patient.reaction.reactionmeddrapt.exact:"' + input.reaction + '"';
  return Object.fromEntries(
    Object.entries({
      total: base,
      drug: base + ' AND ' + d,
      event: base + ' AND ' + e,
      both: base + ' AND ' + d + ' AND ' + e,
    }).map(([key, search]) => {
      const u = new URL(API);
      u.searchParams.set('search', search);
      u.searchParams.set('count', 'receivedate');
      u.searchParams.set('limit', '1000');
      return [key, u.href];
    }),
  );
}
export function countsToTable({ total, drug, event, both }) {
  if (![total, drug, event, both].every(isCount))
    throw Error('Counts must be nonnegative safe integers');
  const table = { a: both, b: drug - both, c: event - both, d: total - drug - event + both };
  if (!Object.values(table).every(isCount)) throw Error('Incompatible marginal counts');
  return table;
}
export function analyzeTable(t) {
  const { a, b, c, d } = t;
  if (![a, b, c, d].every(isCount) || !Number.isSafeInteger(a + b + c + d))
    throw Error('Invalid contingency table');
  const total = a + b + c + d;
  if (a === 0 || b === 0 || c === 0 || d === 0)
    return {
      table: t,
      total,
      prr: null,
      prr95: null,
      ror: null,
      ror95: null,
      chiSquare: null,
      quality: 'ZERO_CELL',
      signal: false,
    };
  const prr = a / (a + b) / (c / (c + d)),
    ror = a / b / (c / d);
  const interval = (r, se) => [Math.exp(Math.log(r) - Z * se), Math.exp(Math.log(r) + Z * se)];
  const prr95 = interval(prr, Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d)));
  const ror95 = interval(ror, Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d));
  const chiSquare = (total * (a * d - b * c) ** 2) / ((a + b) * (c + d) * (a + c) * (b + d));
  const sparse = Math.min(a, b, c, d) < 5;
  return {
    table: t,
    total,
    prr,
    prr95,
    ror,
    ror95,
    chiSquare,
    quality: sparse ? 'SPARSE' : 'ESTIMABLE',
    signal: !sparse && a >= 3 && prr >= 2 && chiSquare >= 4 && ror95[0] > 1,
  };
}
export function decide(overall, slices) {
  const estimable = [overall, ...slices].filter((s) => s.quality === 'ESTIMABLE');
  const signals = estimable.filter((s) => s.signal);
  const reverse =
    overall.ror !== null &&
    overall.quality === 'ESTIMABLE' &&
    slices.some(
      (s) =>
        s.quality === 'ESTIMABLE' &&
        ((overall.ror95[0] > 1 && s.ror95[1] < 1) || (overall.ror95[1] < 1 && s.ror95[0] > 1)),
    );
  const sparse = [overall, ...slices].some((s) => s.quality !== 'ESTIMABLE');
  if (reverse || sparse)
    return {
      decision: 'REVIEW',
      summary:
        'Do not auto-clear this screen: ' +
        (reverse
          ? 'directional conflict across reported-sex slices.'
          : 'zero or sparse cells make at least one slice unreliable.'),
      signalCount: signals.length,
      reverse,
      sparse,
    };
  if (signals.length)
    return {
      decision: 'REVIEW',
      summary:
        'Exploratory disproportionality threshold met; qualified human review is required.',
      signalCount: signals.length,
      reverse,
      sparse,
    };
  return {
    decision: 'NO_THRESHOLD_MET',
    summary:
      'No configured exploratory reporting threshold met in these counts; not evidence of safety.',
    signalCount: 0,
    reverse,
    sparse,
  };
}
function extract(data, input) {
  // Intentionally require authoritative daily-count buckets, not patient-level report records.
  if (!data || !Array.isArray(data.results) || data.results.length > 366)
    throw Error('Missing or oversized count response');
  const version = data.meta?.last_updated;
  if (typeof version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version))
    throw Error('Missing upstream data version');
  const dates = new Set();
  let count = 0;
  for (const row of data.results) {
    const date =
      typeof row.time === 'string'
        ? row.time.replaceAll('-', '')
        : typeof row.term === 'string'
          ? row.term.replaceAll('-', '')
          : '';
    if (
      !/^\d{8}$/.test(date) ||
      date < input.start ||
      date > input.end ||
      dates.has(date) ||
      !isCount(row.count)
    )
      throw Error('Malformed, duplicate or out-of-window date bucket');
    day(date);
    dates.add(date);
    count += row.count;
    if (!isCount(count)) throw Error('Unsafe count sum');
  }
  return { count, version };
}
const FIX = {
  all: { a: 200, b: 800, c: 1000, d: 9000 },
  male: { a: 90, b: 410, c: 450, d: 4050 },
  female: { a: 100, b: 350, c: 500, d: 4450 },
};
const fixtureResult = (label) => ({
  source: 'openfda',
  status: 'BUNDLED FIXTURE',
  note: 'Fictional authored demonstration counts, not observed FDA data',
  slice: label,
});
function safeProvenance(p) {
  if (!p || typeof p !== 'object') return null;
  const allowed = [
    'source',
    'status',
    'mode',
    'fetchedAt',
    'fetched_at',
    'cached_at',
    'cachedAt',
    'ageSeconds',
    'hash',
    'sha256',
    'lastUpdated',
    'url',
  ];
  return Object.fromEntries(
    allowed
      .filter((k) => typeof p[k] === 'string' || typeof p[k] === 'number')
      .map((k) => [
        k,
        k === 'url' ? String(p[k]).replace(/([?&]api_key=)[^&]+/gi, '$1[REDACTED]') : p[k],
      ]),
  );
}
export async function run(input = {}, ctx = {}) {
  let p;
  try {
    p = normalize(input);
  } catch (err) {
    return {
      decision: 'REVIEW',
      summary: err.message,
      metrics: {},
      details: {},
      limitations: LIMITATIONS,
    };
  }
  const tables = {},
    sourceEvidence = [];
  const versions = new Set();
  try {
    for (const [label, sex] of SLICES) {
      if (p.mode === 'fixture') {
        tables[label] = FIX[label];
        sourceEvidence.push(fixtureResult(label));
        continue;
      }
      if (typeof ctx.fetchJson !== 'function')
        throw Error('Server-side live fetch adapter is not configured');
      const totals = {};
      for (const [key, url] of Object.entries(queries(p, sex))) {
        const { data, provenance } = await ctx.fetchJson('openfda', url, {
          ttlSeconds: 86400,
        });
        const { count, version } = extract(data, p);
        totals[key] = count;
        versions.add(version);
        sourceEvidence.push({
          slice: label,
          query: key,
          count,
          version,
          provenance: safeProvenance(provenance),
        });
      }
      tables[label] = countsToTable(totals);
    }
    if (p.mode === 'live' && versions.size !== 1)
      throw Error(
        'OpenFDA dataset version changed across queries; refuse mixed-version arithmetic',
      );
    const residual = Object.fromEntries(
      ['a', 'b', 'c', 'd'].map((k) => [k, tables.all[k] - tables.male[k] - tables.female[k]]),
    );
    if (!Object.values(residual).every(isCount))
      throw Error('Reported-sex queries disagree with pooled counts');
    const overall = analyzeTable(tables.all),
      slices = ['male', 'female'].map((label) => ({ label, ...analyzeTable(tables[label]) }));
    slices.push({ label: 'other_or_missing', ...analyzeTable(residual) });
    const gate = decide(overall, slices);
    return {
      decision: gate.decision,
      summary: gate.summary,
      metrics: {
        reports: overall.total,
        prr: overall.prr,
        ror: overall.ror,
        ror95Lower: overall.ror95?.[0] ?? null,
        signalSlices: gate.signalCount,
      },
      details: {
        input: p,
        overall,
        slices,
        gate,
        sourceEvidence,
        sourceVersion: [...versions][0] ?? null,
        threshold:
          'PRR ≥ 2, Pearson chi-square ≥ 4, lower ROR 95% CI > 1, at least 5 in ' +
          'each cell; sparse/conflicting slice => REVIEW.',
      },
      limitations: LIMITATIONS,
    };
  } catch (err) {
    return {
      decision: 'REVIEW',
      summary:
        'Live screen withheld: ' +
        String(err?.message ?? 'upstream unavailable')
          .replace(/https?:\/\/\S+/g, '[upstream URL omitted]')
          .slice(0, 180),
      metrics: {},
      details: { input: p, sourceEvidence, upstreamAvailable: false },
      limitations: LIMITATIONS,
    };
  }
}
