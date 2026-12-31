import { products, internalProducts, core, ledger } from './catalog.mjs';
import { proof } from './architecture.mjs';
import { formatMetric, parseRequestObject } from './metric-format.mjs';
const $ = (s) => document.querySelector(s);
const el = (t, c, txt) => {
  const x = document.createElement(t);
  if (c) x.className = c;
  if (txt != null) x.textContent = txt;
  return x;
};
const id = new URLSearchParams(location.search).get('app'),
  app = [...products, ...internalProducts, ledger].find((p) => p[0] === id);
const names = {
  mode: 'Data source mode',
  demoRole: 'Fictional demo role (not authentication)',
  start: 'Period start',
  end: 'Period end',
  asOf: 'Evidence available as of',
  cik: 'SEC company identifier (CIK)',
  unit: 'Currency',
  query: 'Question',
  validAt: 'Policy effective date',
  knownAt: 'What was known on',
  region: 'Energy region',
  method: 'Method',
};
const api = (path) => '/api/frontier/v1/' + path;
async function health() {
  try {
    let r = await fetch(api('health?edition=postgres-v1'), { cache: 'no-store' });
    if (!r.ok) throw Error();
    let j = await r.json();
    $('#status').textContent =
      'SERVER ONLINE · ' +
      j.apps.length +
      ' Frontier backend engines · database ' +
      j.database +
      ' · audit ' +
      j.audit;
  } catch {
    $('#status').textContent = 'BACKEND UNAVAILABLE · no results will be fabricated';
  }
}
health();
if (!app) {
  if (id)
    $('.lede').textContent =
      'This application was retired. Explore the selected studies below.';
  if (!$('#products').children.length) {
    for (const [i, p] of products.entries()) {
      let a = el('a', 'product');
      a.href = '?app=' + p[0];
      a.style.setProperty('--art', 'url(/' + p[5] + ')');
      a.append(
        el('span', 'num', String(i + 1).padStart(2, '0') + ' / ' + p[2]),
        el('h2', '', p[1]),
        el('p', '', p[3]),
        el('p', 'tech', p[6]),
      );
      let l = el('div', 'launch');
      l.append(el('span', '', 'Open application'), el('span', '', '↗'));
      a.append(l);
      $('#products').append(a);
    }
  }
  if (!$('#core').children.length) {
    for (const [i, p] of core.entries()) {
      let row = el('article', 'core-row'),
        a = el('a');
      a.href = p[0] === 'ledgertrace' ? '?app=ledgertrace' : '/run/?app=' + p[0];
      let d = el('div');
      d.append(el('b', '', p[1]), el('small', '', p[2]));
      a.append(
        el('code', '', String(i + products.length + 1).padStart(2, '0')),
        d,
        el('span', '', '↗'),
      );
      let explain = el('a', 'core-explain', 'How it works ↗');
      explain.href = p[0] === 'ledgertrace' ? './technical/ledgertrace/' : '/lab/';
      row.append(a, explain);
      $('#core').append(row);
    }
  }
} else {
  $('#catalog').hidden = true;
  $('.intro').hidden = true;
  $('#workbench').hidden = false;
  let head = $('#app-head');
  head.style.setProperty('--app-art', 'url(/' + app[5] + ')');
  head.append(
    el('p', 'eyebrow', app[2] + ' / SERVER APPLICATION'),
    el('h1', '', app[1]),
    el('p', 'lede', app[3]),
    el('p', 'muted', app[6]),
  );
  document.title = app[1] + ' | Manaz Afzal';
  const pr = proof[id];
  if (pr) {
    const panel = el('section', 'architecture-panel');
    panel.append(
      el('p', 'eyebrow', 'SYSTEM DESIGN / ' + pr.evidenceScope),
      el('h2', '', 'How the engine works'),
    );
    let flow = el('div', 'flow');
    pr.flow.forEach((x, i) => {
      let n = el('div', 'flow-node');
      n.append(el('span', '', String(i + 1).padStart(2, '0')), el('b', '', x));
      flow.append(n);
    });
    panel.append(flow);
    for (const [label, copy] of [
      ['Verified evidence', pr.result],
      ['Security and boundaries', pr.security],
      ['Production next steps', pr.next],
    ]) {
      let a = el('article');
      a.append(el('h3', '', label), el('p', '', copy));
      panel.append(a);
    }
    let dl = el('a', 'doc-link', 'Read detailed technical walkthrough ↗');
    dl.href = './technical/' + id + '/';
    const ci = el('a', 'doc-link', 'Source repository and CI runs ↗');
    ci.href = 'https://github.com/manazafzal/frontier-enterprise-ai/actions';
    panel.append(dl, ci);
    $('#workbench').append(panel);
  }
  const defaults = app[7],
    json = $('#json'),
    fields = $('#fields');
  const inputValidation = el('p', 'error');
  inputValidation.id = 'input-validation';
  inputValidation.setAttribute('role', 'status');
  inputValidation.hidden = true;
  fields.after(inputValidation);
  json.setAttribute('aria-describedby', inputValidation.id);
  function setInputValidity(valid) {
    inputValidation.hidden = valid;
    inputValidation.textContent = valid
      ? ''
      : 'Invalid request JSON. Correct the advanced input or reset before changing fields.';
    json.setAttribute('aria-invalid', String(!valid));
  }
  let current = structuredClone(defaults);
  let generation = 0,
    inFlight = null;
  function invalidateReview() {
    if (!['chronicle-v2', 'evaldiff'].includes(id)) return;
    generation++;
    inFlight?.abort();
    inFlight = null;
    $('#run').disabled = false;
    $('#results').replaceChildren(
      el(
        'h2',
        '',
        id === 'evaldiff' ? 'Review inputs changed. Run again.' : 'Scope changed. Run again.',
      ),
      el('p', '', 'Previous evidence, citations and metrics have been cleared.'),
    );
  }
  const choices = {
    mode:
      id === 'evaldiff'
        ? ['fixture', 'paired', 'controlled']
        : ['filingverifier', 'gridshift-live', 'chronicle-v2'].includes(id)
          ? ['fixture', 'live']
          : ['fixture'],
    demoRole: ['public', 'leasing', 'compliance'],
    method: ['ate', 'did'],
    region: ['VIC1'],
    unit: ['USD'],
  };
  function synchronizeFields(obj) {
    for (const k of Object.keys(defaults)) {
      let x = fields.querySelector('[data-key="' + k + '"]');
      if (x) x.value = obj[k] ?? (k === 'demoRole' ? 'public' : '');
    }
  }
  function populate(obj) {
    json.value = JSON.stringify(obj, null, 2);
    synchronizeFields(obj);
    setInputValidity(true);
  }
  for (const [k, v] of Object.entries(defaults)) {
    let lab = el('label', '', names[k] || k);
    lab.htmlFor = 'input-' + k;
    let x = choices[k] ? el('select') : el('input');
    x.id = 'input-' + k;
    x.dataset.key = k;
    if (choices[k])
      for (const opt of choices[k]) {
        let o = el(
          'option',
          '',
          opt === 'fixture'
            ? 'Bundled fixture (not live)'
            : opt === 'live'
              ? id === 'chronicle-v2'
                ? 'Scoped synthetic database (binding required)'
                : 'Live public API'
              : opt === 'paired'
                ? 'Historical paired review'
                : opt === 'controlled'
                  ? 'Pinned control review'
                  : opt,
        );
        o.value = opt;
        x.append(o);
      }
    x.value = v;
    x.addEventListener('input', () => {
      invalidateReview();
      try {
        current = parseRequestObject(json.value);
      } catch {
        // Never overwrite a malformed advanced draft with stale form values.
        x.value = current[k] ?? (k === 'demoRole' ? 'public' : '');
        setInputValidity(false);
        return;
      }
      current[k] = x.value;
      json.value = JSON.stringify(current, null, 2);
      setInputValidity(true);
    });
    fields.append(lab, x);
  }
  $('#input-note').textContent =
    'Edit the parameters below, or provide structured JSON for your own ' +
    'non-confidential test data. No customer or patient information.';
  if (id === 'chronicle-v2') {
    $('#input-note').textContent =
      'Select a fictional demo view, not an authenticated role. On a role change prior results ' +
      'are cleared. Only exact synthetic example queries may use a configured embedding provider; ' +
      'other queries stay BM25-only. No personal or real applicant data.';
  }
  function checkReviewRequestSize(body) {
    if (id === 'evaldiff' && new TextEncoder().encode(JSON.stringify(body)).length > 524288) {
      throw Error(
        'Request exceeds 512 KiB. The public review endpoint cannot process this cohort.',
      );
    }
  }
  if (id === 'evaldiff') {
    $('#input-note').textContent =
      'Run the synthetic example, or load a non-confidential JSON file of paired predictions. ' +
      'Declare counts before review; the public request limit is 512 KiB of UTF-8 JSON. ' +
      'Use the pinned control review for a reference-partition shift check. ' +
      'This gate does not run models or authorize deployment.';
    const actions = el('div', 'review-input-actions');
    const template = el('button', 'secondary', 'Use custom review template');
    template.type = 'button';
    template.onclick = () => {
      invalidateReview();
      current = {
        mode: 'paired',
        expectedPairsBySlice: { standard: 2, priority: 2 },
        rows: [
          { id: 'standard-01', slice: 'standard', truth: 1, baseline: 1, candidate: 1 },
          { id: 'standard-02', slice: 'standard', truth: 0, baseline: 0, candidate: 0 },
          { id: 'priority-01', slice: 'priority', truth: 1, baseline: 1, candidate: null },
          { id: 'priority-02', slice: 'priority', truth: 0, baseline: 1, candidate: 0 },
        ],
      };
      populate(current);
      if (json.closest('details')) json.closest('details').open = true;
    };
    const controlTemplate = el('button', 'secondary', 'Use pinned control template');
    controlTemplate.type = 'button';
    controlTemplate.onclick = () => {
      invalidateReview();
      current = {
        mode: 'controlled',
        policyVersion: 'release-control/v1',
        decisionAt: '2026-12-31T00:00:00.000Z',
        requiredSlices: ['standard', 'priority'],
        expectedPairsBySlice: { standard: 1, priority: 1 },
        rows: [
          { id: 'eval-standard', slice: 'standard', truth: 1, baseline: 1, candidate: 1 },
          { id: 'eval-priority', slice: 'priority', truth: 0, baseline: 0, candidate: 1 },
        ],
        evaluationSource: { name: 'REPLACE with evaluation partition', sha256: '' },
        reference: {
          source: { name: 'REPLACE with independent reference partition', sha256: '' },
          rows: [
            { id: 'ref-standard', slice: 'standard', truth: 1 },
            { id: 'ref-priority', slice: 'priority', truth: 0 },
          ],
        },
      };
      populate(current);
      if (json.closest('details')) json.closest('details').open = true;
    };
    const label = el('label', '', 'Load paired or controlled prediction JSON (local preview)');
    const file = el('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.setAttribute('aria-label', 'Load paired prediction JSON');
    file.onchange = async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      invalidateReview();
      const fileGeneration = generation;
      // A pending or rejected import must not leave yesterday's cohort runnable.
      json.value = '';
      setInputValidity(false);
      try {
        if (selected.size > 8 * 1024 * 1024) throw Error('JSON file exceeds 8 MB.');
        const parsed = parseRequestObject(await selected.text());
        if (fileGeneration !== generation) return;
        if (!['paired', 'controlled'].includes(parsed.mode)) {
          throw Error('Set mode to paired or controlled in your JSON file.');
        }
        checkReviewRequestSize(parsed);
        current = parsed;
        populate(current);
        if (json.closest('details')) json.closest('details').open = true;
      } catch (error) {
        if (fileGeneration !== generation) return;
        $('#results').replaceChildren(
          el('h2', 'error', 'File not loaded'),
          el('p', '', error.message),
        );
      } finally {
        file.value = '';
      }
    };
    label.append(file);
    actions.append(template, controlTemplate, label);
    fields.after(actions);
    actions.after(
      el(
        'p',
        'muted',
        'Template has four synthetic rows and is intentionally too small to pass. ' +
          'Use 0/1 reference labels and predictions, null for invalid output. ' +
          'Replace intended counts and rows with your predeclared evaluation cohort. ' +
          'The pinned control template also requires real source hashes and reference rows.',
      ),
    );
  }
  json.addEventListener('input', () => {
    invalidateReview();
    try {
      current = parseRequestObject(json.value);
      synchronizeFields(current);
      setInputValidity(true);
    } catch {
      setInputValidity(false);
    }
  });
  $('#source-note').textContent = 'SOURCE: ' + app[4];
  populate(current);
  $('#reset').onclick = () => {
    invalidateReview();
    current = structuredClone(defaults);
    populate(current);
  };
  function disclosure(parent, title, obj) {
    let d = el('details');
    d.append(el('summary', '', title), el('pre', '', JSON.stringify(obj, null, 2)));
    parent.append(d);
  }
  function renderReleaseReview(parent, details) {
    parent.append(el('h2', '', 'Review gates and evidence coverage'));
    if (details.control) {
      parent.append(el('h3', '', 'Pinned control decision — ' + details.control.decision));
      parent.append(el('p', '', 'Policy: ' + details.controlPolicy.policyVersion));
      const shift = details.control.shift;
      if (shift) {
        parent.append(el('p', '', 'Reference distribution check — ' + shift.decision));
        for (const g of shift.bySlice) {
          parent.append(el('p', '', g.slice + ': ' +
            (g.positiveShareDelta === null ? 'prevalence unavailable' :
              (g.positiveShareDelta * 100).toFixed(2) + ' percentage-point prevalence change') +
            ' · ' + (g.pass ? 'PASS' : 'BLOCK')));
        }
      }
      for (const g of details.control.subgroup || []) {
        for (const arm of ['baseline', 'candidate']) {
          const m = g[arm].metrics;
          const gateText = Object.entries(m).map(([k, v]) =>
            k + ': ' + (v.pass ? 'PASS' : 'BLOCK')).join(' · ');
          parent.append(el('p', '', g.slice + ' / ' + arm + ' — ' + gateText));
        }
      }
      const receipt = el('p', '', 'Control receipt: ' + details.controlReceipt.receiptHash);
      receipt.style.overflowWrap = 'anywhere';
      parent.append(receipt);
    } else {
      parent.append(el('p', 'muted',
        'Historical paired review only: no pinned reference distribution or capacity gate. ' +
        'Use the controlled mode for the stronger offline control contract.'));
    }
    if (details.reason) parent.append(el('p', 'error', details.reason));
    for (const c of details.coverage || []) {
      parent.append(
        el(
          'p',
          '',
          c.slice +
            ': ' +
            c.complete +
            ' complete / ' +
            c.submitted +
            ' submitted / ' +
            c.intended +
            ' intended' +
            (c.countMatches ? '' : ' — count mismatch'),
        ),
      );
    }
    for (const slice of details.absoluteBySlice || []) {
      const section = el('section', 'architecture-panel');
      section.append(el('h3', '', slice.slice + ' · absolute quality'));
      for (const role of ['baseline', 'candidate']) {
        const a = slice[role];
        const title =
          role + ' — ' + a.decision + ' · ' + a.valid + '/' + a.intended + ' valid';
        section.append(el('h4', '', title));
        for (const [metric, m] of Object.entries(a.metrics)) {
          const pct = (x) => (x == null ? 'undefined' : (x * 100).toFixed(1) + '%');
          section.append(
            el(
              'p',
              '',
              metric +
                ': ' +
                m.numerator +
                '/' +
                m.denominator +
                ' (' +
                pct(m.value) +
                '), lower confidence limit ' +
                pct(m.lower) +
                ' · required ' +
                pct(m.target) +
                ' / lower ' +
                pct(m.lowerTarget) +
                ' · ' +
                (m.pass ? 'PASS' : 'BLOCK'),
            ),
          );
        }
        if (a.reasons.length) section.append(el('p', '', a.reasons.join(' ')));
      }
      parent.append(section);
    }
    parent.append(
      el('h3', '', 'Relative comparison — ' + (details.relativeDecision || 'NOT EVALUATED')),
    );
    const paired = details.pairedDiagnostic;
    if (paired) {
      for (const slice of [{ slice: 'Overall', ...paired.overall }, ...paired.slices]) {
        parent.append(
          el(
            'p',
            '',
            slice.slice +
              ': ' +
              slice.decision +
              (slice.reasons?.length ? ' — ' + slice.reasons.join('; ') : ''),
          ),
        );
      }
    } else {
      parent.append(el('p', '', 'No relative conclusion is available.'));
    }
    if (details.relativeDecision === 'DIAGNOSTIC ONLY')
      parent.append(
        el(
          'p',
          'error',
          'Incomplete intended predictions: paired comparison is diagnostic only, never a release decision.',
        ),
      );
  }
  $('#run-form').onsubmit = async (e) => {
    e.preventDefault();
    if (['chronicle-v2', 'evaldiff'].includes(id)) {
      generation++;
      inFlight?.abort();
    }
    const requestGeneration = generation;
    const controller = new AbortController();
    if (['chronicle-v2', 'evaldiff'].includes(id)) inFlight = controller;
    let body;
    try {
      body = parseRequestObject(json.value);
      setInputValidity(true);
    } catch {
      setInputValidity(false);
      $('#results').replaceChildren(el('h2', 'error', 'Invalid JSON.'));
      return;
    }
    try {
      checkReviewRequestSize(body);
    } catch (error) {
      $('#results').replaceChildren(el('h2', 'error', error.message));
      return;
    }
    let btn = $('#run'),
      res = $('#results');
    btn.disabled = true;
    res.replaceChildren(
      el('p', 'eyebrow', '02 / ENGINE OUTPUT'),
      el('h2', '', 'Processing on server…'),
      el('p', '', 'Waiting for validated source data and deterministic calculation.'),
    );
    try {
      let r = await fetch(api('run/' + id), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        }),
        j = await r.json();
      if (requestGeneration !== generation) return;
      if (!r.ok || !j.result) throw Error(j.error || 'Server returned no result');
      if (
        id === 'chronicle-v2' &&
        (j.result.details?.demoRole !== (body.demoRole ?? 'public') ||
          !['BM25_ONLY', 'BGE-M3'].includes(j.result.details?.retrieval))
      )
        throw Error('Response scope mismatch or incompatible backend');
      if (
        id === 'evaldiff' &&
        !j.result.details?.absoluteBySlice &&
        j.result.details?.absoluteDecision !== 'NOT EVALUATED'
      ) {
        throw Error(
          'Review workflow backend is unavailable or incompatible; no release decision displayed.',
        );
      }
      const out = j.result,
        neg = /BLOCK|DENY|REFUSE|REVIEW|ABSTAIN/.test(out.decision);
      res.replaceChildren(
        el('p', 'eyebrow', '02 / ENGINE OUTPUT · ' + j.durationMs + ' ms'),
        el('div', 'decision' + (neg ? ' negative' : ''), out.decision),
        el('p', '', out.summary),
        el('span', 'badge', 'SERVER EXECUTION'),
        el('span', 'badge warn', j.storage),
      );
      const badges = new Set(j.sources.map((s) => s.status));
      if (!badges.size) {
        const pr = out.provenance?.status || out.details?.mode || out.details?.provenance;
        badges.add(typeof pr === 'string' ? pr : 'BUNDLED FIXTURE / INPUTS');
      }
      if (id === 'chronicle-v2' && out.details?.retrieval)
        badges.add(
          out.details.retrieval === 'BGE-M3'
            ? 'BGE-M3 provider vectors'
            : 'BM25 only — no semantic embeddings',
        );
      for (const b of badges) res.append(el('span', 'badge', String(b)));
      const cacheWarnings = [...new Set(j.sources.flatMap((s) => s.cacheWarnings ?? []))];
      if (cacheWarnings.length) {
        res.append(el('p', 'error', 'Cache unavailable: ' + cacheWarnings.join(', ')));
      }
      if (j.receipt.persistenceStatus === 'STORE_WRITE_UNAVAILABLE') {
        res.append(el('p', 'error', 'Receipt storage unavailable; not persisted.'));
      }
      let g = el('div', 'metric-grid');
      for (const [k, v] of Object.entries(out.metrics || {})) {
        if (v && typeof v === 'object' && !Array.isArray(v)) continue;
        let card = el('div', 'metric');
        card.append(
          el('strong', '', formatMetric(id, k, v)),
          el('small', '', k.replace(/([A-Z])/g, ' $1')),
        );
        g.append(card);
      }
      if (g.childElementCount) res.append(g);
      if (id === 'evaldiff') renderReleaseReview(res, out.details);
      res.append(el('h2', '', 'Evidence and limitations'));
      let ul = el('ul');
      for (const s of out.limitations || []) ul.append(el('li', '', s));
      res.append(ul);
      disclosure(res, 'Inspect decision details', out.details);
      disclosure(res, 'Inspect public-source provenance', j.sources);
      disclosure(
        res,
        'Inspect run receipt' + (j.receipt.persisted ? ' · persisted' : ' · not persisted'),
        j.receipt,
      );
      let download = el('button', 'secondary', 'Download execution JSON ↓');
      download.onclick = () => {
        const u = URL.createObjectURL(
          new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }),
        );
        let a = el('a');
        a.href = u;
        a.download = id + '-execution.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
      };
      res.append(download);
    } catch (err) {
      if (requestGeneration !== generation) return;
      res.replaceChildren(
        el('p', 'eyebrow', '02 / ENGINE OUTPUT'),
        el('h2', 'error', 'Execution unavailable'),
        el('p', '', err.message + ' No simulated result has been substituted.'),
      );
    } finally {
      if (requestGeneration !== generation) return;
      inFlight = null;
      btn.disabled = false;
      if (innerWidth < 760)
        res.scrollIntoView({
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'instant'
            : 'smooth',
          block: 'start',
        });
    }
  };
}
