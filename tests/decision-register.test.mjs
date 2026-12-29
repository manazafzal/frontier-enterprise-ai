import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, CLAIMS, SOURCES, classify } from '../web/decision-register/register.mjs';
import { reviewHoldReason } from '../web/decision-register/review-hold.mjs';
test('six fictional scenarios produce the intended disclosure classification', () => {
  const expected = [
    'DISCLOSURE_REVIEW', 'DISCLOSURE_REVIEW', 'NOT_TRIGGERED',
    'DISCLOSURE_REVIEW', 'NOT_TRIGGERED', 'HOLD',
  ];
  assert.deepEqual(CASES.map((c) => classify(c.id).status), expected);
});
test('sole versus substantially and directly related populate different disclosure fields', () => {
  const sole = classify('individual-lease').policy;
  const assisted = classify('vendor-lease').policy;
  assert.ok(sole.solelyComputerMade.includes('tenancy'));
  assert.equal(sole.materiallyInformed, 'Not established by this scenario');
  assert.equal(assisted.solelyComputerMade, 'Not established by this scenario');
  assert.ok(assisted.materiallyInformed.includes('lease'));
});
test('human review cannot automatically defeat substantial program involvement', () => {
  assert.equal(classify('aml-broker').status, 'DISCLOSURE_REVIEW');
  assert.equal(classify('aml-broker', { role: 'clerical' }).status, 'NOT_TRIGGERED');
  assert.equal(classify('aml-broker', { role: 'unknown' }).status, 'HOLD');
});
test('coverage, personal information, significant effect, arranged use and date are mandatory', () => {
  for (const key of ['appEntity', 'personal', 'significant', 'arranged']) {
    assert.equal(classify('individual-lease', { [key]: 'no' }).status, 'NOT_TRIGGERED');
    assert.equal(classify('individual-lease', { [key]: 'unknown' }).status, 'HOLD');
  }
  assert.equal(classify('individual-lease', { date: 'before' }).status, 'NOT_TRIGGERED');
  assert.equal(classify('individual-lease', { date: 'unknown' }).status, 'HOLD');
});
test('unknown and negative conditions deny drafting and never approve action', () => {
  for (const role of ['clerical', 'unknown']) {
    const result = classify('individual-lease', { role });
    assert.deepEqual(result.policy.personalInformation, []);
    assert.equal(result.policy.status, 'DRAFT — HUMAN REVIEW REQUIRED');
    assert.equal(result.disclosureOnly, true);
  }
});
test('modified role and company scope do not fabricate kinds of personal information', () => {
  const result = classify('company-lease', { personal: 'yes', significant: 'yes', role: 'substantial' });
  assert.equal(result.status, 'DISCLOSURE_REVIEW');
  assert.ok(result.policy.personalInformation[0].includes('confirmed'));
  assert.ok(result.policy.materiallyInformed.includes('Changed program role'));
});
test('AML is a separate designated-service contextual classification', () => {
  assert.equal(CASES.filter((c) => c.amlCase).length, 1);
  assert.match(CASES.find((c) => c.amlCase).aml, /1 July 2026/);
  assert.match(CLAIMS.find((c) => c.id === 'leasing').rationale, /30 years or less/);
});
test('claim verifier uses explicit official sources and uncertainty', () => {
  assert.equal(CLAIMS.find((c) => c.id === 'entity').verdict, 'REVIEW');
  assert.equal(CLAIMS.find((c) => c.id === 'human').verdict, 'CONTRADICTED');
  for (const c of CLAIMS) for (const source of c.sources) assert.ok(SOURCES[source].url.startsWith('https://'));
});
test('invalid case and injected or malformed assumption fail closed', () => {
  assert.throws(() => classify('actual-person'));
  assert.throws(() => classify('aml-broker', { personal: true }));
  assert.throws(() => classify('aml-broker', { approval: 'allow' }));
});

test('all 5832 fictional scope combinations retain conservative review hold separately', () => {
  const tri = ['yes', 'no', 'unknown'];
  let checked = 0, holds = 0;
  for (const c of CASES) {
    for (const date of ['current', 'before', 'unknown']) {
      for (const appEntity of tri) {
        for (const arranged of tri) {
          for (const personal of tri) {
            for (const significant of tri) {
              for (const role of ['sole', 'substantial', 'clerical', 'unknown']) {
                const facts = { date, appEntity, arranged, personal, significant, role };
                const outside = date === 'before' || role === 'clerical' ||
                  [appEntity, arranged, personal, significant].includes('no');
                const unknown = Object.values(facts).includes('unknown');
                const expected = outside ? 'NOT_TRIGGERED' : unknown ? 'HOLD' : 'DISCLOSURE_REVIEW';
                const unconfirmedDraft = role !== c.assumptions.role ||
                  (personal === 'yes' && c.assumptions.personal !== 'yes');
                const expectedHold = unknown || (expected === 'DISCLOSURE_REVIEW' && unconfirmedDraft);
                const actual = classify(c.id, facts);
                const hold = reviewHoldReason(c.id, facts, actual);
                assert.equal(actual.status, expected);
                assert.equal(Boolean(hold), expectedHold);
                checked++;
                holds += Number(Boolean(hold));
              }
            }
          }
        }
      }
    }
  }
  assert.equal(checked, 5832);
  assert.equal(holds, 5265);
});
