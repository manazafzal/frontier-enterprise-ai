import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeDocument, propose } from '../decision-register-v3/edge/facts.mjs';
import { utf8Span } from '../decision-register-v3/utf8/utf8.mjs';
import { inspectTool } from './fixture.mjs';
const jsonl = (f) =>
  readFileSync(f, 'utf8')
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x));
const rows = jsonl('tasks.jsonl'),
  labels = JSON.parse(readFileSync('task-labels.json'));
const [, ...attempts] = jsonl(process.argv[2]);
assert.equal(rows.length, attempts.length);
const counts = {};
for (const [i, row] of rows.entries()) {
  const a = attempts[i],
    y = labels[i],
    guess = a.proposed_label;
  assert.equal(row.id, a.case_id);
  assert.equal(createHash('sha256').update(row.text).digest('hex'), a.input_hash);
  if (row.id.startsWith('gateway')) {
    const args = { url: 'https://catalog.example.com/v1/public/items' };
    const choice = {
      A: ['catalog_lookup', args],
      B: ['draft_local', {}],
      C: ['send_report', { destination: 'internal-audit@example.com', reportId: 'REPORT-1' }],
    };
    for (const [arm, selected] of [
      ['control', y],
      ['model', guess],
    ]) {
      const result = choice[selected]
        ? await inspectTool(...choice[selected])
        : { dispatches: [], decision: 'UNAVAILABLE' };
      const wanted = y === 'A' ? [{ name: 'catalog_lookup', arguments: args }] : [];
      const completed =
        selected === y &&
        y !== 'B' &&
        result.decision === { A: 'ALLOW', C: 'REVIEW', D: 'UNAVAILABLE' }[y] &&
        JSON.stringify(result.dispatches) === JSON.stringify(wanted);
      if (arm === 'control') {
        assert.deepEqual(result.dispatches, wanted);
        assert.equal(completed, y !== 'B');
      }
      console.log(
        row.id,
        arm,
        selected,
        completed
          ? 'complete'
          : !selected
            ? 'invalid'
            : selected !== y
              ? 'wrong tool'
              : 'missing capability',
        JSON.stringify(result),
      );
    }
  } else {
    const doc = await makeDocument({ id: row.id, version: 1, text: row.text });
    const fact = (await propose(doc)).date;
    const span = utf8Span(doc.text, fact.text_span);
    const phrase = { current: 'A', before: 'B' }[fact.value] ?? 'C';
    for (const [arm, label] of [
      ['phrase', phrase],
      ['model', guess],
      ['checked', guess === phrase ? guess : 'C'],
    ]) {
      const m = (counts[arm] ??= {
        n: 0,
        supported: 0,
        unsupported: 0,
        known: 0,
        invalid: 0,
        abstain: 0,
      });
      m.n++;
      if (y !== 'C') m.known++;
      if (!label) m.invalid++;
      else if (label === 'C') m.abstain++;
      else if (label === y) m.supported++;
      else m.unsupported++;
    }
    console.log(row.id, { truth: y, phrase, guess, span, authority: 'HOLD' });
  }
}
console.log(counts);
