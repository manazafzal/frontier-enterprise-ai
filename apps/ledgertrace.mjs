const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const GENESIS = '0'.repeat(64);
const KEYS = [
  'accountId',
  'eventId',
  'type',
  'quantity',
  'unitPriceCents',
  'deltaCents',
  'referenceId',
];
function integer(x, min = 0) {
  return Number.isSafeInteger(x) && x >= min;
}
function bounded(n) {
  if (n > MAX || n < -MAX) throw Error('safe-integer monetary bound exceeded');
  return Number(n);
}
function exactKeys(obj, keys) {
  return (
    obj &&
    Object.getPrototypeOf(obj) === Object.prototype &&
    Object.keys(obj).length === keys.length &&
    keys.every((k) => Object.hasOwn(obj, k))
  );
}
export function normalize(raw) {
  if (
    !raw ||
    Object.getPrototypeOf(raw) !== Object.prototype ||
    !ID.test(raw.accountId ?? '') ||
    !ID.test(raw.eventId ?? '') ||
    typeof raw.accountId !== 'string' ||
    typeof raw.eventId !== 'string'
  )
    throw Error('invalid account or event ID');
  if (raw.type === 'usage') {
    if (
      !exactKeys(raw, ['accountId', 'eventId', 'type', 'quantity', 'unitPriceCents']) ||
      !integer(raw.quantity, 1) ||
      !integer(raw.unitPriceCents, 0)
    )
      throw Error('invalid usage quantity or integer unit cents');
    return {
      ...raw,
      deltaCents: bounded(BigInt(raw.quantity) * BigInt(raw.unitPriceCents)),
      referenceId: '',
    };
  }
  if (raw.type === 'adjustment') {
    if (
      !exactKeys(raw, ['accountId', 'eventId', 'type', 'deltaCents', 'referenceId']) ||
      !integer(raw.deltaCents, -Number.MAX_SAFE_INTEGER) ||
      raw.deltaCents === 0 ||
      typeof raw.referenceId !== 'string' ||
      !ID.test(raw.referenceId)
    )
      throw Error('invalid adjustment cents or reference');
    return { ...raw, quantity: 0, unitPriceCents: 0 };
  }
  throw Error('unsupported event type');
}
// Strict ID alphabet, integer fields and delimiter make the canonical byte encoding unambiguous.
const payload = (e) => KEYS.map((k) => String(e[k])).join('|');
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function hashInput(previousHash, seq, e, balance) {
  return ['ledgertrace-v1', previousHash, seq, payload(e), balance].join('|');
}
export class Ledger {
  #accounts = new Map();
  #lock = Promise.resolve();
  async append(raw) {
    // Serialize local research store requests; database uses per-account transactional row lock.
    const earlier = this.#lock;
    let release;
    this.#lock = new Promise((r) => (release = r));
    await earlier;
    try {
      return await this.#append(raw);
    } finally {
      release();
    }
  }
  async #append(raw) {
    const e = normalize(raw);
    let state = this.#accounts.get(e.accountId);
    if (!state) {
      state = { balance: 0, head: GENESIS, events: [], byId: new Map() };
    }
    const old = state.byId.get(e.eventId);
    if (old) {
      if (payload(old) !== payload(e)) throw Error('event ID conflict: different payload');
      return { status: 'DUPLICATE', ...structuredClone(old) };
    }
    if (e.type === 'adjustment' && state.byId.get(e.referenceId)?.type !== 'usage')
      throw Error('adjustment reference must be existing usage in same account');
    const balance = bounded(BigInt(state.balance) + BigInt(e.deltaCents));
    const seq = state.events.length + 1,
      previousHash = state.head;
    const hash = await sha(hashInput(previousHash, seq, e, balance));
    const accepted = { ...e, seq, previousHash, hash, balanceCents: balance };
    state.balance = balance;
    state.head = hash;
    state.events.push(accepted);
    state.byId.set(e.eventId, accepted);
    this.#accounts.set(e.accountId, state);
    return { status: 'ACCEPTED', ...structuredClone(accepted) };
  }
  snapshot() {
    return [...this.#accounts].map(([accountId, s]) => ({
      accountId,
      balanceCents: s.balance,
      head: s.head,
      events: structuredClone(s.events),
    }));
  }
}
export async function verify(account) {
  try {
    if (
      !exactKeys(account, ['accountId', 'balanceCents', 'head', 'events']) ||
      typeof account.accountId !== 'string' ||
      !ID.test(account.accountId) ||
      !Array.isArray(account.events)
    )
      return false;
    let prev = GENESIS,
      balance = 0,
      seq = 0;
    const prior = new Map();
    for (const e of account.events) {
      if (
        !exactKeys(e, [...KEYS, 'seq', 'previousHash', 'hash', 'balanceCents']) ||
        e.accountId !== account.accountId ||
        prior.has(e.eventId)
      )
        return false;
      const raw =
        e.type === 'usage'
          ? {
              accountId: e.accountId,
              eventId: e.eventId,
              type: e.type,
              quantity: e.quantity,
              unitPriceCents: e.unitPriceCents,
            }
          : {
              accountId: e.accountId,
              eventId: e.eventId,
              type: e.type,
              deltaCents: e.deltaCents,
              referenceId: e.referenceId,
            };
      const normalized = normalize(raw);
      if (KEYS.some((key) => normalized[key] !== e[key])) return false;
      if (e.type === 'adjustment' && prior.get(e.referenceId)?.type !== 'usage') return false;
      balance = bounded(BigInt(balance) + BigInt(e.deltaCents));
      seq++;
      if (
        e.seq !== seq ||
        e.previousHash !== prev ||
        e.balanceCents !== balance ||
        e.hash !== (await sha(hashInput(prev, seq, e, balance)))
      )
        return false;
      prev = e.hash;
      prior.set(e.eventId, e);
    }
    return balance === account.balanceCents && prev === account.head;
  } catch {
    return false;
  }
}
export function fixture() {
  const recurring = {
    accountId: 'TENANT-A',
    eventId: 'usage-1',
    type: 'usage',
    quantity: 121,
    unitPriceCents: 19,
  };
  return {
    events: [
      ...Array.from({ length: 32 }, () => ({ ...recurring })),
      {
        accountId: 'TENANT-A',
        eventId: 'usage-2',
        type: 'usage',
        quantity: 10,
        unitPriceCents: 150,
      },
      {
        accountId: 'TENANT-A',
        eventId: 'credit-1',
        type: 'adjustment',
        deltaCents: -299,
        referenceId: 'usage-2',
      },
      {
        accountId: 'TENANT-B',
        eventId: 'usage-1',
        type: 'usage',
        quantity: 3,
        unitPriceCents: 50,
      },
    ],
    invoices: [
      { accountId: 'TENANT-A', totalCents: 3500 },
      { accountId: 'TENANT-B', totalCents: 151 },
    ],
  };
}
export async function run(input = {}) {
  try {
    if (
      input === null ||
      typeof input !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Object.keys(input).some((key) => !['mode', 'events', 'invoices'].includes(key))
    )
      throw Error('Expected an object with billing data or a demo request');
    const supplied = Object.hasOwn(input, 'events') || Object.hasOwn(input, 'invoices');
    const bundled = !supplied && (input.mode === undefined || input.mode === 'fixture');
    if (!bundled && (input.mode === 'fixture' || !Array.isArray(input.events)))
      throw Error('Supply billing events or request a separate demo without caller data');
    const { events, invoices = [] } = bundled ? fixture() : input;
    if (
      !Array.isArray(events) ||
      events.length < 1 ||
      events.length > 2000 ||
      !Array.isArray(invoices) ||
      invoices.length > 2000
    )
      throw Error('provide 1–2000 events and at most 2000 invoices');
    const ledger = new Ledger(),
      outcomes = [];
    for (const e of events) {
      try {
        outcomes.push(await ledger.append(e));
      } catch (err) {
        outcomes.push({
          status: 'REJECTED',
          accountId: e?.accountId ?? null,
          eventId: e?.eventId ?? null,
          reason: err.message,
        });
      }
    }
    const accounts = ledger.snapshot(),
      seen = new Set(),
      reconciliation = [];
    for (const invoice of invoices) {
      if (
        !exactKeys(invoice, ['accountId', 'totalCents']) ||
        typeof invoice.accountId !== 'string' ||
        !ID.test(invoice.accountId) ||
        !integer(invoice.totalCents, -Number.MAX_SAFE_INTEGER) ||
        seen.has(invoice.accountId)
      )
        throw Error('invalid or duplicate invoice');
      seen.add(invoice.accountId);
      const account = accounts.find((a) => a.accountId === invoice.accountId);
      const discrepancy = account
        ? bounded(BigInt(invoice.totalCents) - BigInt(account.balanceCents))
        : null;
      reconciliation.push({
        accountId: invoice.accountId,
        invoiceCents: invoice.totalCents,
        ledgerCents: account?.balanceCents ?? null,
        discrepancyCents: discrepancy,
        status: discrepancy === 0 ? 'MATCH' : 'REVIEW',
      });
    }
    for (const account of accounts)
      if (!seen.has(account.accountId))
        reconciliation.push({
          accountId: account.accountId,
          ledgerCents: account.balanceCents,
          invoiceCents: null,
          discrepancyCents: null,
          status: 'MISSING INVOICE',
        });
    const verified = (await Promise.all(accounts.map(verify))).every(Boolean);
    const accepted = outcomes.filter((o) => o.status === 'ACCEPTED').length,
      duplicates = outcomes.filter((o) => o.status === 'DUPLICATE').length,
      rejected = outcomes.filter((o) => o.status === 'REJECTED').length,
      matches = reconciliation.filter((r) => r.status === 'MATCH').length;
    const decision =
      verified &&
      rejected === 0 &&
      reconciliation.length > 0 &&
      matches === reconciliation.length
        ? 'PASS'
        : 'REVIEW';
    return {
      decision,
      summary:
        decision === 'PASS'
          ? 'All provided account statements reconcile exactly.'
          : 'Review required: mismatched/missing invoice, rejected event or ledger integrity failure.',
      metrics: {
        accepted,
        duplicates,
        rejected,
        accounts: accounts.length,
        matchedInvoices: matches,
        reconciliationExceptions: reconciliation.length - matches,
        hashChainVerified: verified,
      },
      details: {
        provenance: bundled ? 'BUNDLED FIXTURE' : 'CALLER SUPPLIED',
        storage: 'Isolated in-memory computation per request',
        outcomes,
        accounts,
        reconciliation,
      },
      limitations: [
        'Server-side local research simulation: no invoice is posted, charged or paid.',
        'SHA-256 linkage detects edits relative to a trusted head; it is not a ' +
          'signature or proof against privileged rehash/truncation. The PostgreSQL ' +
          'migration is a proposed durable implementation, not proof of live DB ' +
          'persistence.',
        'Unit prices and usage are caller-provided; billing contract, FX, tax, ' +
          'rounding policies and legal/accounting approval are not validated.',
      ],
    };
  } catch (e) {
    return {
      decision: 'BLOCK',
      summary: 'Invalid or unsupported billing evidence.',
      metrics: {},
      details: { code: 'VALIDATION_FAILED', reason: e.message },
      limitations: ['No live ledger changes were made.'],
    };
  }
}
