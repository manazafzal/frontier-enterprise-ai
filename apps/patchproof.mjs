const CVE = /^CVE-\d{4}-\d{4,19}$/;
const ID = /^[a-zA-Z0-9_-]{1,48}$/;
const CPE = /^cpe:2\.3:[aho]:[a-z0-9_.-]+:[a-z0-9_.-]+:[*a-z0-9_.-]+(?::(?:\*|-)){7}$/i;
const DEMO = 'CVE-2021-44228';
export const NVD_BASE = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
export const KEV_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
export const KEV_MIRROR =
  'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json';
const demoCpe = (version) => 'cpe:2.3:a:apache:log4j:' + version + ':*:*:*:*:*:*:*';
export const demoInput = {
  cve: DEMO,
  authorized: true,
  inventoryComplete: true,
  assets: [
    { id: 'service-a', components: [demoCpe('2.14.1')], criticality: 'high', dependsOn: [] },
    { id: 'service-b', components: [], criticality: 'medium', dependsOn: ['service-a'] },
    { id: 'reporting', components: [demoCpe('2.17.1')], criticality: 'low', dependsOn: [] },
  ],
};
const fixtureNvd = {
  totalResults: 1,
  vulnerabilities: [
    {
      cve: {
        id: DEMO,
        vulnStatus: 'Analyzed',
        metrics: {
          cvssMetricV31: [
            {
              source: 'nvd@nist.gov',
              type: 'Primary',
              cvssData: { baseScore: 10, version: '3.1' },
            },
          ],
        },
        configurations: [
          {
            nodes: [
              {
                operator: 'OR',
                negate: false,
                cpeMatch: [
                  {
                    vulnerable: true,
                    criteria: demoCpe('*'),
                    versionStartIncluding: '2.0',
                    versionEndExcluding: '2.15.0',
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  ],
};
const fixtureKev = {
  catalogVersion: 'illustrative historical subset',
  dateReleased: '2021-12-10T00:00:00Z',
  count: 1,
  vulnerabilities: [
    {
      cveID: DEMO,
      dateAdded: '2021-12-10',
      dueDate: '2021-12-24',
      requiredAction: 'Review vendor remediation guidance and validate upgrades.',
    },
  ],
};
const note =
  'Catalog applicability is not exploitability, runtime reachability, or ' +
  'evidence of compromise. Verify vendor advisories, runtime dependency ' +
  'use, and compensating controls.';
const cmp = (a, b) => {
  if (!/^\d+(\.\d+)*$/.test(a) || !/^\d+(\.\d+)*$/.test(b) || a.length > 80 || b.length > 80)
    return null;
  const x = a.split('.').map(BigInt),
    y = b.split('.').map(BigInt);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const j = x[i] ?? 0n,
      k = y[i] ?? 0n;
    if (j !== k) return j < k ? -1 : 1;
  }
  return 0;
};
const parse = (s) =>
  typeof s === 'string' && s.length <= 256 && CPE.test(s) ? s.toLowerCase().split(':') : null;
function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Input must be an object.');
  const i = Object.keys(input).length ? input : demoInput;
  const cve = i.cve ?? DEMO,
    assets = i.assets ?? demoInput.assets;
  if (typeof cve !== 'string' || !CVE.test(cve))
    throw new Error('Supply a valid CVE identifier.');
  if (i.assets !== undefined && i.authorized !== true)
    throw new Error('Use only fictional or explicitly authorized inventory.');
  if (!Array.isArray(assets) || assets.length < 1 || assets.length > 100)
    throw new Error('Supply 1–100 logical assets.');
  const seen = new Set();
  for (const a of assets) {
    if (
      !a ||
      typeof a.id !== 'string' ||
      !ID.test(a.id) ||
      seen.has(a.id) ||
      !Array.isArray(a.components) ||
      a.components.length > 40 ||
      a.components.some((c) => !parse(c) || parse(c)[5].includes('*')) ||
      !['high', 'medium', 'low'].includes(a.criticality) ||
      !Array.isArray(a.dependsOn) ||
      a.dependsOn.length > 100 ||
      a.dependsOn.some((d) => typeof d !== 'string' || !ID.test(d)) ||
      new Set(a.dependsOn).size !== a.dependsOn.length
    )
      throw new Error(
        'Invalid asset, duplicate identifier or unsupported CPE. Use simplified CPE 2.3 strings and logical IDs only.',
      );
    seen.add(a.id);
  }
  if (assets.some((a) => a.dependsOn.some((d) => !seen.has(d) || d === a.id)))
    throw new Error('Dependency references must name another asset in this inventory.');
  return {
    cve,
    assets,
    inventoryComplete: i.assets === undefined ? true : i.inventoryComplete === true,
    synthetic: i.assets === undefined || i === demoInput,
  };
}
function match(component, m) {
  const p = parse(component),
    q = parse(m.criteria);
  if (
    !q ||
    !p ||
    m.vulnerable !== true ||
    q.slice(6).some((t) => t !== '*') ||
    (q[5].includes('*') && q[5] !== '*')
  )
    return null;
  if (p.slice(2, 5).join(':') !== q.slice(2, 5).join(':')) return false;
  if (q[5] !== p[5] && q[5] !== '*') return false;
  const bounds = [
    ['versionStartIncluding', (r) => r >= 0],
    ['versionStartExcluding', (r) => r > 0],
    ['versionEndIncluding', (r) => r <= 0],
    ['versionEndExcluding', (r) => r < 0],
  ];
  for (const [k, accept] of bounds) {
    if (m[k] !== undefined) {
      const n = cmp(p[5], m[k]);
      if (n === null) return null;
      if (!accept(n)) return false;
    }
  }
  return true;
}
// Only accept a fully understood simplified OR-of-positive-CPE expression.
// A known positive from one OR branch dominates uncertainty in other branches.
export function applicability(components, cve) {
  if (!Array.isArray(cve?.configurations) || !cve.configurations.length) return 'UNKNOWN';
  let uncertain = false,
    seen = false;
  for (const conf of cve.configurations) {
    if (
      !conf ||
      conf.negate === true ||
      (conf.operator && conf.operator !== 'OR') ||
      !Array.isArray(conf.nodes) ||
      !conf.nodes.length
    ) {
      uncertain = true;
      continue;
    }
    for (const node of conf.nodes) {
      if (
        !node ||
        node.operator !== 'OR' ||
        node.negate === true ||
        node.children?.length ||
        !Array.isArray(node.cpeMatch) ||
        !node.cpeMatch.length
      ) {
        uncertain = true;
        continue;
      }
      for (const m of node.cpeMatch) {
        if (
          !m ||
          m.vulnerable !== true ||
          !parse(m.criteria) ||
          parse(m.criteria)
            .slice(6)
            .some((t) => t !== '*') ||
          (parse(m.criteria)[5].includes('*') && parse(m.criteria)[5] !== '*')
        ) {
          uncertain = true;
          continue;
        }
        seen = true;
        for (const c of components) {
          const result = match(c, m);
          if (result === true) return 'MATCH';
          if (result === null) uncertain = true;
        }
      }
    }
  }
  return uncertain || !seen ? 'UNKNOWN' : 'NO_MATCH';
}
export function blastRadius(assets, direct) {
  const closure = new Set(direct),
    waves = [Array.from(closure).sort()];
  while (true) {
    const next = assets
      .filter((a) => !closure.has(a.id) && a.dependsOn.some((d) => closure.has(d)))
      .map((a) => a.id)
      .sort();
    if (!next.length) break;
    waves.push(next);
    next.forEach((x) => closure.add(x));
  }
  return { total: closure.size, indirect: closure.size - direct.length, waves };
}
function extractScore(cve) {
  for (const metric of ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30', 'cvssMetricV2']) {
    const arr = cve?.metrics?.[metric];
    if (!Array.isArray(arr)) continue;
    const entries = arr.filter(
      (m) =>
        typeof m?.cvssData?.baseScore === 'number' &&
        Number.isFinite(m.cvssData.baseScore) &&
        m.cvssData.baseScore >= 0 &&
        m.cvssData.baseScore <= 10,
    );
    if (entries.length) {
      entries.sort(
        (a, b) =>
          (b.source === 'nvd@nist.gov') - (a.source === 'nvd@nist.gov') ||
          (b.type === 'Primary') - (a.type === 'Primary') ||
          b.cvssData.baseScore - a.cvssData.baseScore,
      );
      return {
        value: entries[0].cvssData.baseScore,
        version: entries[0].cvssData.version ?? metric,
        source: entries[0].source ?? null,
      };
    }
  }
  return null;
}
async function source(ctx, name, url, options, fixture) {
  try {
    const r = await ctx.fetchJson(name, url, options);
    if (!r || !r.data || !r.provenance) throw new Error('bad source response');
    return r;
  } catch {
    return {
      data: fixture ?? null,
      provenance: {
        status: fixture ? 'BUNDLED FIXTURE' : 'UNAVAILABLE',
        source: name,
        url,
        reason: 'Source unavailable',
      },
    };
  }
}
async function kevSource(ctx, cve) {
  const opts = { ttlSeconds: 21600, maxBytes: 5000000 };
  const primary = await source(ctx, 'cisa-kev', KEV_URL, opts, null);
  if (primary.data && !isFixture(primary.provenance)) return primary;
  const mirror = await source(
    ctx,
    'cisa-kev',
    KEV_MIRROR,
    opts,
    cve === DEMO ? fixtureKev : null,
  );
  return mirror;
}
function isFixture(p) {
  return /fixture/i.test(JSON.stringify(p ?? {}));
}
export async function run(input = {}, ctx = {}) {
  let validated;
  try {
    validated = validate(input);
  } catch (e) {
    return {
      decision: 'REFUSE',
      summary: e.message,
      metrics: {},
      details: {},
      limitations: [note],
    };
  }
  const { cve, assets, inventoryComplete, synthetic } = validated;
  const [nvd, kev] = await Promise.all([
    source(
      ctx,
      'nvd',
      NVD_BASE + '?cveId=' + encodeURIComponent(cve),
      { ttlSeconds: 3600, maxBytes: 500000 },
      cve === DEMO ? fixtureNvd : null,
    ),
    kevSource(ctx, cve),
  ]);
  const records = nvd.data?.vulnerabilities;
  const found =
    Array.isArray(records) &&
    records.length === 1 &&
    records[0]?.cve?.id === cve &&
    nvd.data?.totalResults === 1
      ? records[0].cve
      : null;
  const cveStatus = found?.vulnStatus ?? 'Unavailable';
  const usable =
    found && !['Rejected', 'Awaiting Analysis', 'Undergoing Analysis'].includes(cveStatus);
  const catalog = kev.data;
  const kevValid =
    Array.isArray(catalog?.vulnerabilities) &&
    catalog.count === catalog.vulnerabilities.length &&
    catalog.count > 0 &&
    catalog.vulnerabilities.every((v) => typeof v?.cveID === 'string' && CVE.test(v.cveID)) &&
    new Set(catalog.vulnerabilities.map((v) => v.cveID)).size === catalog.count;
  const kevRecord = kevValid ? catalog.vulnerabilities.find((v) => v.cveID === cve) : null;
  const knownExploited = kevRecord
    ? true
    : kevValid && !isFixture(kev.provenance)
      ? false
      : null;
  const assessment = assets.map((a) => ({
    id: a.id,
    criticality: a.criticality,
    status: usable ? applicability(a.components, found) : 'UNKNOWN',
  }));
  const direct = assessment.filter((a) => a.status === 'MATCH').map((a) => a.id);
  const unknown = assessment.filter((a) => a.status === 'UNKNOWN').length;
  const radius = blastRadius(assets, direct);
  const score = extractScore(found);
  const criticalImpact = assessment.some(
    (a) => a.criticality === 'high' && radius.waves.some((w) => w.includes(a.id)),
  );
  const fixture = isFixture(nvd.provenance) || isFixture(kev.provenance);
  // A catalog non-match never proves safe. Simulated/unknown data cannot pass a release.
  const decision =
    direct.length && (knownExploited === true || criticalImpact || score?.value >= 9)
      ? 'BLOCK'
      : direct.length ||
          unknown ||
          !inventoryComplete ||
          knownExploited === null ||
          fixture ||
          !usable
        ? 'REVIEW'
        : 'NO_KNOWN_MATCH';
  const remediation =
    decision === 'BLOCK'
      ? 'Hold release; verify affected dependency, apply vendor-supported ' +
        'remediation in staging, retest and document sign-off.'
      : decision === 'REVIEW'
        ? 'Resolve missing evidence; validate inventory, vendor applicability and ' +
          'dependency provenance before approval.'
        : 'No match in supplied inventory and supported rules; require normal security review.';
  return {
    decision,
    summary:
      decision === 'BLOCK'
        ? 'Remediation gate blocked'
        : decision === 'REVIEW'
          ? 'Evidence insufficient for release'
          : 'No supported match in supplied inventory',
    metrics: {
      directMatches: direct.length,
      indirectDependents: radius.indirect,
      blastRadius: radius.total,
      unknownAssets: unknown,
      cvss: score?.value ?? null,
      knownExploited,
    },
    details: {
      cve,
      syntheticInventory: synthetic,
      inventoryComplete,
      cveStatus,
      assessment,
      blastRadius: radius,
      cvss: score,
      kev: {
        knownExploited,
        dateAdded: kevRecord?.dateAdded ?? null,
        dueDate: kevRecord?.dueDate ?? null,
        requiredAction: kevRecord?.requiredAction ?? null,
        catalogVersion: catalog?.catalogVersion ?? null,
        dateReleased: catalog?.dateReleased ?? null,
      },
      remediation,
      provenance: { nvd: nvd.provenance, kev: kev.provenance },
    },
    limitations: [
      note,
      'Only simplified positive OR CPE matches and numeric dotted version ' +
        'ranges are supported; complex/uncertain applicability requires review.',
      'Dependency closure estimates operational impact from user-declared ' +
        'graph, not a network test. KEV due dates refer to federal requirements, ' +
        'not universal deadlines.',
      ...(fixture
        ? ['Bundled illustrative fixture is not a current catalog or clearance evidence.']
        : []),
    ],
  };
}
