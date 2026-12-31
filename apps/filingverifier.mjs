import { upstreamCode } from '../controls/assurance-core/errors.mjs';
// FilingVerifier: deterministic audit of SEC standard US GAAP company-level facts.
const FORM = /^(10-K|10-Q)(\/A)?$/;
const ACC = /^\d{10}-\d{2}-\d{6}$/;
const TAGS = [
  'Assets',
  'LiabilitiesAndStockholdersEquity',
  'Liabilities',
  'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
  'StockholdersEquity',
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'Revenues',
  'SalesRevenueNet',
  'CostOfRevenue',
  'CostOfGoodsAndServicesSold',
  'GrossProfit',
  'NetIncomeLoss',
];
const DURATION = new Set(TAGS.slice(5));
export const DEFAULT_INPUT = {
  cik: '320193',
  end: '2024-09-28',
  start: '2023-10-01',
  unit: 'USD',
  asOf: '2026-12-28',
  mode: 'live',
};
const limitations = [
  'A difference is an evidence review item, not a fraud or accounting ' +
    'violation finding. Reporting precision, amendments, reclassifications, ' +
    'and changes in accounting scope can legitimately change facts.',
  'Only standard us-gaap companyfacts and exact fiscal dates are compared; ' +
    'custom tags, footnotes, segment dimensions and full filing text are not ' +
    'audited. Companyfacts omits original XBRL decimals metadata.',
  'Same-accession arithmetic checks use explicitly matched GAAP tags; ' +
    'missing, ambiguous, unsafe or incomplete evidence abstains. No currency ' +
    'conversion, inferred periods or mixing filings.',
  'Research tool only, not investment or accounting advice.',
];
const date = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v + 'T00:00:00Z')) &&
  new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const integer = (v) =>
  typeof v === 'number' && Number.isSafeInteger(v)
    ? BigInt(v)
    : typeof v === 'string' && /^-?\d{1,30}$/.test(v)
      ? BigInt(v)
      : null;
const abs = (v) => (v < 0n ? -v : v);
function normalize(input = {}) {
  const p = { ...DEFAULT_INPUT, ...input },
    raw = String(p.cik);
  if (
    !/^\d{1,10}$/.test(raw) ||
    !date(p.end) ||
    !date(p.start) ||
    !date(p.asOf) ||
    p.start > p.end ||
    p.end > p.asOf ||
    !/^[A-Z]{3}$/.test(p.unit)
  )
    throw new Error(
      'Supply a 1–10 digit CIK, ISO start/end/asOf dates in chronological order and a three-letter reporting currency.',
    );
  if (!['live', 'fixture'].includes(p.mode)) throw new Error('mode must be live or fixture');
  const tolerance = integer(p.tolerance ?? 0);
  if (tolerance === null || tolerance < 0n)
    throw new Error('tolerance must be a nonnegative integer in reporting units');
  let claim = null;
  if (p.claim !== undefined && p.claim !== null) {
    const c = p.claim,
      scales = new Map([
        ['units', 1n],
        ['thousand', 1000n],
        ['million', 1000000n],
        ['billion', 1000000000n],
      ]),
      scale = scales.get(c.scale ?? 'units');
    const val = integer(c.value);
    if (
      !TAGS.includes(c.tag) ||
      val === null ||
      !scale ||
      (c.accession !== undefined && !ACC.test(c.accession))
    )
      throw new Error(
        'Claim requires a supported tag, integer value, optional ' +
          'units/thousand/million/billion scale and exact accession.',
      );
    claim = { tag: c.tag, value: val * scale, accession: c.accession ?? null };
  }
  return { ...p, cik: raw.padStart(10, '0'), tolerance, claim };
}
const fixtureAcc = (n) => '0000000000-24-' + String(n).padStart(6, '0');
function bundled(p) {
  const unit = p.unit;
  const make = (tag, val, next) => ({
    units: {
      [unit]: [
        {
          ...(DURATION.has(tag) && { start: p.start }),
          end: p.end,
          val,
          accn: fixtureAcc(1),
          filed: p.end,
          form: '10-K',
        },
        {
          ...(DURATION.has(tag) && { start: p.start }),
          end: p.end,
          val: next,
          accn: fixtureAcc(2),
          filed: p.end,
          form: '10-K/A', // The same synthetic accession has one consistent filing form.
        },
      ],
    },
  });
  return {
    cik: 0,
    entityName: 'Fictional Meridian Manufacturing — synthetic demonstration',
    facts: {
      'us-gaap': {
        Assets: make('Assets', 125000000, 126000000),
        LiabilitiesAndStockholdersEquity: make(
          'LiabilitiesAndStockholdersEquity',
          125000000,
          126000000,
        ),
        RevenueFromContractWithCustomerExcludingAssessedTax: make(
          'RevenueFromContractWithCustomerExcludingAssessedTax',
          80000000,
          80000000,
        ),
        CostOfRevenue: make('CostOfRevenue', 50000000, 50000000),
        GrossProfit: make('GrossProfit', 30000000, 29000000),
      },
    },
  };
}
export function evaluate(data, input = {}) {
  const p = normalize(input),
    rows = [],
    excluded = { invalid: 0, unsafe: 0, wrongPeriodOrUnit: 0, afterAsOf: 0 };
  if (!data?.facts?.['us-gaap'] || typeof data.facts['us-gaap'] !== 'object')
    throw new Error('Missing standard US GAAP companyfacts');
  if (p.mode === 'live' && String(data.cik).padStart(10, '0') !== p.cik)
    throw Object.assign(Error('Issuer CIK mismatch: refusing evidence'), {code: 'CIK_MISMATCH'});
  const taxonomy = data.facts['us-gaap'];
  for (const tag of TAGS) {
    const units = taxonomy[tag]?.units;
    if (!units) continue;
    for (const [unit, facts] of Object.entries(units)) {
      if (!Array.isArray(facts)) continue;
      for (const f of facts) {
        if (
          !f ||
          !date(f.end) ||
          !date(f.filed) ||
          !ACC.test(f.accn ?? '') ||
          !FORM.test(f.form ?? '') ||
          f.filed < f.end
        ) {
          excluded.invalid++;
          continue;
        }
        if (
          unit !== p.unit ||
          f.end !== p.end ||
          (DURATION.has(tag) ? f.start !== p.start : f.start !== undefined)
        ) {
          excluded.wrongPeriodOrUnit++;
          continue;
        }
        if (f.filed > p.asOf) {
          excluded.afterAsOf++;
          continue;
        }
        const value = integer(f.val);
        if (value === null) {
          excluded.unsafe++;
          continue;
        }
        rows.push({
          tag,
          value,
          unit,
          start: f.start ?? null,
          end: f.end,
          filed: f.filed,
          form: f.form,
          accession: f.accn,
        });
      }
    }
  }
  const grouped = new Map();
  for (const r of rows) {
    const k = r.tag + '|' + r.accession;
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(r);
  }
  const unique = [],
    ambiguity = [];
  for (const [k, list] of grouped) {
    const first = list[0];
    if (
      list.some(
        (r) => r.value !== first.value || r.filed !== first.filed || r.form !== first.form,
      )
    )
      ambiguity.push({
        key: k,
        reason: 'Conflicting values or metadata for same tag, period, unit and accession',
      });
    else unique.push(first);
  }
  // Filing date and form identify the filing, not a particular fact.
  // Refuse all rows for an accession whose metadata conflicts across tags.
  const metadata = new Map(),
    inconsistent = new Set();
  for (const r of rows) {
    const identity = r.filed + '|' + r.form;
    if (metadata.has(r.accession) && metadata.get(r.accession) !== identity)
      inconsistent.add(r.accession);
    metadata.set(r.accession, identity);
  }
  if (inconsistent.size) {
    for (const row of unique.filter((r) => inconsistent.has(r.accession)))
      ambiguity.push({
        key: row.tag + '|' + row.accession,
        reason: 'Filing metadata conflict across tags',
      });
    for (let i = unique.length - 1; i >= 0; i--)
      if (inconsistent.has(unique[i].accession)) unique.splice(i, 1);
  }
  const serial = (r) => ({ ...r, value: r.value.toString() });
  unique.sort(
    (a, b) =>
      a.filed.localeCompare(b.filed) ||
      a.accession.localeCompare(b.accession) ||
      a.tag.localeCompare(b.tag),
  );
  const changes = [];
  for (const tag of TAGS) {
    const facts = unique.filter((r) => r.tag === tag);
    for (let i = 1; i < facts.length; i++) {
      const a = facts[i - 1],
        b = facts[i],
        diff = b.value - a.value;
      if (diff !== 0n)
        changes.push({
          tag,
          earlier: serial(a),
          later: serial(b),
          difference: diff.toString(),
          status: abs(diff) > p.tolerance ? 'REVIEW' : 'WITHIN_TOLERANCE',
          sameDay: a.filed === b.filed,
          chronology:
            a.filed === b.filed
              ? 'same filing date; accession sorting does not establish filing sequence'
              : 'filed date ordering',
          amendment: b.form.endsWith('/A'),
        });
    }
  }
  const checks = [];
  for (const acc of [...new Set(unique.map((r) => r.accession))]) {
    const same = unique.filter((r) => r.accession === acc),
      find = (t) => same.find((r) => r.tag === t);
    function check(name, tags, calc) {
      const facts = tags.map(find);
      if (
        facts.some((x) => !x) ||
        facts.some((x) => x.filed !== facts[0].filed || x.form !== facts[0].form)
      ) {
        checks.push({
          name,
          accession: acc,
          status: 'ABSTAIN',
          reason: 'Missing, ambiguous or inconsistently filed operands.',
          tags,
        });
        return;
      }
      const [target, ...terms] = facts;
      const expected = calc(terms.map((x) => x.value)),
        diff = target.value - expected;
      checks.push({
        name,
        accession: acc,
        status: abs(diff) <= p.tolerance ? 'MATCH' : 'REVIEW',
        reported: target.value.toString(),
        expected: expected.toString(),
        difference: diff.toString(),
        operands: facts.map(serial),
      });
    }
    check(
      'Assets = reported liabilities and equity total',
      ['Assets', 'LiabilitiesAndStockholdersEquity'],
      ([right]) => right,
    );
    // Total equity may include noncontrolling interests; ordinary stockholders equity is not interchangeable.
    check(
      'Assets = liabilities + equity including noncontrolling interest',
      [
        'Assets',
        'Liabilities',
        'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
      ],
      ([l, e]) => l + e,
    );
    // Explicit alternate standard tag describes cost of goods AND services; choose only one unambiguous total.
    const c = find('CostOfRevenue'),
      cg = find('CostOfGoodsAndServicesSold');
    if (c && cg && c.value !== cg.value)
      checks.push({
        name: 'Gross profit identity',
        accession: acc,
        status: 'ABSTAIN',
        reason: 'Reported total-cost concepts differ; no automatic substitution.',
      });
    else
      check(
        'Gross profit = contract revenue excluding assessed taxes - reported total cost',
        [
          'GrossProfit',
          'RevenueFromContractWithCustomerExcludingAssessedTax',
          c ? 'CostOfRevenue' : cg ? 'CostOfGoodsAndServicesSold' : 'CostOfRevenue',
        ],
        ([rev, cost]) => rev - cost,
      );
  }
  let claim = null;
  if (p.claim) {
    const candidates = unique.filter(
      (r) =>
        r.tag === p.claim.tag && (!p.claim.accession || r.accession === p.claim.accession),
    );
    // If an exact accession was not specified, refuse to choose between differing figures
    // or same-key ambiguous observations.
    const disputed = ambiguity.some(
      (a) =>
        a.key.startsWith(p.claim.tag + '|') &&
        (!p.claim.accession || a.key.endsWith('|' + p.claim.accession)),
    );
    if (
      !candidates.length ||
      disputed ||
      new Set(candidates.map((r) => r.value.toString())).size !== 1
    )
      claim = {
        status: 'ABSTAIN',
        reason:
          'No unambiguous matching evidence; select an exact accession if reports differ.',
        evidence: candidates.map(serial),
      };
    else {
      const diff = p.claim.value - candidates[0].value;
      claim = {
        status: abs(diff) <= p.tolerance ? 'MATCH' : 'REVIEW',
        claim: p.claim.value.toString(),
        difference: diff.toString(),
        evidence: candidates.map(serial),
      };
    }
  }
  const mismatch =
    changes.filter((x) => x.status === 'REVIEW').length +
    checks.filter((x) => x.status === 'REVIEW').length +
    (claim?.status === 'REVIEW' ? 1 : 0);
  const matched =
    checks.filter((x) => x.status === 'MATCH').length + (claim?.status === 'MATCH' ? 1 : 0);
  const abstained =
    checks.filter((x) => x.status === 'ABSTAIN').length +
    ambiguity.length +
    (claim?.status === 'ABSTAIN' ? 1 : 0);
  const decision = mismatch ? 'REVIEW' : abstained || !matched ? 'ABSTAIN' : 'PASS';
  return {
    decision,
    summary: mismatch
      ? 'Differences warrant analyst review; no wrongdoing inferred.'
      : decision === 'PASS'
        ? 'All available required checks match within the stated tolerance.'
        : 'Insufficient unambiguous evidence for a clean gate.',
    metrics: {
      facts: unique.length,
      filings: new Set(unique.map((r) => r.accession)).size,
      reviewItems: mismatch,
      matched,
      abstained,
      ambiguous: ambiguity.length,
    },
    details: {
      issuer: data.entityName,
      cik: data.cik,
      period: { start: p.start, end: p.end, asOf: p.asOf, unit: p.unit },
      tolerance: p.tolerance.toString(),
      facts: unique.slice(-200).map(serial),
      excluded,
      ambiguity: ambiguity.slice(0, 100),
      crossFilingChanges: changes.slice(-100),
      arithmeticChecks: checks.slice(-150),
      claim,
    },
    limitations,
  };
}
export async function run(input = {}, ctx = {}) {
  const p = normalize(input);
  if (p.mode === 'fixture')
    return {
      ...evaluate(bundled(p), { ...input, mode: 'fixture' }),
      provenance: {
        status: 'BUNDLED FIXTURE',
        source: 'synthetic fictional company; not SEC data',
      },
    };
  const url = 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + p.cik + '.json';
  try {
    const { data, provenance } = await ctx.fetchJson('SEC_EDGAR', url, { ttlSeconds: 86400 });
    const result = evaluate(data, input);
    return { ...result, provenance };
  } catch (e) {
    return {
      decision: 'ABSTAIN',
      summary:
        'SEC evidence unavailable or invalid; no live claim verdict. Select ' +
        'fixture mode to explore the synthetic case.',
      metrics: { facts: 0, filings: 0, reviewItems: 0, matched: 0, abstained: 1 },
      details: {
        cik: p.cik, source: url, reason: 'SEC fetch or validation failed',
        code: e?.code === 'CIK_MISMATCH' ? e.code : upstreamCode(e),
      },
      limitations,
      provenance: { status: 'UNAVAILABLE', source: url },
    };
  }
}
