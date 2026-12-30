import { makeDocument } from './facts.mjs';
import { utf8Span } from '../utf8/utf8.mjs';

// Separate grammar for the fictional lease, deliberately closed to additional clauses.
export async function notice(doc) {
  const current = await makeDocument(doc);
  if (doc.sha256 !== current.sha256) throw Error('stale source');
  const source = { id: doc.id, version: doc.version, digest: doc.sha256 };
  const match = /^🏡 Lease L1\nAmount 500 AUD\nNotice date (2026-12-(?:01|15))$/u.exec(doc.text);
  if (!match) return { source, value: 'UNKNOWN', disposition: 'HOLD' };
  const quote = match[1],
    start = doc.text.indexOf(quote);
  return {
    source,
    quote,
    value: quote,
    ...utf8Span(doc.text, { start, end: start + quote.length, text: quote }),
    disposition: 'HOLD',
  };
}
export async function supported(doc, fact) {
  const expected = await notice(doc);
  return expected.value !== 'UNKNOWN' && JSON.stringify(expected) === JSON.stringify(fact);
}
