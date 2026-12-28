import { plain, plainResult } from './plain.mjs';
import { apps as a } from './layer-a.mjs';
import { apps as b } from './layer-b.mjs';
import { apps as c } from './layer-c.mjs';
import { apps as d } from './layer-d.mjs';
import { apps as e } from './layer-e.mjs';
import { apps as capstones } from './capstones.mjs';
const apps = [...a, ...b, ...c, ...d, ...e, ...capstones];
const $ = (id) => document.getElementById(id);
const make = (tag, text) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = String(text);
  return n;
};
const select = $('app-select'),
  form = $('params');
let app,
  latest = null,
  runId = 0;
const normalise = (id) => ({ lineage: 'lineage-guard', surface: 'surface-signal' })[id] || id;
for (const item of apps) {
  const opt = make('option', (plain[item.id] || [item.title])[0]);
  opt.value = item.id;
  select.append(opt);
}
const flagship = new Set(['aegis', 'chronicle', 'sentinel', 'metertrace', 'gridshift']);
const architecture = {
  aegis: ['Action', 'Policy guard', 'Audit ledger'],
  aftermath: ['Operation', 'Retry ledger', 'Commit / hold'],
  blastradius: ['Task plan', 'Budget gate', 'Stop / allow'],
  'mcp-firewall': ['Tool request', 'Access rules', 'Allow / deny'],
  quorum: ['Request', 'Review quorum', 'Approval'],
  chronicle: ['Query', 'Version + ACL', 'Citation'],
  temporalrag: ['As-of date', 'Timeline', 'Valid record'],
  covenant: ['Clauses', 'Amendments', 'Obligations'],
  decree: ['Decision', 'Change review', 'Disclosure draft'],
  veritas: ['Invoice', 'Reconciliation', 'Variance'],
  sentinel: ['Model scores', 'Release gates', 'Block / review'],
  veil: ['Dataset', 'Privacy checks', 'Review gate'],
  redteamos: ['Mock case', 'Policy checks', 'Regression'],
  labelforge: ['Labels', 'Agreement', 'Adjudication'],
  constellation: ['Cases', 'Rank + budget', 'Review order'],
  metertrace: ['Usage event', 'Deduplicate', 'Invoice'],
  inferenceops: ['Workload', 'Scheduler', 'SLO / energy'],
  fluxroute: ['Request', 'Routing gate', 'Fallback'],
  gridshift: ['Forecast', 'Reserve gate', 'Coverage'],
  finopsbrain: ['Task events', 'Cost ledger', 'Cost / success'],
  'lineage-guard': ['Feed change', 'Lineage gate', 'Recovery'],
  meridian: ['Record pair', 'Match scores', 'Merge / review'],
  'surface-signal': ['Fixture image', 'Quality gate', 'Inspection'],
  harbor: ['Orders', 'Capacity solver', 'Priorities'],
  linguatrace: ['Text pair', 'Invariant check', 'Defects'],
  'evaluation-lab': ['Test cases', 'Compare methods', 'Release gate'],
  'transformation-simulator': ['Procurement', 'Two reviewers', 'Execute / hold'],
  'adoption-intelligence': ['Matched tasks', 'Cost + quality', 'Pilot review'],
};
function setProject(item) {
  const [name, purpose] = (plain[item.id] || [item.title])[0].split(' — ');
  const h = $('project-name');
  h.replaceChildren(document.createTextNode(name), make('em', '.'));
  $('project-purpose').textContent = purpose || item.title;
  $('project-intro').textContent = (plain[item.id] || [null, item.description])[1];
  $('project-category').textContent =
    'EXECUTABLE RESEARCH / ' + (flagship.has(item.id) ? 'FLAGSHIP SYSTEM' : 'BROWSER LOCAL');
  const isFlagship = flagship.has(item.id),
    img = $('project-image'),
    diagram = $('project-diagram');
  img.hidden = !isFlagship;
  diagram.hidden = isFlagship;
  if (isFlagship) {
    img.src = '../assets/particle-v11/' + item.id + '.webp';
    img.onerror = () => {
      img.hidden = true;
      diagram.hidden = false;
    };
  } else img.removeAttribute('src');
  const steps = architecture[item.id] || ['Input', 'Control engine', 'Outcome'];
  ['diag-1', 'diag-2', 'diag-3'].forEach((id, i) => ($(id).textContent = steps[i]));
  diagram.setAttribute('aria-label', steps.join(' to '));
  $('project-architecture').textContent = steps.join(' → ') + ' · Bounded browser adaptation';
  const slug = { 'lineage-guard': 'lineage', 'surface-signal': 'surface' }[item.id] || item.id;
  const home = flagship.has(item.id)
    ? item.id === 'aegis'
      ? 'selected'
      : item.id
    : 'systems';
  $('project-return').href = '../#' + home;
  const caseLink = $('project-case'),
    capstone = [
      'evaluation-lab',
      'transformation-simulator',
      'adoption-intelligence',
    ].includes(item.id);
  caseLink.href = capstone ? '../#systems' : '../systems/' + slug + '/';
  caseLink.textContent = capstone
    ? 'Explore research portfolio ↗'
    : 'Read project case study ↗';
  document.title = name + ' | Executable Research | Manaz Afzal';
}
const statusInfo = {
  pass: ['Passed', '#b3eaa7'],
  block: ['Blocked', '#ff767e'],
  warn: ['Review', '#f2c16d'],
  info: ['Information', '#8bbec9'],
};
function setDiagnostics(events) {
  const counts = { pass: 0, block: 0, warn: 0, info: 0 };
  for (const e of events || []) counts[e.status in counts ? e.status : 'info']++;
  const total = Object.values(counts).reduce((a, b) => a + b, 0),
    track = $('diagnostic-track'),
    legend = $('diagnostic-legend');
  track.replaceChildren();
  legend.replaceChildren();
  $('diagnostic').hidden = !total;
  if (!total) return;
  for (const [status, count] of Object.entries(counts)) {
    if (!count) continue;
    const [label, color] = statusInfo[status],
      seg = make('span'),
      key = make('span', label + ' ' + count);
    seg.style.width = (100 * count) / total + '%';
    seg.style.background = color;
    track.append(seg);
    key.style.setProperty('--event-color', color);
    legend.append(key);
  }
}
function config(id) {
  runId++;
  app = apps.find((x) => x.id === normalise(id)) || apps[0];
  select.value = app.id;
  latest = null;
  setProject(app);
  setDiagnostics([]);
  form.replaceChildren();
  $('app-title').textContent = 'Configure scenario';
  $('app-description').textContent = app.description;
  $('try-it').textContent = (plain[app.id] || [null, null, ''])[2];
  $('app-limits').textContent = app.limits;
  for (const field of app.controls) {
    const box = make('div');
    box.className = 'field' + (field.type === 'checkbox' ? ' check' : '');
    const label = make('label', field.label);
    label.htmlFor = 'field-' + field.name;
    let control;
    if (field.type === 'select') {
      control = make('select');
      for (const item of field.options) {
        const o = make('option', item.label);
        o.value = String(item.value);
        control.append(o);
      }
      control.value = String(field.default);
    } else {
      control = make('input');
      control.type = field.type;
      if (field.type === 'checkbox') control.checked = Boolean(field.default);
      else control.value = String(field.default ?? '');
      for (const attr of ['min', 'max', 'step'])
        if (field[attr] !== undefined) control[attr] = field[attr];
      if (field.type === 'text') control.maxLength = 180;
    }
    control.name = field.name;
    control.id = label.htmlFor;
    box.append(label, control);
    form.append(box);
  }
  $('run-title').textContent = 'Ready for a run.';
  $('run-status').textContent = 'Change the inputs or run the default scenario.';
  $('metrics').replaceChildren();
  $('events').replaceChildren();
  $('raw').textContent = '';
  $('raw-wrap').open = false;
  $('download').hidden = true;
  $('execute').disabled = false;
  const u = new URL(location.href);
  u.searchParams.set('app', app.id);
  history.replaceState(history.state, '', u);
}
function inputs() {
  const result = {};
  for (const field of app.controls) {
    const control = form.elements.namedItem(field.name);
    if (field.type === 'checkbox') result[field.name] = control.checked;
    else if (field.type === 'number') {
      let x = Number(control.value);
      if (!Number.isFinite(x)) throw Error('Invalid ' + field.label);
      if (
        (field.min !== undefined && x < field.min) ||
        (field.max !== undefined && x > field.max)
      )
        throw Error('Input outside allowed range');
      result[field.name] = x;
    } else result[field.name] = control.value.slice(0, 180);
  }
  return result;
}
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const identifier = ++runId;
  let values;
  try {
    values = inputs();
  } catch (err) {
    $('run-status').textContent = err.message;
    return;
  }
  $('execute').disabled = true;
  $('run-status').textContent = 'Computing scenario in this browser…';
  try {
    const start = performance.now();
    const result = await app.run(values);
    if (identifier !== runId) return;
    latest = {
      system: app.id,
      inputs: values,
      scope: 'browser-adapted bounded research scenario',
      result,
    };
    $('run-title').textContent = plainResult(result.summary);
    $('run-status').textContent =
      'Computed now · ' + Math.round(performance.now() - start) + ' ms on this device';
    $('metrics').replaceChildren();
    for (const metric of result.metrics || []) {
      const box = make('div');
      box.className = 'metric';
      box.append(make('span', metric.label), make('strong', metric.value));
      $('metrics').append(box);
    }
    setDiagnostics(result.events);
    $('events').replaceChildren();
    let eventIndex = 0;
    for (const event of result.events || []) {
      const row = make('li');
      row.style.setProperty('--event-delay', Math.min(120, eventIndex++ * 12) + 'ms');
      row.dataset.status = ['pass', 'block', 'warn', 'info'].includes(event.status)
        ? event.status
        : 'info';
      row.append(make('b', event.label), make('span', event.detail));
      $('events').append(row);
    }
    $('raw').textContent = JSON.stringify(latest, null, 2);
    $('download').hidden = false;
  } catch (err) {
    if (identifier === runId) {
      $('run-title').textContent = 'Scenario did not complete';
      $('run-status').textContent = String(err.message || err);
      $('metrics').replaceChildren();
      $('events').replaceChildren();
      setDiagnostics([]);
      $('download').hidden = true;
      latest = null;
    }
  } finally {
    if (identifier === runId) $('execute').disabled = false;
  }
});
select.addEventListener('change', () => config(select.value));
$('reset').addEventListener('click', () => config(app.id));
$('download').addEventListener('click', () => {
  if (!latest) return;
  const blob = new Blob([JSON.stringify(latest, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = make('a');
  a.href = url;
  a.download = app.id + '-scenario.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
config(new URLSearchParams(location.search).get('app') || 'aegis');
