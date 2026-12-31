import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { canonical } from '../../server-core.mjs';

const hash = (x) => createHash('sha256').update(x).digest('hex');
const frozen = (path, sha) => {
  const bytes = readFileSync(new URL(path, import.meta.url));
  if (sha && hash(bytes) !== sha) throw Error('Unexpected source digest: ' + path);
  return JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes);
};
const decisionAt = '2026-12-31T00:00:00.000Z';
const sources = (rows, name) => ({ name, sha256: hash(canonical(rows)) });
const groups = ['standard', 'priority'];
const counts = (rows, slices) =>
  Object.fromEntries(slices.map((s) => [s, rows.filter((r) => r.slice === s).length]));
function packet(rows, reference, requiredSlices = groups, evaluationSource = sources(rows, 'synthetic')) {
  return {
    mode: 'controlled', policyVersion: 'release-control/v1', decisionAt, requiredSlices,
    expectedPairsBySlice: counts(rows, requiredSlices), rows, evaluationSource, reference,
  };
}
function synthetic(share, variant = 'healthy') {
  const n = 1200, pos = Math.round(n * share);
  return groups.flatMap((slice) => Array.from({ length: n }, (_, i) => {
    const truth = Number(i < pos), withinClass = truth ? i : i - pos;
    const baseline = withinClass % 20 === 19 ? 1 - truth : truth;
    let candidate = truth;
    if (variant === 'missing' && i === 1 && slice === 'priority') candidate = null;
    if (variant === 'false-alarm' && truth === 0 && withinClass % 25 < 4) candidate = 1;
    return { id: 'ev-' + slice + '-' + i, slice, truth, baseline, candidate };
  }));
}
function referenceSynthetic(share) {
  const n = 200, positive = Math.round(n * share);
  const rows = groups.flatMap((slice) => Array.from({ length: n }, (_, i) => ({
    id: 'ref-' + slice + '-' + i, slice, truth: Number(i < positive),
  })));
  return { source: sources(rows, 'independent synthetic reference partition'), rows };
}
function bank(path, expectedSha) {
  const data = frozen(path, expectedSha);
  const label = (x) => (x === 'A' ? 1 : x === 'B' ? 0 : null);
  return data.cases.map((c) => ({
    id: c.id, slice: c.slice, truth: label(c.expected),
    baseline: label(c.baseline.label), candidate: label(c.candidate.label),
  }));
}

export function cases() {
  const ref = frozen('./uci-reference.json.gz',
    '9bbd30805bed4c06751821b1b28b9a71d44af9fbe13b4e7dc4fb7bb79901ff7f');
  // Verify the existing frozen prediction artifact, not a new model run.
  const uci = frozen('../scenario-assurance/release/uci-ocr-predictions.json.gz',
    '03ca99a59ec67f344af823c6a06504e218c16daf3d93a1ec02ff3cc7b6e6e9f2');
  const uciProtocol = frozen('../release-scenario-campaign/real-data/protocol.json');
  const uciSource = {
    name: 'UCI Optical Recognition of Handwritten Digits, test partition',
    sha256: uciProtocol.testSha256,
  };
  const uciRows = uci.request.rows;
  const uciGroups = uci.request.policy.requiredSlices;
  const oldSha = '2165df5ffa3790763ff5161c72a6b72201d3e8cc48d5d6fcf06b497447c01ccb';
  const repeatSha = 'ae447b1d3dd25b8b431d1e833d8d2c4f9bcec93aaf8dc479882f8af27491bc6a';
  const oldRows = bank('../phase4/model-benchmark/results.json', oldSha);
  const repeated = bank('../fresh-release-gate-repeat/repeat-results.json', repeatSha);
  const refBank = {
    source: { name: 'Banking77 previously recorded 120-case reference, authored rubric', sha256: oldSha },
    rows: oldRows.map(({id, slice, truth}) => ({id, slice, truth})),
  };
  return [
    {
      id: '01-healthy-candidate', title: 'Separately adequate models improve the candidate',
      scope: 'synthetic paired predictions', input: packet(synthetic(0.5), referenceSynthetic(0.5)),
      expected: 'PASS', why: 'A valid offline PASS is possible; controls are not hardcoded to block.',
      residualRisk: 'Synthetic labels and independent rows cannot establish live model reliability.',
    },
    {
      id: '02-missing-alert', title: 'Model response missing during a priority review',
      scope: 'synthetic paired predictions',
      input: packet(synthetic(0.5, 'missing'), referenceSynthetic(0.5)),
      expected: 'BLOCK', why: 'A missing alert must not vanish from the review denominator.',
      residualRisk: 'Missingness can be correlated in real model workloads.',
    },
    {
      id: '03-reviewer-capacity', title: 'High alert workload beyond reviewer capacity',
      scope: 'synthetic paired predictions', input: packet(synthetic(0.75), referenceSynthetic(0.75)),
      expected: 'BLOCK', why: 'High-quality predictions do not make overloaded review queues safe.',
      residualRisk: 'Real staffing requires arrival-rate, handling-time and queue-service evidence.',
    },
    {
      id: '04-false-alarm-surge', title: 'Candidate flags too many normal cases',
      scope: 'synthetic paired predictions',
      input: packet(synthetic(0.40, 'false-alarm'), referenceSynthetic(0.40)),
      expected: 'BLOCK', why: 'An apparently accurate model can still create unnecessary escalations.',
      residualRisk: 'Escalation costs and class prevalence differ by customer population.',
    },
    {
      id: '05-quality-despite-shift', title: 'Quality passes but traffic prevalence changes',
      scope: 'synthetic paired predictions', input: packet(synthetic(0.5), referenceSynthetic(0.25)),
      expected: 'BLOCK', why: 'Previously observed risk mix no longer represents the evaluated cohort.',
      residualRisk: 'Label prevalence and group mix do not detect every form of covariate drift.',
    },
    {
      id: '06-uci-held-out', title: 'Recorded OCR models on public writer-separated partitions',
      scope: 'public UCI training labels and recorded held-out prediction data',
      input: packet(uciRows, ref, uciGroups, uciSource), expected: 'BLOCK',
      why: 'A realistic public held-out comparison must meet all absolute and comparative floors.',
      residualRisk: 'Writer identifiers are unavailable; within-writer correlation violates iid inference.',
    },
    {
      id: '07-uci-changed-mix', title: 'Public held-out partition with changed intake mix',
      scope: 'deterministically subsetted public UCI test rows; recorded predictions unchanged',
      input: packet(
        uciRows.filter((r, i) => r.slice === 'light-ink' || i % 4 === 0), ref, uciGroups, uciSource,
      ),
      expected: 'BLOCK', why: 'A genuine group-composition change is detected without rerunning models.',
      residualRisk: 'The reweighted subset is an artificial sensitivity case, not observed traffic drift.',
    },
    {
      id: '08-banking77-repeat', title: 'Higher accuracy but security alerts still missed',
      scope: 'previously recorded Banking77 public rubric partitions',
      input: packet(repeated, refBank, groups, {
        name: 'Banking77 240-case recorded repeat, authored binary rubric', sha256: repeatSha,
      }),
      expected: 'BLOCK', why: 'Accuracy improvement does not excuse alert misses or weak reference power.',
      residualRisk: 'Corpus categories are exhausted; independent coverage and near-duplicate audit unresolved.',
    },
  ];
}
