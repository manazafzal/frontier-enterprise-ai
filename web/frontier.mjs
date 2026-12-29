import { products, core, ledger } from './catalog.mjs';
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
  app = [...products, ledger].find((p) => p[0] === id);
const names = {
  mode: 'Data source mode',
  demoRole: 'Fictional demo role (not authentication)',
  cve: 'CVE identifier',
  drug: 'Drug generic name',
  reaction: 'Reported adverse reaction',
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
      a.append(el('code', '', String(i + 9).padStart(2, '0')), d, el('span', '', '↗'));
      let explain = el('a', 'core-explain', 'How it works ↗');
      explain.href =
        p[0] === 'ledgertrace' ? './technical/ledgertrace/' : '/systems/' + p[0] + '/';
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
  function invalidateChronicle() {
    if (id !== 'chronicle-v2') return;
    generation++;
    inFlight?.abort();
    inFlight = null;
    $('#run').disabled = false;
    $('#results').replaceChildren(
      el('h2', '', 'Scope changed. Run again.'),
      el('p', '', 'Previous evidence, citations and metrics have been cleared.'),
    );
  }
  const choices = {
    mode: [
      'patchproof',
      'adversesignal',
      'filingverifier',
      'gridshift-live',
      'chronicle-v2',
    ].includes(id)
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
              : opt,
        );
        o.value = opt;
        x.append(o);
      }
    x.value = v;
    x.addEventListener('input', () => {
      invalidateChronicle();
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
  json.addEventListener('input', () => {
    invalidateChronicle();
    try {
      current = parseRequestObject(json.value);
      synchronizeFields(current);
      setInputValidity(true);
    } catch {
      setInputValidity(false);
    }
  });
  $('#source-note').textContent =
    'SOURCE: ' +
    app[4] +
    (id === 'patchproof'
      ? ' · This product uses data from the NVD API but is not endorsed or certified by the NVD.'
      : '');
  populate(current);
  $('#reset').onclick = () => {
    invalidateChronicle();
    current = structuredClone(defaults);
    populate(current);
  };
  function disclosure(parent, title, obj) {
    let d = el('details');
    d.append(el('summary', '', title), el('pre', '', JSON.stringify(obj, null, 2)));
    parent.append(d);
  }
  $('#run-form').onsubmit = async (e) => {
    e.preventDefault();
    if (id === 'chronicle-v2') {
      generation++;
      inFlight?.abort();
    }
    const requestGeneration = generation;
    const controller = new AbortController();
    if (id === 'chronicle-v2') inFlight = controller;
    let body;
    try {
      body = parseRequestObject(json.value);
      setInputValidity(true);
    } catch {
      setInputValidity(false);
      $('#results').replaceChildren(el('h2', 'error', 'Invalid JSON.'));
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
