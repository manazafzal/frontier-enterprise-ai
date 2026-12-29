import { CASES, CLAIMS, SOURCES, FIELD_NAMES, classify } from './register.mjs';
import { reviewHoldReason } from './review-hold.mjs';

const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const appendOption = (select, value, text) => {
  const o = node('option', text);
  o.value = value;
  select.append(o);
};
const variants = {
  date: [
    ['current', 'On/after 10 Dec 2026'],
    ['before', 'Before 10 Dec 2026'],
    ['unknown', 'Not established'],
  ],
  role: [
    ['sole', 'Solely makes decision'],
    ['substantial', 'Substantially and directly informs human'],
    ['clerical', 'Administrative only, no decision influence'],
    ['unknown', 'Unconfirmed'],
  ],
};
const tri = [
  ['yes', 'Yes · assumed'],
  ['no', 'No · assumed'],
  ['unknown', 'Unknown'],
];
const labels = {
  NOT_TRIGGERED: 'Not triggered on these assumptions',
  HOLD: 'HOLD · resolve missing evidence',
  DISCLOSURE_REVIEW: 'Disclosure review indicated',
};
for (const c of CASES) appendOption($('scenario'), c.id, c.name);
for (const c of CLAIMS) appendOption($('claim'), c.id, c.claim);
for (const [key, name] of Object.entries(FIELD_NAMES)) {
  const wrap = node('div', undefined, 'field');
  const label = node('label', name);
  label.htmlFor = 'fact-' + key;
  const select = node('select');
  select.id = 'fact-' + key;
  for (const [value, text] of variants[key] || tri) appendOption(select, value, text);
  select.addEventListener('change', render);
  wrap.append(label, select);
  $('fields').append(wrap);
}
// The published source registry is the canonical authority; provenance URLs
// must not carry referral tracking. Keep every other URL component unchanged.
function canonicalSourceHref(source) {
  const url = new URL(source.url);
  if (url.searchParams.has('utm_source')) url.searchParams.delete('utm_source');
  return url.href;
}
const sourceLinks = (ids, root) => {
  const list = node('ul', undefined, 'source-list');
  for (const id of ids) {
    const s = SOURCES[id];
    const a = node('a', s.title);
    a.href = canonicalSourceHref(s);
    const li = node('li');
    li.append(a, node('small', s.locator));
    list.append(li);
  }
  root.append(list);
};
function currentCase() {
  return CASES.find((c) => c.id === $('scenario').value);
}
function reset() {
  const c = currentCase();
  $('scenario-tool').textContent = c.subtitle + ' / ' + c.tool;
  $('story').textContent = c.story;
  $('workflow').replaceChildren(...c.workflow.map((s) => node('li', s)));
  $('aml-context').textContent = c.aml;
  for (const [key, value] of Object.entries(c.assumptions)) $('fact-' + key).value = value;
  render();
}
let current;
function render() {
  const facts = Object.fromEntries(
    Object.keys(FIELD_NAMES).map((k) => [k, $('fact-' + k).value]),
  );
  const classification = classify(currentCase().id, facts);
  const holdReason = reviewHoldReason(currentCase().id, facts, classification);
  const reviewStatus = holdReason ? 'HOLD' : 'HUMAN_REVIEW_REQUIRED';
  current = { ...classification, holdReason, reviewStatus };
  $('verdict').textContent = labels[current.status];
  $('verdict').dataset.status = current.status;
  $('meaning').textContent = current.roleMeaning;
  $('review-note-label').textContent = holdReason ? 'REVIEW HOLD' : 'HUMAN REVIEW REQUIRED';
  $('review-note').textContent = holdReason
    ? holdReason + ' ' + current.reviewerAction
    : current.reviewerAction;
  $('checks').replaceChildren(
    ...current.checks.map((c) => {
      const row = node('div', undefined, 'check');
      const tag = node(
        'span',
        c.value === 'yes' ? 'YES' : c.value === 'no' ? 'NO' : 'UNKNOWN',
      );
      tag.dataset.value = c.value;
      row.append(node('span', c.label), tag);
      return row;
    }),
  );
  $('policy-data').textContent =
    current.policy.personalInformation.join('; ') ||
    'Not generated: conditions not established.';
  $('policy-sole').textContent = current.policy.solelyComputerMade;
  $('policy-informed').textContent = current.policy.materiallyInformed;
}
function verify() {
  const c = CLAIMS.find((item) => item.id === $('claim').value);
  const root = $('claim-result');
  const badge = node('strong', c.verdict);
  badge.dataset.verdict = c.verdict;
  root.replaceChildren(badge, node('p', c.rationale));
  sourceLinks(c.sources, root);
}
$('scenario').addEventListener('change', reset);
$('reset').addEventListener('click', reset);
$('claim').addEventListener('change', () =>
  $('claim-result').replaceChildren(
    node('p', 'Select Check claim to evaluate this mapped proposition.'),
  ),
);
$('verify').addEventListener('click', verify);
$('export').addEventListener('click', () => {
  const blob = new Blob(
    [JSON.stringify({ ...current, reviewed: false, legalAdvice: false }, null, 2)],
    { type: 'application/json' },
  );
  const url = URL.createObjectURL(blob);
  const anchor = node('a');
  anchor.href = url;
  anchor.download = 'fictional-decision-review.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const sources = $('sources');
for (const s of Object.values(SOURCES)) {
  const li = node('li');
  const a = node('a', s.title);
  a.href = canonicalSourceHref(s);
  li.append(a, node('small', s.locator));
  sources.append(li);
}
reset();
verify();
