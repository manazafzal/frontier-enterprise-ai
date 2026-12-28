import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, run, DEFAULT_INPUT as base } from '../apps/filingverifier.mjs';
const a = '0000320193-24-000001',
  b = '0000320193-25-000002';
const f = (val, tag = 'Assets', over = {}) => ({
  val,
  end: base.end,
  filed: '2024-11-01',
  form: '10-K',
  accn: a,
  ...([
    'GrossProfit',
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'CostOfRevenue',
  ].includes(tag)
    ? { start: base.start }
    : {}),
  ...over,
});
const company = (tags = {}) => ({
  cik: 320193,
  entityName: 'Synthetic test only',
  facts: {
    'us-gaap': Object.fromEntries(
      Object.entries(tags).map(([tag, rows]) => [
        tag,
        { units: Array.isArray(rows) ? { USD: rows } : rows },
      ]),
    ),
  },
});
const balanced = () =>
  company({
    Assets: [f(100)],
    LiabilitiesAndStockholdersEquity: [f(100)],
    Liabilities: [f(25)],
    StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: [f(75)],
    GrossProfit: [f(30, 'GrossProfit')],
    RevenueFromContractWithCustomerExcludingAssessedTax: [
      f(80, 'RevenueFromContractWithCustomerExcludingAssessedTax'),
    ],
    CostOfRevenue: [f(50, 'CostOfRevenue')],
  });
test('fully matched same-accession three GAAP identities', () => {
  let r = evaluate(balanced());
  assert.equal(r.decision, 'PASS');
  assert.equal(r.metrics.matched, 3);
});
test('wrong period, duration, currency excluded', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.EUR = [f(999)];
  x.facts['us-gaap'].Assets.units.USD.push(
    f(999, 'Assets', { end: '2023-09-30' }),
    f(999, 'Assets', { start: base.start }),
  );
  assert.equal(evaluate(x).metrics.facts, 7);
});
test('same end but different fiscal duration excluded', () => {
  const x = balanced();
  x.facts['us-gaap'].GrossProfit.units.USD.push(
    f(999, 'GrossProfit', { start: '2024-07-01' }),
  );
  assert.equal(evaluate(x).metrics.reviewItems, 0);
});
test('no cross-accession arithmetic', () => {
  const x = balanced();
  x.facts['us-gaap'].Liabilities.units.USD[0].accn = b;
  assert.equal(evaluate(x).decision, 'ABSTAIN');
  assert.equal(evaluate(x).metrics.reviewItems, 0);
});
test('later amendment produces review not fraud', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(
    f(200, 'Assets', { accn: b, form: '10-K/A', filed: '2025-05-01' }),
  );
  const r = evaluate(x);
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.details.crossFilingChanges[0].amendment, true);
});
test('as-of date excludes future filings', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(f(200, 'Assets', { accn: b, filed: '2025-05-01' }));
  assert.equal(evaluate(x, { asOf: '2024-12-01' }).decision, 'PASS');
});
test('same accession inconsistent values abstain', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(f(200));
  assert.equal(evaluate(x).metrics.ambiguous, 1);
  assert.equal(evaluate(x).decision, 'ABSTAIN');
});
test('identical duplicates collapse', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(f(100));
  assert.equal(evaluate(x).metrics.facts, 7);
});
test('unsafe rounded JSON integers refused', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD[0].val = Number.MAX_SAFE_INTEGER + 1;
  assert.equal(evaluate(x).details.excluded.unsafe, 1);
});
test('integer strings exact beyond safe integer', () => {
  let x = company({
    Assets: [f('10000000000000000001')],
    LiabilitiesAndStockholdersEquity: [f('10000000000000000000')],
  });
  let r = evaluate(x);
  assert.equal(r.details.arithmeticChecks[0].difference, '1');
  assert.equal(r.decision, 'REVIEW');
});
test('explicit tolerance applies only to exact integer difference', () => {
  let x = balanced();
  x.facts['us-gaap'].Assets.units.USD[0].val = 101;
  assert.equal(evaluate(x, { tolerance: 1 }).decision, 'PASS');
  assert.equal(evaluate(x).decision, 'REVIEW');
});
test('claim scale normalization and exact accession', () => {
  let x = balanced();
  x.facts['us-gaap'].Assets.units.USD[0].val = 100000000;
  let r = evaluate(x, {
    claim: { tag: 'Assets', value: 100, scale: 'million', accession: a },
  });
  assert.equal(r.details.claim.status, 'MATCH');
});
test('claim without accession refuses competing disclosures', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(f(200, 'Assets', { accn: b, filed: '2025-05-01' }));
  assert.equal(
    evaluate(x, { claim: { tag: 'Assets', value: 100 } }).details.claim.status,
    'ABSTAIN',
  );
});
test('ordinary equity is not substitute for total equity', () => {
  const x = balanced();
  x.facts['us-gaap'].StockholdersEquity =
    x.facts['us-gaap'].StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest;
  delete x.facts['us-gaap']
    .StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest;
  assert.equal(evaluate(x).details.arithmeticChecks[1].status, 'ABSTAIN');
});
test('CIK and date URL injection denied', async () => {
  await assert.rejects(run({ cik: '../../../foo' }));
  assert.throws(() => evaluate(balanced(), { end: '2024-02-30' }));
});
test('issuer mismatch refuses evidence', () => {
  assert.throws(() => evaluate({ ...balanced(), cik: 100 }));
});
test('fixture identity visibly fictional', async () => {
  const r = await run({ mode: 'fixture' });
  assert.equal(r.provenance.status, 'BUNDLED FIXTURE');
  assert.match(r.details.issuer, /Fictional/);
  assert.equal(r.decision, 'REVIEW');
});
test('adapter receives exactly bounded SEC URL and provenance retained', async () => {
  const r = await run(
    {},
    {
      fetchJson: async (source, url, opts) => {
        assert.equal(source, 'SEC_EDGAR');
        assert.equal(url, 'https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json');
        assert.equal(opts.ttlSeconds, 86400);
        return { data: balanced(), provenance: { status: 'LIVE API' } };
      },
    },
  );
  assert.equal(r.provenance.status, 'LIVE API');
});
test('network failure never fabricates live result', async () => {
  const r = await run(
    {},
    {
      fetchJson: async () => {
        throw Error('429');
      },
    },
  );
  assert.equal(r.decision, 'ABSTAIN');
  assert.equal(r.provenance.status, 'UNAVAILABLE');
});
test('invalid forms excluded', () => {
  const x = balanced();
  x.facts['us-gaap'].Assets.units.USD.push(f(999, 'Assets', { form: '8-K' }));
  assert.equal(evaluate(x).details.excluded.invalid, 1);
});
test('alternative explicit goods and services cost tag', () => {
  const x = balanced();
  x.facts['us-gaap'].CostOfGoodsAndServicesSold = x.facts['us-gaap'].CostOfRevenue;
  delete x.facts['us-gaap'].CostOfRevenue;
  assert.equal(evaluate(x).details.arithmeticChecks[2].status, 'MATCH');
});
test('conflicting cost concepts abstain rather than infer', () => {
  const x = balanced();
  x.facts['us-gaap'].CostOfGoodsAndServicesSold = { units: { USD: [f(51, 'CostOfRevenue')] } };
  assert.equal(evaluate(x).details.arithmeticChecks[2].status, 'ABSTAIN');
});
