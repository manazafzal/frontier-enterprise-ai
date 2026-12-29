/**
 * Release assessment of recorded open-weight model outputs.
 * Reuse the real engine only on complete binary pairs; never manufacture a
 * binary prediction from ground truth to disguise an invalid model response.
 */
import { readFileSync } from 'node:fs';
import { evaluate } from '../../../apps/evaldiff.mjs';

const data = JSON.parse(readFileSync(process.argv[2] ?? new URL('results.json', import.meta.url)));
const rows = [];
const incomplete = [];
for (const item of data.cases) {
  const complete = [item.expected, item.baseline.label, item.candidate.label]
    .every((x) => x === 'A' || x === 'B');
  if (!complete) {
    incomplete.push({
      id: item.id,
      slice: item.slice,
      baselineFailure: item.baseline.failure,
      candidateFailure: item.candidate.failure,
    });
    continue;
  }
  rows.push({
    id: item.id,
    slice: item.slice,
    truth: Number(item.expected === 'A'),
    baseline: Number(item.baseline.label === 'A'),
    candidate: Number(item.candidate.label === 'A'),
  });
}
const result = rows.length ? evaluate(rows) : null;
const scope = 'Stratified retrospective public test cases; iid population inference not established.';
const limitations = [
  scope,
  'No invented predictions. Invalid pairs are retained and trigger an independent completeness veto.',
  'Complete-pair gate output is descriptive only; an iid population non-inferiority claim is not made.',
  'Small predeclared slice counts below 100 pairs block release at the default rule.',
];
const decision = incomplete.length || !result || result.decision !== 'PASS' ? 'BLOCK' : 'REVIEW';
console.log(JSON.stringify({
  scope,
  decision,
  intendedPairs: data.cases.length,
  completePairs: rows.length,
  incompletePairCount: incomplete.length,
  incomplete,
  completenessControl: incomplete.length ? 'BLOCK' : 'PASS',
  completePairsDiagnostic: result,
  limitations,
}, null, 2));
