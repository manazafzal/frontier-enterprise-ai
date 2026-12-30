import { verifyReceipt, validPublicMaterial } from './receipt-format.mjs';

const HISTORICAL_KEY = Object.freeze({
  algorithm: 'Ed25519',
  keyId: '19fbed37f87b6ba6c700b83c4c326e038a484dd46e57cd41f58417c561b3700a',
  publicKey: '7q0Z9Su2R9LzAf-O6Gn62wrGBrQdj_TgU2qt3OWHr_I',
});
const $ = (id) => document.getElementById(id);
const source = $('key-source');
const text = $('receipt');
const result = $('verification');
const decoded = $('decoded');
let trusted = null;
let revision = 0;
let receiptRevision = 0;
let historical = null;

function setResult(state, message, receipt) {
  result.dataset.state = state;
  result.textContent = message;
  decoded.hidden = !receipt;
  decoded.textContent = receipt ? JSON.stringify(receipt, null, 2) : '';
}

function buttons() {
  $('verify').disabled = !trusted;
  $('tamper').disabled = !trusted;
}
function setKey(key, label) {
  trusted = key;
  $('key-status').textContent = label;
  $('key-id').textContent = key?.keyId ?? '—';
  $('key-material').textContent = key?.publicKey ?? '—';
  buttons();
}
async function loadExample() {
  if (!historical) {
    const response = await fetch('./historical-receipt.json', {
      cache: 'no-store', mode: 'same-origin', redirect: 'error',
    });
    if (!response.ok) throw Error('Historical example unavailable');
    const value = await response.json();
    // Never trust the public key from the fixture: compare to page-pinned material.
    if (!validPublicMaterial(value.publicMaterial) ||
      value.publicMaterial.keyId !== HISTORICAL_KEY.keyId ||
      value.publicMaterial.publicKey !== HISTORICAL_KEY.publicKey)
      throw Error('Historical key does not match page pin');
    const checked = await verifyReceipt(value.envelope, HISTORICAL_KEY);
    if (!checked.verified) throw Error(checked.reason);
    historical = value.envelope;
  }
  return historical;
}

async function selectTrustedSource(restore = false) {
  const version = ++revision;
  const inputVersion = receiptRevision;
  setKey(null, 'Loading selected trust source…');
  setResult('', 'Awaiting verification.');
  try {
    if (source.value === 'historical') {
      const example = await loadExample();
      if (version !== revision) return;
      setKey(HISTORICAL_KEY, 'Pinned recorded Gateway key · actual local synthetic action receipt');
      if (restore && inputVersion === receiptRevision) text.value = JSON.stringify(example, null, 2);
    } else {
      const response = await fetch('/api/frontier/v1/agent-gateway/public-key', {
        method: 'GET', cache: 'no-store', mode: 'same-origin', redirect: 'error',
        credentials: 'same-origin', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error('Gateway key unavailable');
      const key = await response.json();
      if (!validPublicMaterial(key)) throw Error('Gateway key schema rejected');
      if (version !== revision) return;
      setKey(key, 'Configured same-origin Gateway key · no fallback to historical key');
    }
  } catch (error) {
    if (version !== revision) return;
    setKey(null, 'Selected key unavailable: ' + error.message);
    setResult('invalid', 'Verification disabled. No other key was substituted.');
  }
}

async function runVerification({ tamper = false } = {}) {
  if (!trusted) return;
  const version = ++revision;
  const key = trusted;
  let envelope;
  try { envelope = JSON.parse(text.value); } catch {
    setResult('invalid', 'NOT VERIFIED · malformed envelope JSON');
    return;
  }
  if (tamper) {
    // Change exactly one ASCII character in the action value; leave the key
    // and signature unchanged. This keeps valid JSON while changing its bytes.
    const match = /"action":"([A-Za-z0-9_.:-])/.exec(envelope?.receiptJson ?? '');
    if (!match) {
      setResult('invalid', 'Cannot run one-character test: action field not found');
      return;
    }
    const index = match.index + '"action":"'.length;
    const before = envelope.receiptJson;
    const changed = before.slice(0, index) + (before[index] === 'X' ? 'Y' : 'X') + before.slice(index + 1);
    envelope = { ...envelope, receiptJson: changed };
    text.value = JSON.stringify(envelope, null, 2);
  }
  const checked = await verifyReceipt(envelope, key);
  if (version !== revision) return;
  if (checked.verified) {
    setResult('valid', 'VERIFIED · ' + checked.reason, checked.receipt);
  } else {
    setResult('invalid', (tamper ? 'TAMPER REJECTED' : 'NOT VERIFIED') + ' · ' + checked.reason);
  }
}
source.addEventListener('change', () => selectTrustedSource());
$('historical').addEventListener('click', () => {
  source.value = 'historical';
  selectTrustedSource(true);
});
$('verify').addEventListener('click', () => runVerification());
$('tamper').addEventListener('click', () => runVerification({ tamper: true }));
text.addEventListener('input', () => {
  receiptRevision++;
  if (trusted) {
    revision++;
    setResult('', 'Receipt changed. Verify again before trusting it.');
  }
});
selectTrustedSource(true);
