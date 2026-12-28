import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  run,
  applicability,
  blastRadius,
  demoInput,
  NVD_BASE,
  KEV_URL,
} from '../apps/patchproof.mjs';
const cpe = (v) => 'cpe:2.3:a:apache:log4j:' + v + ':*:*:*:*:*:*:*';
const m = {
  vulnerable: true,
  criteria: cpe('*'),
  versionStartIncluding: '2.0',
  versionEndExcluding: '2.15.0',
};
const cve = (match = m) => ({
  id: demoInput.cve,
  vulnStatus: 'Analyzed',
  configurations: [{ nodes: [{ operator: 'OR', cpeMatch: [match] }] }],
  metrics: {
    cvssMetricV31: [{ source: 'test', cvssData: { baseScore: 8.5, version: '3.1' } }],
  },
});
const response = (c = cve()) => ({ totalResults: 1, vulnerabilities: [{ cve: c }] });
const kev = {
  count: 1,
  catalogVersion: 'test',
  dateReleased: '2026-01-01T00:00:00Z',
  vulnerabilities: [{ cveID: 'CVE-2020-1234' }],
};
const ctx = (n = response(), k = kev) => ({
  fetchJson: async (s, u, o) => ({
    data: s === 'nvd' ? n : k,
    provenance: { status: 'TEST SOURCE', source: s, url: u },
  }),
});
const inv = (v, c = 'low') => ({
  ...demoInput,
  assets: [{ id: 'test', components: [cpe(v)], criticality: c, dependsOn: [] }],
});
test('fixture blocks and identifies direct + indirect impact', async () => {
  const r = await run();
  assert.equal(r.decision, 'BLOCK');
  assert.equal(r.metrics.blastRadius, 2);
  assert.match(r.details.provenance.nvd.status, /FIXTURE/);
});
test('invalid CVE cannot trigger network request', async () => {
  let calls = 0;
  const r = await run(
    { cve: 'https://evil.invalid' },
    {
      fetchJson: () => {
        calls++;
      },
    },
  );
  assert.equal(r.decision, 'REFUSE');
  assert.equal(calls, 0);
});
test('custom inventory requires explicit authorization', async () =>
  assert.equal((await run({ assets: demoInput.assets })).decision, 'REFUSE'));
test('duplicate ID refused', async () =>
  assert.equal(
    (await run({ ...demoInput, assets: [demoInput.assets[0], demoInput.assets[0]] })).decision,
    'REFUSE',
  ));
test('unknown dependency refused', async () =>
  assert.equal(
    (await run({ ...demoInput, assets: [{ ...demoInput.assets[0], dependsOn: ['other'] }] }))
      .decision,
    'REFUSE',
  ));
test('logical IDs exclude addresses and URLs', async () =>
  assert.equal(
    (
      await run({
        ...demoInput,
        assets: [{ ...demoInput.assets[0], id: 'http://example.invalid' }],
      })
    ).decision,
    'REFUSE',
  ));
test('wildcard inventory version refused', async () =>
  assert.equal((await run(inv('*'))).decision, 'REFUSE'));
test('exclusive upper bound', () =>
  assert.equal(applicability([cpe('2.15.0')], cve()), 'NO_MATCH'));
test('inclusive lower bound', () => assert.equal(applicability([cpe('2.0')], cve()), 'MATCH'));
test('lower numeric bound', () =>
  assert.equal(applicability([cpe('1.9')], cve()), 'NO_MATCH'));
test('numeric not lexical comparison', () =>
  assert.equal(applicability([cpe('2.9')], cve()), 'MATCH'));
test('pre-release version refuses uncertain order', () =>
  assert.equal(applicability([cpe('2.15.0-rc1')], cve()), 'UNKNOWN'));
test('AND condition not treated as OR', () =>
  assert.equal(
    applicability([cpe('2.14.1')], {
      configurations: [{ operator: 'AND', nodes: [{ operator: 'OR', cpeMatch: [m] }] }],
    }),
    'UNKNOWN',
  ));
test('negated node abstains', () =>
  assert.equal(
    applicability([cpe('2.14.1')], {
      configurations: [{ nodes: [{ operator: 'OR', negate: true, cpeMatch: [m] }] }],
    }),
    'UNKNOWN',
  ));
test('nonvulnerable prerequisite abstains', () =>
  assert.equal(applicability([cpe('2.14.1')], cve({ ...m, vulnerable: false })), 'UNKNOWN'));
test('unsupported qualifier abstains', () =>
  assert.equal(
    applicability(
      [cpe('2.14.1')],
      cve({ ...m, criteria: cpe('*').replace(/:\*$/, ':windows') }),
    ),
    'UNKNOWN',
  ));
test('transitive dependency and cycle terminates', () => {
  const a = [
    { id: 'a', dependsOn: ['c'] },
    { id: 'b', dependsOn: ['a'] },
    { id: 'c', dependsOn: ['b'] },
  ];
  assert.deepEqual(blastRadius(a, ['a']), {
    total: 3,
    indirect: 2,
    waves: [['a'], ['b'], ['c']],
  });
});
test('incomplete inventory cannot clear gate', async () =>
  assert.equal(
    (await run({ ...inv('2.17.1'), inventoryComplete: false }, ctx())).decision,
    'REVIEW',
  ));
test('no supported match not equivalent to PASS', async () =>
  assert.equal((await run(inv('2.17.1'), ctx())).decision, 'NO_KNOWN_MATCH'));
test('high criticality blocks even without KEV', async () =>
  assert.equal((await run(inv('2.14.1', 'high'), ctx())).decision, 'BLOCK'));
test('NVD missing CVE forces review', async () =>
  assert.equal(
    (await run(inv('2.17.1'), ctx({ vulnerabilities: [], totalResults: 0 }))).decision,
    'REVIEW',
  ));
test('wrong returned CVE forces review', async () =>
  assert.equal(
    (await run(inv('2.17.1'), ctx(response({ ...cve(), id: 'CVE-2020-9999' })))).decision,
    'REVIEW',
  ));
test('KEV truncated catalog unknown not negative', async () => {
  const r = await run(inv('2.17.1'), ctx(response(), { ...kev, count: 2 }));
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.knownExploited, null);
});
test('malformed KEV row unknown', async () =>
  assert.equal(
    (await run(inv('2.17.1'), ctx(response(), { ...kev, vulnerabilities: [null] }))).decision,
    'REVIEW',
  ));
test('fictional fallback does not clear patched asset', async () =>
  assert.equal((await run(inv('2.17.1'))).decision, 'REVIEW'));
test('unavailable other CVE cannot silently substitute demo', async () => {
  const r = await run({ cve: 'CVE-2025-9999' });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.knownExploited, null);
});
test('only exact fixed public endpoints receive public CVE id', async () => {
  const req = [];
  await run(
    { ...demoInput },
    {
      fetchJson: async (s, u, o) => {
        req.push([s, u, o]);
        return { data: s === 'nvd' ? response() : kev, provenance: { status: 'TEST SOURCE' } };
      },
    },
  );
  assert.deepEqual(
    req.map((x) => x[1]),
    [NVD_BASE + '?cveId=' + demoInput.cve, KEV_URL],
  );
  assert.ok(req.every((x) => x[2].ttlSeconds > 0));
  assert.ok(req.every((x) => !x[1].includes('service-a')));
});
test('canonical unavailable uses CISA official mirror before fixture', async () => {
  const urls = [];
  const r = await run(inv('2.17.1'), {
    fetchJson: async (s, u) => {
      urls.push(u);
      if (s === 'nvd') return { data: response(), provenance: { status: 'TEST SOURCE' } };
      if (u === KEV_URL) throw new Error('403');
      return { data: kev, provenance: { status: 'TEST SOURCE', url: u } };
    },
  });
  assert.equal(r.decision, 'NO_KNOWN_MATCH');
  assert.equal(urls.length, 3);
  assert.match(urls[2], /^https:\/\/raw\.githubusercontent\.com\/cisagov\/kev-data\//);
});
