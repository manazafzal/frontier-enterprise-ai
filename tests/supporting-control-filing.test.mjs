import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, run, DEFAULT_INPUT as p } from '../apps/filingverifier.mjs';
const accession = '0000320193-24-000001';
const fact = (value, extra = {}) => ({
  val: value,
  accn: accession,
  filed: '2024-11-01',
  form: '10-K',
  end: p.end,
  ...extra,
});
function issuer() {
  return {
    cik: 320193,
    entityName: 'Synthetic filing identity control',
    facts: {
      'us-gaap': {
        Assets: { units: { USD: [fact(100)] } },
        LiabilitiesAndStockholdersEquity: { units: { USD: [fact(100)] } },
        Liabilities: { units: { USD: [fact(25)] } },
        StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: {
          units: { USD: [fact(75)] },
        },
        GrossProfit: { units: { USD: [fact(30, { start: p.start })] } },
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: { USD: [fact(80, { start: p.start })] },
        },
        CostOfRevenue: { units: { USD: [fact(50, { start: p.start })] } },
      },
    },
  };
}
const claim = { claim: { tag: 'Assets', value: 100, accession } };
test('consistent accession-wide metadata allows exact claim match', () =>
  assert.equal(evaluate(issuer(), claim).details.claim.status, 'MATCH'));
test('same accession conflicting filing date withholds unrelated exact claim', () => {
  const x = issuer();
  x.facts['us-gaap'].Liabilities.units.USD[0].filed = '2024-12-01';
  const r = evaluate(x, claim);
  assert.equal(r.decision, 'ABSTAIN');
  assert.equal(r.details.claim.status, 'ABSTAIN');
});
test('same accession conflicting form withholds unrelated exact claim', () => {
  const x = issuer();
  x.facts['us-gaap'].Liabilities.units.USD[0].form = '10-K/A';
  assert.equal(evaluate(x, claim).details.claim.status, 'ABSTAIN');
});
test('same-tag filing metadata conflict contaminates whole accession', () => {
  const x = issuer();
  x.facts['us-gaap'].CostOfRevenue.units.USD.push(
    fact(50, { start: p.start, form: '10-K/A' }),
  );
  assert.equal(evaluate(x, claim).details.claim.status, 'ABSTAIN');
});
test('independent valid accession survives inconsistent earlier accession', () => {
  const x = issuer(),
    next = '0000320193-25-000002';
  x.facts['us-gaap'].Liabilities.units.USD[0].form = '10-K/A';
  for (const value of Object.values(x.facts['us-gaap']))
    value.units.USD.push({
      ...value.units.USD[0],
      accn: next,
      form: '10-K/A',
      filed: '2025-05-01',
    });
  const r = evaluate(x, { claim: { tag: 'Assets', value: 100, accession: next } });
  assert.equal(r.details.claim.status, 'MATCH');
  assert.equal(r.decision, 'ABSTAIN'); // earlier accession still disputed
});
test('bundled fictional amended filing retains monetary differences, REVIEW', async () => {
  const r = await run({ mode: 'fixture' });
  assert.equal(r.decision, 'REVIEW');
  assert.equal(r.metrics.ambiguous, 0);
});
