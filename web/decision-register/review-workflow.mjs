import { CASES, FIELD_NAMES, classify } from './register.mjs';
import { reviewHoldReason } from './review-hold.mjs';
import { RETURN_REASONS, isReturnReason } from './review-reasons.mjs';

const $ = (id) => document.getElementById(id);
const api = '/api/decision-register/v1';
const localOrigin = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const factKeys = Object.keys(FIELD_NAMES);
const unknownFacts = () => Object.fromEntries(factKeys.map((key) => [key, 'unknown']));
const values = {
  date: [
    ['unknown', 'Choose applicable date'],
    ['current', 'On or after 10 Dec 2026'],
    ['before', 'Before 10 Dec 2026'],
  ],
  role: [
    ['unknown', 'Unconfirmed'],
    ['sole', 'Software makes the decision alone'],
    ['substantial', 'Software substantially and directly informs a human'],
    ['clerical', 'Administrative only; no influence'],
  ],
};
const tri = [
  ['unknown', 'Unknown'],
  ['yes', 'Yes · assumed'],
  ['no', 'No · assumed'],
];
const scopeLabels = {
  DISCLOSURE_REVIEW: 'Disclosure review indicated',
  NOT_TRIGGERED: 'Not triggered on these assumptions',
  HOLD: 'Scope unresolved — HOLD',
};
const stateLabels = {
  DRAFT: 'Draft',
  HOLD: 'HOLD · unresolved facts',
  IN_REVIEW: 'In independent review',
  APPROVED: 'Reviewed approval',
  PUBLISHED: 'Recorded locally',
};
let bearer = null;
let actor = null;
let record = null;
let records = [];
let pending = null;
let latestUnverified = null;
let busy = false;
let exportData = null;
let healthReady = false;

function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function option(value, text) {
  const el = node('option', text);
  el.value = value;
  return el;
}
function hasRole(role) {
  return actor?.roles.includes(role) === true;
}
function ownRecord() {
  return Boolean(record && actor && record.authorId === actor.id);
}
function setMessage(text = '', error = false) {
  const target = $('review-message');
  target.textContent = text;
  target.hidden = !text;
  target.dataset.error = String(error);
}
class RequestFailure extends Error {
  constructor(message, { status = null, code = 'UNCONFIRMED', uncertain = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.uncertain = uncertain;
  }
}
async function request(path, { method = 'GET', body, key, noAuth = false } = {}) {
  if (!localOrigin)
    throw new RequestFailure(
      'The server review workflow is available only on a loopback address.',
    );
  if (!noAuth && !bearer) throw new RequestFailure('Connect a local mock actor first.');
  const headers = { Accept: 'application/json' };
  if (!noAuth) headers.Authorization = 'Bearer ' + bearer;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  let response;
  try {
    response = await fetch(api + path, {
      method,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new RequestFailure('The local service did not confirm the request.', {
      uncertain: method !== 'GET',
    });
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new RequestFailure('The local service returned no usable JSON confirmation.', {
      uncertain: method !== 'GET',
    });
  }
  if (!response.ok) {
    const code =
      typeof result?.error?.code === 'string' ? result.error.code : 'REQUEST_REFUSED';
    const message =
      typeof result?.error?.message === 'string'
        ? result.error.message.slice(0, 300)
        : 'The local service refused the request.';
    throw new RequestFailure(message, {
      status: response.status,
      code,
      uncertain: response.status >= 500 && method !== 'GET',
    });
  }
  return result;
}
function inputState() {
  return {
    caseId: $('review-case').value,
    assumptions: Object.fromEntries(
      factKeys.map((key) => [key, $('review-fact-' + key).value]),
    ),
    policyVersions: {
      vendor: $('review-vendor').value,
      data: $('review-data').value,
      rules: $('review-rules').value,
    },
  };
}
function unchanged() {
  if (!record) return false;
  const data = inputState();
  return (
    data.caseId === record.caseId &&
    factKeys.every((key) => data.assumptions[key] === record.assumptions[key]) &&
    Object.keys(data.policyVersions).every(
      (key) => data.policyVersions[key] === record.policyVersions[key],
    )
  );
}
function chooseInput(data) {
  $('review-case').value = data?.caseId || '';
  const assumptions = data?.assumptions || unknownFacts();
  for (const key of factKeys) $('review-fact-' + key).value = assumptions[key] || 'unknown';
  const versions = data?.policyVersions || {
    vendor: 'vendor-v1',
    data: 'data-v1',
    rules: 'rules-v1',
  };
  for (const [key, value] of Object.entries(versions)) $('review-' + key).value = value;
}
function clearAudit() {
  exportData = null;
  $('chain-status').textContent = '';
  $('audit-events').replaceChildren();
  $('audit-details').hidden = true;
  $('audit-json').textContent = '';
}
function metadata(dt, value) {
  const row = node('div');
  row.append(node('dt', dt), node('dd', value));
  return row;
}
function renderPreview() {
  const data = inputState();
  const c = CASES.find((item) => item.id === data.caseId);
  $('review-story').textContent = c ? c.story + ' AML/CTF context: ' + c.aml : '';
  if (!c) {
    $('review-preview-title').textContent = 'Choose a fictional case to begin.';
    $('review-preview-note').textContent =
      'All assumptions remain unknown until you select them.';
  } else {
    const scope = classify(data.caseId, data.assumptions);
    $('review-preview-title').textContent = scopeLabels[scope.status];
    const hold = reviewHoldReason(data.caseId, data.assumptions, scope);
    $('review-preview-note').textContent = hold
      ? 'Review workflow HOLD: ' + hold
      : 'Conditional scope only. Save on the local service and obtain independent review before recording.';
  }
  $('review-dirty').textContent = latestUnverified
    ? 'Latest saved record is unverified. Refresh before using or changing it.'
    : record && !unchanged()
      ? 'Unsaved changes. Any saved change reopens the record and invalidates earlier approval.'
      : record
        ? 'Input matches saved version ' + record.version + '.'
        : 'Not yet saved. Start with your six explicit assumptions.';
}
function renderRecord() {
  const state = $('review-state');
  state.textContent = latestUnverified
    ? 'Latest state unverified'
    : record
      ? stateLabels[record.state] || record.state
      : 'No record selected';
  state.dataset.state = latestUnverified ? 'UNVERIFIED' : record?.state || '';
  const unknown = record
    ? factKeys.filter((key) => record.assumptions[key] === 'unknown')
    : [];
  $('review-hold-note').textContent = latestUnverified
    ? 'The historical operation was recorded, but the latest saved state is unknown. Refresh before review.'
    : record?.state === 'HOLD'
      ? (record.holdReason || 'Resolve missing evidence before independent review.') +
        (record.decisionObject
          ? ' Evidence declarations: ' +
            record.decisionObject.evidenceCompleteness.complete +
            '/' +
            record.decisionObject.evidenceCompleteness.required +
            ' (not confidence).'
          : '')
      : record?.state === 'IN_REVIEW'
        ? 'A separate reviewer must check this exact version.'
        : record?.state === 'APPROVED'
          ? 'Approval applies only to the reviewed version and does not establish compliance.'
          : record?.state === 'PUBLISHED'
            ? 'This approved version has been marked recorded locally. No real policy or business action was published.'
            : '';
  $('review-id').textContent = record?.id || latestUnverified?.id || '—';
  $('review-version').textContent = record ? String(record.version) : '—';
  $('review-author').textContent = record?.authorId || '—';
  $('review-approval').textContent = record?.approval
    ? `${record.approval.reviewerId} · version ${record.approval.approvedVersion} · ${record.approval.approvedAt}`
    : '—';
  const returned = latestUnverified ? null : record?.returnReview;
  const returnContext = $('review-return-context');
  returnContext.hidden = !returned;
  returnContext.textContent = returned
    ? 'Returned by ' +
      returned.reviewerId +
      ' for review of version ' +
      returned.reviewedVersion +
      ' (recorded at version ' +
      returned.returnedVersion +
      '): ' +
      (isReturnReason(returned.reasonCode)
        ? RETURN_REASONS[returned.reasonCode]
        : 'Reason not established') +
      '. Review the clarification before resubmission. This describes the earlier reviewed scope.'
    : '';
  const scope = record?.classification;
  $('review-server-classification').hidden = !scope;
  if (scope) {
    $('review-scope-result').textContent = scopeLabels[scope.status] || scope.status;
    $('review-confirmed-checks').replaceChildren(
      ...scope.checks.map((check) =>
        node('li', check.label + ' — ' + check.value.toUpperCase()),
      ),
    );
    const policy = scope.policy;
    $('review-policy').replaceChildren(
      metadata(
        'Personal information categories',
        policy.personalInformation.join('; ') || 'Not established',
      ),
      metadata('Solely computer-made', policy.solelyComputerMade),
      metadata('Substantially informed', policy.materiallyInformed),
      metadata('Status', policy.status),
    );
  } else {
    $('review-scope-result').textContent = '';
    $('review-confirmed-checks').replaceChildren();
    $('review-policy').replaceChildren();
  }
  const note = latestUnverified
    ? 'Use Refresh latest record. Do not rely on the historical approval or perform a new action.'
    : !record
      ? 'An author can save a fictional intake to create a versioned record.'
      : record.classifierVersion && !record.decisionObject
        ? 'Legacy record: the author must save and reopen under the current evidence contract.'
        : record.state === 'HOLD' && record.decisionObject?.holdKind === 'REVIEW_CAPACITY'
          ? 'HOLD: review capacity unavailable. Retry submitting this saved version when capacity returns.'
          : record.state === 'HOLD' || unknown.length
            ? 'HOLD: resolve missing evidence or choose a matching fictional scenario.'
            : record.state === 'DRAFT'
              ? 'Author submits the saved version when all assumptions are explicit.'
              : record.state === 'IN_REVIEW'
                ? ownRecord()
                  ? 'Switch to a separate mock reviewer. You cannot approve your own intake.'
                  : 'Independent reviewer checks scope, assumptions and draft categories; approve or return.'
                : record.state === 'APPROVED'
                  ? 'The original author can mark this independently reviewed version ' +
                    'recorded locally. Any edit will reopen it.'
                  : 'Edit and save as the author to see the change-watch reopen the record.';
  $('review-next-action').textContent = note;
}
function updateControls() {
  const locked = !actor || busy || Boolean(pending) || Boolean(latestUnverified);
  const author = hasRole('author') && (!record || ownRecord());
  const dirty = record ? !unchanged() : Boolean($('review-case').value);
  const editable = author && !locked;
  const legacy = Boolean(record?.classifierVersion && !record.decisionObject);
  $('review-case').disabled = !editable || Boolean(record);
  for (const k of factKeys) $('review-fact-' + k).disabled = !editable;
  for (const k of ['vendor', 'data', 'rules']) $('review-' + k).disabled = !editable;
  $('save-review').disabled =
    !editable || !$('review-case').value || (record && !dirty && !legacy);
  $('save-review').textContent = record ? 'Save changes and reopen' : 'Save fictional intake';
  $('new-review').disabled = locked || !hasRole('author');
  $('refresh-review').disabled = !actor || busy || Boolean(pending);
  $('refresh-review').textContent = latestUnverified
    ? 'Refresh latest record'
    : 'Refresh confirmed records';
  $('review-record').disabled = locked;
  $('connect-review').disabled = busy || Boolean(pending) || !healthReady;
  $('disconnect-review').disabled = !actor || busy;
  $('submit-review').disabled =
    locked ||
    legacy ||
    dirty ||
    !record ||
    !hasRole('author') ||
    !ownRecord() ||
    !(
      record.state === 'DRAFT' ||
      (record.state === 'HOLD' && record.decisionObject?.holdKind === 'REVIEW_CAPACITY')
    );
  const reviewerCan = Boolean(
    !locked &&
      !legacy &&
      !dirty &&
      record &&
      record.state === 'IN_REVIEW' &&
      hasRole('reviewer') &&
      !ownRecord(),
  );
  $('approve-review').disabled = !reviewerCan;
  $('review-return-wrap').hidden = !reviewerCan;
  $('review-return-reason').disabled = !reviewerCan;
  $('return-review').disabled =
    !reviewerCan || !isReturnReason($('review-return-reason').value);
  $('publish-review').disabled =
    locked ||
    legacy ||
    dirty ||
    !record ||
    record.state !== 'APPROVED' ||
    !hasRole('author') ||
    !ownRecord();
  $('inspect-chain').disabled = locked || !record;
  $('export-chain').disabled = locked || !record;
  $('retry-wrap').hidden = !pending;
  $('retry-review').disabled = busy;
}
function render() {
  renderPreview();
  renderRecord();
  updateControls();
}
function setBusy(value) {
  busy = value;
  updateControls();
}
function populateRecords(list) {
  records = list;
  $('review-record').replaceChildren(
    option('', 'New blank intake'),
    ...records.map((r) => {
      const c = CASES.find((item) => item.id === r.caseId);
      return option(
        r.id,
        (c?.name || r.caseId) + ' · v' + r.version + ' · ' + (stateLabels[r.state] || r.state),
      );
    }),
  );
  $('review-record').value = record?.id || '';
}
function chooseRecord(next) {
  latestUnverified = null;
  record = next;
  $('review-return-reason').value = '';
  chooseInput(record);
  $('review-record').value = record?.id || '';
  clearAudit();
  render();
}
function applyConfirmedRecord(next) {
  const previous = records.filter((r) => r.id !== next.id);
  populateRecords([next, ...previous]);
  chooseRecord(next);
}
function markLatestUnverified(historical, label) {
  latestUnverified = {
    id: historical.id,
    minVersion: historical.version,
    history: label + ' was recorded at historical version ' + historical.version + '.',
  };
  record = null;
  populateRecords([]);
  chooseInput(null);
  clearAudit();
  render();
}
async function refreshLatestReplay() {
  const unresolved = latestUnverified;
  if (!unresolved) return;
  const response = await request('/records/' + encodeURIComponent(unresolved.id));
  const next = response?.record;
  if (
    !next ||
    next.id !== unresolved.id ||
    !Number.isSafeInteger(next.version) ||
    next.version < unresolved.minVersion ||
    !Object.hasOwn(stateLabels, next.state)
  ) {
    throw new RequestFailure('The service did not confirm a current record snapshot.');
  }
  applyConfirmedRecord(next);
  setMessage(
    unresolved.history +
      ' Latest server-confirmed version ' +
      next.version +
      ' · ' +
      stateLabels[next.state] +
      '.',
  );
}
function reportUnverifiedReplay() {
  setMessage(
    latestUnverified.history +
      ' The latest state could not be verified. Use Refresh latest record before continuing.',
    true,
  );
}
async function refreshRecords(preferred = record?.id) {
  const data = await request('/records');
  if (!Array.isArray(data.records))
    throw new RequestFailure('The service did not return a record list.');
  populateRecords(data.records);
  if (preferred && records.some((r) => r.id === preferred)) {
    const current = await request('/records/' + encodeURIComponent(preferred));
    if (!current.record)
      throw new RequestFailure('The service did not return the requested record.');
    chooseRecord(current.record);
  } else chooseRecord(null);
}
function clearSession() {
  bearer = null;
  actor = null;
  pending = null;
  latestUnverified = null;
  record = null;
  records = [];
  $('review-return-reason').value = '';
  $('review-interface').hidden = true;
  $('review-actor').hidden = true;
  $('review-actor').textContent = '';
  $('review-token').value = '';
  populateRecords([]);
  chooseInput(null);
  clearAudit();
  render();
}
async function connect(event) {
  event.preventDefault();
  if (busy || pending || !localOrigin) return;
  const newToken = $('review-token').value.trim();
  const selectedId = record?.id || latestUnverified?.id;
  $('review-token').value = '';
  if (!newToken) {
    setMessage('Enter the local operator-provided demo token.', true);
    return;
  }
  clearSession();
  bearer = newToken;
  setBusy(true);
  setMessage('');
  try {
    const session = await request('/session');
    const a = session.actor;
    if (
      !a ||
      typeof a.id !== 'string' ||
      typeof a.workspace !== 'string' ||
      !Array.isArray(a.roles)
    )
      throw new RequestFailure('The service did not return a valid mock actor.');
    actor = { id: a.id, workspace: a.workspace, roles: a.roles };
    $('review-actor').textContent =
      'Connected local mock actor: ' +
      actor.id +
      ' · Workspace: ' +
      actor.workspace +
      ' · Roles: ' +
      actor.roles.join(', ');
    $('review-actor').hidden = false;
    $('review-interface').hidden = false;
    await refreshRecords(selectedId);
    setMessage('Actor connected. The service confirmed the local workspace and roles.');
  } catch (error) {
    clearSession();
    setMessage(error.message, true);
  } finally {
    setBusy(false);
    render();
  }
}
async function mutate(path, method, body, label) {
  if (busy || !actor || pending || latestUnverified) return;
  pending = { path, method, body, key: crypto.randomUUID(), actorId: actor.id, label };
  await dispatchPending();
}
async function dispatchPending() {
  if (!pending || busy || pending.actorId !== actor?.id) return;
  const operation = pending;
  setBusy(true);
  setMessage('Waiting for the local service to confirm ' + operation.label + '…');
  try {
    const response = await request(operation.path, operation);
    if (!response.record)
      throw new RequestFailure('The service returned no record confirmation.', {
        uncertain: true,
      });
    pending = null;
    const next = response.record;
    if (response.replayed) {
      // The replay receipt describes the original commit, not the current record.
      // Remove every stale approval and mutation affordance before requesting latest state.
      markLatestUnverified(next, operation.label);
      try {
        await refreshLatestReplay();
      } catch {
        reportUnverifiedReplay();
      }
      return;
    }
    applyConfirmedRecord(next);
    if (next.state === 'HOLD' && next.decisionObject?.holdKind === 'REVIEW_CAPACITY')
      setMessage(
        'HOLD · ' + next.holdReason + ' Recorded at version ' + next.version + '.',
        true,
      );
    else setMessage(operation.label + ' confirmed · record version ' + next.version + '.');
  } catch (error) {
    if (!error.uncertain) pending = null;
    setMessage(
      (error.code ? error.code + ' · ' : '') +
        error.message +
        (error.uncertain
          ? ' No local success has been assumed. Retry the exact pending request.'
          : ''),
      true,
    );
  } finally {
    setBusy(false);
    render();
  }
}
function currentPath(suffix = '') {
  return '/records/' + encodeURIComponent(record.id) + suffix;
}
function save() {
  const data = inputState();
  if (!data.caseId) return;
  if (!record) return mutate('/records', 'POST', data, 'Fictional intake saved');
  return mutate(
    currentPath(),
    'PATCH',
    {
      expectedVersion: record.version,
      assumptions: data.assumptions,
      policyVersions: data.policyVersions,
    },
    'Changed intake saved; former review invalidated',
  );
}
async function inspectExport(download) {
  if (!record || busy || pending || latestUnverified) return;
  setBusy(true);
  setMessage('');
  try {
    const data = await request(currentPath('/export'));
    if (
      data?.record?.id !== record.id ||
      !Array.isArray(data.events) ||
      data.chain?.valid !== true
    )
      throw new RequestFailure(
        'The exported chain was not verified by the service. Do not use it.',
      );
    if (data.record.version !== record.version) {
      populateRecords([data.record, ...records.filter((r) => r.id !== record.id)]);
      chooseRecord(data.record);
    }
    exportData = data;
    $('chain-status').textContent =
      'Local chain verified · ' +
      data.chain.eventCount +
      ' events · head ' +
      data.chain.headHash;
    $('audit-events').replaceChildren(
      ...data.events.map((event) => {
        const li = node('li', '#' + event.sequence + ' · ' + event.eventType);
        li.append(
          node('span', event.actorId + ' · ' + event.at),
          node('span', 'Hash: ' + event.hash),
        );
        const returned =
          event.eventType === 'RETURNED' ? event.projection?.returnReview : null;
        if (returned && isReturnReason(returned.reasonCode))
          li.append(node('span', 'Clarification: ' + RETURN_REASONS[returned.reasonCode]));
        return li;
      }),
    );
    $('audit-json').textContent = JSON.stringify(exportData, null, 2);
    $('audit-details').hidden = false;
    if (download) {
      const objectUrl = URL.createObjectURL(
        new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }),
      );
      const a = node('a');
      a.href = objectUrl;
      a.download = 'fictional-decision-audit-v' + data.record.version + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  } catch (error) {
    clearAudit();
    setMessage(error.message, true);
  } finally {
    setBusy(false);
    render();
  }
}

for (const c of CASES) $('review-case').append(option(c.id, c.name));
for (const [code, label] of Object.entries(RETURN_REASONS))
  $('review-return-reason').append(option(code, label));
$('review-return-reason').addEventListener('change', updateControls);
for (const [key, name] of Object.entries(FIELD_NAMES)) {
  const wrap = node('div', undefined, 'field');
  const label = node('label', name);
  label.htmlFor = 'review-fact-' + key;
  const select = node('select');
  select.id = label.htmlFor;
  for (const [value, text] of values[key] || tri) select.append(option(value, text));
  wrap.append(label, select);
  $('review-assumptions').append(wrap);
  select.addEventListener('change', render);
}
for (const key of ['case', 'vendor', 'data', 'rules'])
  $('review-' + key).addEventListener('change', render);
$('review-login').addEventListener('submit', connect);
$('disconnect-review').addEventListener('click', () => {
  const uncertain = Boolean(pending || latestUnverified);
  clearSession();
  setMessage(
    uncertain
      ? 'Disconnected. Prior mutation outcome not confirmed; reconnect and ' +
          'refresh records before making another change.'
      : 'Disconnected. No token is stored in the browser.',
  );
});
$('new-review').addEventListener('click', () => {
  chooseRecord(null);
  setMessage('Blank fictional intake. No server record created yet.');
});
$('refresh-review').addEventListener('click', async () => {
  if (record && !unchanged()) {
    setMessage(
      'Unsaved edits would be lost. Save changes or start a new blank intake first.',
      true,
    );
    return;
  }
  setBusy(true);
  try {
    if (latestUnverified) {
      await refreshLatestReplay();
    } else {
      await refreshRecords();
      setMessage('Server-confirmed records refreshed.');
    }
  } catch (error) {
    if (latestUnverified) reportUnverifiedReplay();
    else setMessage(error.message, true);
  } finally {
    setBusy(false);
  }
});
$('review-record').addEventListener('change', async () => {
  const selected = $('review-record').value;
  if (record && !unchanged()) {
    $('review-record').value = record.id;
    setMessage(
      'Save changes or start a new blank intake before loading another record.',
      true,
    );
    return;
  }
  if (!selected) {
    chooseRecord(null);
    return;
  }
  setBusy(true);
  try {
    const data = await request('/records/' + encodeURIComponent(selected));
    if (!data.record) throw new RequestFailure('No record returned.');
    chooseRecord(data.record);
    setMessage('Server-confirmed version ' + data.record.version + ' loaded.');
  } catch (error) {
    $('review-record').value = record?.id || '';
    setMessage(error.message, true);
  } finally {
    setBusy(false);
  }
});
$('save-review').addEventListener('click', save);
$('submit-review').addEventListener('click', () =>
  mutate(
    currentPath('/submit'),
    'POST',
    { expectedVersion: record.version },
    'Independent review requested',
  ),
);
$('approve-review').addEventListener('click', () =>
  mutate(
    currentPath('/review'),
    'POST',
    { expectedVersion: record.version, decision: 'APPROVE' },
    'Independent approval',
  ),
);
$('return-review').addEventListener('click', () =>
  mutate(
    currentPath('/review'),
    'POST',
    {
      expectedVersion: record.version,
      decision: 'RETURN',
      reasonCode: $('review-return-reason').value,
    },
    'Returned for clarification',
  ),
);
$('publish-review').addEventListener('click', () =>
  mutate(
    currentPath('/publish'),
    'POST',
    { expectedVersion: record.version },
    'Approved version recorded locally',
  ),
);
$('inspect-chain').addEventListener('click', () => inspectExport(false));
$('export-chain').addEventListener('click', () => inspectExport(true));
$('retry-review').addEventListener('click', dispatchPending);
chooseInput(null);
render();
if (localOrigin) {
  request('/health', { noAuth: true })
    .then((response) => {
      if (response?.status !== 'LOCAL_RESEARCH')
        throw new RequestFailure('Local review service status is unverified.');
      healthReady = true;
      $('workflow-health').textContent =
        'Local service reachable. Connect a mock actor to open the review workspace.';
      $('workflow-offline').hidden = true;
      $('review-login').hidden = false;
      updateControls();
    })
    .catch(() => {
      $('workflow-health').textContent =
        'Local review service unavailable. Browser-only classifier remains available.';
    });
} else {
  $('workflow-health').textContent =
    'Public browser-only preview. Local review service is not deployed to this website.';
}
