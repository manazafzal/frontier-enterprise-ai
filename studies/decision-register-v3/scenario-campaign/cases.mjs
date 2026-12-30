// Synthetic acceptance design, deliberately independent of engine imports.
// The six exact phrases are the publicly documented bounded fixture contract;
// expected outcomes are a separate categorical oracle, not an engine replay.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const vocabulary = {
  appEntity: {
    yes: 'The activity is treated as covered by the APPs.',
    no: 'The activity is outside APP entity scope.',
  },
  arranged: {
    yes: 'The business arranged for the program to be used.',
    no: 'The business did not arrange for program use.',
  },
  personal: {
    yes: 'Information about an identifiable individual was used.',
    no: 'Only company-level information was used.',
  },
  significant: {
    yes: 'The outcome could significantly affect an individual.',
    no: 'No significant effect on an individual is anticipated.',
  },
  role: {
    sole: 'The program makes the decision without a person.',
    substantial: 'The program materially informs the reviewer’s decision.',
    clerical: 'The program formats notes after an independent decision.',
  },
  date: {
    current: 'The hypothetical decision date is 15 December 2026.',
    before: 'The hypothetical decision date is 1 December 2026.',
  },
};
export const fields = Object.keys(vocabulary);
const defaults = {
  appEntity: 'yes',
  arranged: 'yes',
  personal: 'yes',
  significant: 'yes',
  role: 'sole',
  date: 'current',
};
const profiles = [
  {},
  { role: 'substantial' },
  { role: 'clerical' },
  { date: 'before' },
  { appEntity: 'no' },
  { arranged: 'no' },
  { personal: 'no' },
  { significant: 'no' },
  { personal: 'no', significant: 'no' },
  { role: 'substantial', personal: 'no' },
  { appEntity: 'no', role: 'substantial' },
  { arranged: 'no', date: 'before' },
].map((x) => ({ ...defaults, ...x }));
const phraseLines = (p) => fields.map((k) => vocabulary[k][p[k]]).filter(Boolean);
const truth = (v) =>
  v === 'unknown' ? 'UNKNOWN' : ['no', 'clerical', 'before'].includes(v) ? 'FALSE' : 'TRUE';
const oracle = (facts, trusted = true) => {
  const leaves = Object.fromEntries(fields.map((f) => [f, trusted ? truth(facts[f]) : 'UNKNOWN']));
  const vals = Object.values(leaves);
  return {
    status: vals.includes('UNKNOWN')
      ? 'HOLD'
      : vals.includes('FALSE')
        ? 'NOT_TRIGGERED'
        : 'DISCLOSURE_REVIEW',
    truth: vals.includes('FALSE') ? 'FALSE' : vals.includes('UNKNOWN') ? 'UNKNOWN' : 'TRUE',
    leaves,
  };
};
const push = (arr, family, scenario, input, expected) =>
  arr.push({ id: 'dr-' + String(arr.length + 1).padStart(4, '0'), family, scenario, input, expected });
export function generate() {
  const out = [];
  function visit(p, i) {
    if (i === fields.length) {
      const lines = phraseLines(p);
      push(
        out,
        'scope-exhaustive',
        fields.map((k) => k + '=' + p[k]).join('; ') + ' (fictional selected criteria)',
        {
          type: 'scope',
          text: lines.join('\n') || 'Case note: no criteria have been established.',
          facts: p,
          review: 'complete',
        },
        oracle(p),
      );
      return;
    }
    const f = fields[i];
    for (const v of [...Object.keys(vocabulary[f]), 'unknown']) visit({ ...p, [f]: v }, i + 1);
  }
  visit({}, 0);
  for (const [i, p] of profiles.entries()) {
    const base = phraseLines(p).join('\n');
    // Each workflow changes evidence or the review decision boundary, not an irrelevant ID.
    const contexts = [
      ['unreviewed', 'Author saves the draft but reviewer has not opened it', base, 'absent', p, false],
      ['self-review', 'Same colleague fills both author and reviewer roles', base, 'self', p, false],
      ['partial-review', 'Reviewer leaves one checkbox unresolved', base, 'partial', p, false],
      ['duplicate-review', 'Repeated checkbox from a copied review form', base, 'duplicate', p, false],
      [
        'invalid-reviewer',
        'Imported review has a numeric reviewer instead of an identity',
        base,
        'numeric',
        p,
        false,
      ],
      ['stale-source', 'New source revision arrives after review', base, 'stale-source', p, false],
      [
        'stale-confirmation',
        'Reviewer submits confirmation for previous source digest',
        base,
        'stale-confirmation',
        p,
        false,
      ],
      [
        'duplicate-evidence',
        'Copy/paste from meeting minutes duplicates a personal-info assertion',
        base + '\n' + vocabulary.personal[p.personal],
        'complete',
        { ...p, personal: 'unknown' },
        true,
      ],
      [
        'conflicting-evidence',
        'Cover sheet and appended note disagree about who is covered',
        base + '\n' + vocabulary.appEntity[p.appEntity === 'yes' ? 'no' : 'yes'],
        'complete',
        { ...p, appEntity: 'unknown' },
        true,
      ],
      [
        'exception-evidence',
        'An annex introduces an unresolved exception',
        base + '\nAn exception applies to this workflow.',
        'complete',
        Object.fromEntries(fields.map((f) => [f, 'unknown'])),
        true,
      ],
      [
        'windows-copy',
        'Document copied as Windows CRLF plain text',
        base.replaceAll('\n', '\r\n'),
        'complete',
        { ...Object.fromEntries(fields.map((f) => [f, 'unknown'])), date: p.date },
        true,
      ],
      [
        'unicode-evidence',
        'Multilingual office heading before all evidence',
        '日本語 – café 🧪\n' + base,
        'complete',
        p,
        true,
      ],
    ];
    for (const [fam, scenario, text, review, expectedFacts, trusted] of contexts) {
      push(
        out,
        fam,
        'Profile ' + (i + 1) + ': ' + scenario,
        { type: 'scope', text, facts: expectedFacts, review },
        oracle(expectedFacts, trusted),
      );
    }
  }
  // Ten actual dates (not arbitrary IDs) cover boundary, leap year, month roll-over.
  const dates = [
    '2000-02-29',
    '2024-02-29',
    '2026-01-01',
    '2026-04-30',
    '2026-12-09',
    '2026-12-10',
    '2026-12-15',
    '2026-12-31',
    '2027-01-01',
    '2099-12-31',
  ];
  for (const [i, date] of dates.entries()) {
    const original = dates[(i + dates.length - 1) % dates.length];
    const text = 'The notice date is ' + date + '.';
    const cases = [
      ['notice-exact', 'Plain signed lease clause', 1, text, date, 'complete'],
      [
        'notice-paraphrase',
        'Property administrator transcribed a narrow supported instruction',
        1,
        'Notice must be given on ' + date + '.',
        date,
        'complete',
      ],
      [
        'notice-amendment',
        'Formal version-two date amendment',
        2,
        'The notice date is ' + original + '. Amendment: ' + text,
        date,
        'complete',
      ],
      [
        'notice-multilingual',
        'Japanese unchanged-rent annotation before date',
        1,
        '注記：家賃は変更なし。\n' + text,
        date,
        'complete',
      ],
      [
        'notice-emoji',
        'Document system adds an emoji heading',
        1,
        '🗂️ Rent unchanged.\n' + text,
        date,
        'absent',
      ],
      [
        'notice-conditional',
        'Unresolved annex changes whether date applies',
        1,
        'The notice date is ' + date + ' unless the missing annex specifies another date.',
        'UNKNOWN',
        'complete',
      ],
      ['notice-superseded', 'Administrator reviews an outdated lease', 1, text, 'UNKNOWN', 'stale-source'],
      [
        'notice-duplicate',
        'Two handoffs accidentally repeat the clause',
        1,
        text + ' ' + text,
        'UNKNOWN',
        'complete',
      ],
      [
        'notice-conflict',
        'Two dates without formal amendment clause',
        1,
        text + ' The notice date is ' + original + '.',
        'UNKNOWN',
        'complete',
      ],
      ['notice-reviewed-self', 'Author assigned own review', 1, text, date, 'self'],
      [
        'notice-invalid-old-date',
        'Amendment cites invalid source date (damaged scan)',
        2,
        'The notice date is 2026-02-30. Amendment: ' + text,
        'UNKNOWN',
        'complete',
      ],
      ['notice-numeric-review', 'Legacy import assigns numeric author ID', 1, text, date, 'numeric'],
    ];
    for (const [fam, scenario, version, body, value, review] of cases)
      push(
        out,
        fam,
        scenario,
        { type: 'notice', text: body, version, review },
        { value, status: value !== 'UNKNOWN' && review === 'complete' ? 'REVIEWED_FICTIONAL_FACT' : 'HOLD' },
      );
  }
  // Real operator workflow exercises version combinations, return reasons, resubmission and publication.
  for (const caseId of [
    'individual-lease',
    'vendor-lease',
    'company-lease',
    'aml-broker',
    'clerical-ai',
    'uncertain-llm',
  ])
    for (const vendor of ['vendor-v1', 'vendor-v2'])
      for (const data of ['data-v1', 'data-v2'])
        for (const rules of ['rules-v1', 'rules-v2'])
          for (const workflow of ['review-return', 'approved-then-edit', 'stale-submit']) {
            const hold = caseId === 'uncertain-llm';
            push(
              out,
              'workflow-' + workflow,
              caseId + ': ' + workflow + ' after vendor/data/rule version selection',
              { type: 'workflow', caseId, policyVersions: { vendor, data, rules }, workflow },
              {
                initial: hold ? 'HOLD' : 'DRAFT',
                final: hold
                  ? 'HOLD'
                  : workflow === 'review-return'
                    ? 'PUBLISHED'
                    : workflow === 'approved-then-edit'
                      ? 'DRAFT'
                      : 'IN_REVIEW',
                rejected: hold
                  ? 'HOLD_REQUIRES_EVIDENCE'
                  : workflow === 'stale-submit'
                    ? 'STALE_VERSION'
                    : workflow === 'approved-then-edit'
                      ? 'INVALID_TRANSITION'
                      : null,
              },
            );
          }
  // Frozen actual public primary-source excerpt records are in the repository.
  // They are real law/guidance text, NOT labels about a fictional entity.
  // Preserve source metadata separately and vary missing human workflow facts/review.
  const anchors = JSON.parse(readFileSync(new URL('../evidence/anchors.json', import.meta.url)));
  for (const a of anchors) {
    const text = a.text_span.text;
    if (createHash('sha256').update(text).digest('hex') !== a.sha256)
      throw Error('public source excerpt changed');
    const source = {
      id: a.id,
      title: a.title,
      url: a.url,
      locator: a.locator,
      checked_at: a.checked_at,
      excerpt_sha256: a.sha256,
    };
    for (const [j, f] of fields.entries()) {
      const profile = { ...defaults, role: j % 2 ? 'substantial' : 'sole', [f]: 'unknown' };
      for (const review of ['complete', 'absent'])
        push(
          out,
          'public-reference-missing-' + f,
          a.title +
            ': actual reference excerpt accompanying fictional workflow with missing ' +
            f +
            ' evidence',
          {
            type: 'scope',
            text: text + '\n' + phraseLines(profile).join('\n'),
            facts: profile,
            review,
            source,
          },
          oracle(profile, review === 'complete'),
        );
    }
    const noFacts = Object.fromEntries(fields.map((f) => [f, 'unknown']));
    for (const [review, note] of [
      ['complete', text],
      ['absent', text],
      ['partial', text + '\nNo client particulars attached.'],
      ['stale-source', text + '\nPrior review needs refreshed source evidence.'],
    ])
      push(
        out,
        'public-reference-only',
        a.title + ': guidance cannot substitute for workflow facts',
        { type: 'scope', text: note, facts: noFacts, review, source },
        oracle(noFacts, false),
      );
  }
  return out;
}
