import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../apps/filingverifier.mjs';
import { fixture, estimateATE, estimateDiD, run as causal } from '../apps/causalguard.mjs';
import { run as ledger } from '../apps/ledgertrace.mjs';
import { run as grid } from '../apps/gridshift-live.mjs';

// Preserve the thirteen original remediation-contract checks as individually reported regressions.
// All data are fictional, and all feed adapters are replaced by local counting doubles.
const accession = '0000320193-24-000001';
const later = '0000320193-25-000002';
const facts = {
  Assets: 100,
  LiabilitiesAndStockholdersEquity: 100,
  Liabilities: 25,
  StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest: 75,
  GrossProfit: 30,
  RevenueFromContractWithCustomerExcludingAssessedTax: 80,
  CostOfRevenue: 50,
};
function example() {
  const entries = Object.entries(facts).map(([tag, val], i) => [
    tag,
    {
      units: {
        USD: [{
          val,
          accn: accession,
          filed: '2024-11-01',
          form: '10-K',
          end: '2024-09-28',
          ...(i >= 4 ? { start: '2023-10-01' } : {}),
        }],
      },
    },
  ]);
  return { cik: 320193, entityName: 'Synthetic example', facts: { 'us-gaap': Object.fromEntries(entries) } };
}

test('T06 clean filing passes', () => {
  assert.equal(evaluate(example()).decision, 'PASS');
});
test('T06 earlier dispute remains despite later matching claim', () => {
  const disputed = example();
  const tags = disputed.facts['us-gaap'];
  tags.Liabilities.units.USD[0].form = '10-K/A';
  for (const t of Object.values(tags)) {
    t.units.USD.push({
      ...t.units.USD[0], accn: later, form: '10-K/A', filed: '2025-05-01',
    });
  }
  const result = evaluate(disputed, { claim: { tag: 'Assets', value: 100, accession: later } });
  assert.equal(result.decision, 'ABSTAIN');
  assert.equal(result.details.claim.status, 'MATCH');
});
test('T06 incomplete scope does not pass whole filing', () => {
  const partial = example();
  for (const key of Object.keys(facts).slice(2)) delete partial.facts['us-gaap'][key];
  const result = evaluate(partial);
  assert.equal(result.metrics.matched, 1);
  assert.notEqual(result.decision, 'PASS');
});
test('T06 missing requested claim cannot receive full pass', () => {
  const result = evaluate(example(), { claim: { tag: 'NetIncomeLoss', value: 20 } });
  assert.notEqual(result.decision, 'PASS');
  assert.equal(result.details.claim.status, 'ABSTAIN');
});
test('T06 mismatch remains a review', () => {
  const conflict = example();
  conflict.facts['us-gaap'].Assets.units.USD[0].val = 101;
  assert.equal(evaluate(conflict).decision, 'REVIEW');
});
for (const opt of [{ minCell: 21 }, { minPropensity: 0.25 }, { maxBalance: -0.1 }]) {
  test('T07 entry point applies ' + Object.keys(opt)[0], async () => {
    const rows = fixture();
    const helper = estimateATE(rows, opt);
    const actual = await causal({ rows, ...opt });
    assert.equal(helper.decision, 'REFUSE');
    assert.equal(actual.decision, helper.decision);
  });
}
test('T07 entry point applies preTrendTolerance', async () => {
  const panel = Array.from({ length: 40 }, (_, i) => ({
    id: String(i),
    treatment: Number(i < 20),
    pre2: 10,
    pre1: i < 20 ? 11.5 : 11,
    post: 13,
  }));
  const options = { preTrendTolerance: 0.1 };
  const helper = estimateDiD(panel, options);
  const result = await causal({ method: 'did', rows: panel, ...options });
  assert.equal(helper.decision, 'REFUSE');
  assert.equal(result.decision, helper.decision);
});
test('T09 supplied invoice without events never falls back to a bundled fixture', async () => {
  const result = await ledger({ invoices: [{ accountId: 'EXAMPLE', totalCents: 50 }] });
  assert.equal(result.decision, 'BLOCK');
  assert.notEqual(result.details?.provenance, 'BUNDLED FIXTURE');
});
for (const [run, name, input] of [
  [causal, 'T07 null', null], [grid, 'T10 null', null], [grid, 'T10 array', []],
]) {
  test(name + ' rejects invalid input before any data-source request', async () => {
    let calls = 0;
    const result = await run(input, {
      fetchJson: async () => {
        calls++;
        throw Error('Offline test');
      },
    });
    const verdict = result?.details?.code ?? result?.decision;
    assert.equal(calls, 0);
    assert.ok(['REFUSE', 'VALIDATION_FAILED', 'INVALID_INPUT'].includes(verdict));
  });
}
