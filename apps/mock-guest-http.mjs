// Bounded local proof for a guest adapter. Do not expose raw gateway methods.
import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createTypedMockWorkflow, verifyWorkflowJournal } from './typed-workflow.mjs';
const scenarios = Object.freeze({
  inventory: {
    record: { units: 17, available: true },
    fields: {
      units: { type: 'integer', minimum: 0, maximum: 500 },
      available: { type: 'boolean' },
    },
    source: 'RAG',
    accept: true,
  },
  quality: {
    record: { score: 28, passed: false },
    fields: {
      score: { type: 'integer', minimum: 0, maximum: 100 },
      passed: { type: 'boolean' },
    },
    source: 'PRIVATE_RAG',
    accept: false,
  },
  maintenance: {
    record: { days: 120, due: false },
    fields: { days: { type: 'integer', minimum: 0, maximum: 366 }, due: { type: 'boolean' } },
    source: 'RAG',
    accept: true,
  },
});
const cookieName = '__Host-mock-guest';
const mac = (secret, value) => createHmac('sha256', secret).update(value).digest('hex');
const MAX = 256,
  TTL = 3600;
const status = (res, code, body) => {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(JSON.stringify(body));
};
function getCookie(req, secret) {
  const values = (req.headers.cookie ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(cookieName + '='));
  if (values.length !== 1) return null;
  const token = values[0].slice(cookieName.length + 1),
    parts = token.split('.');
  if (
    parts.length !== 3 ||
    !/^[a-f0-9]{64}$/.test(parts[0]) ||
    !/^\d{10}$/.test(parts[1]) ||
    !/^[a-f0-9]{64}$/.test(parts[2])
  )
    return null;
  const valid = mac(secret, parts[0] + '.' + parts[1]),
    now = Math.floor(Date.now() / 1000),
    expires = Number(parts[1]);
  if (
    !timingSafeEqual(Buffer.from(parts[2], 'hex'), Buffer.from(valid, 'hex')) ||
    expires <= now ||
    expires > now + TTL
  )
    return null;
  return parts[0];
}
async function body(req) {
  if (req.headers['content-type'] !== 'application/json') throw Error('CONTENT_TYPE');
  const declared = req.headers['content-length'];
  if (!declared || !/^\d{1,3}$/.test(declared) || Number(declared) > MAX) throw Error('SIZE');
  let data = '';
  for await (const chunk of req) {
    data += chunk.toString('utf8');
    if (Buffer.byteLength(data) > MAX) throw Error('SIZE');
  }
  const parsed = JSON.parse(data);
  if (
    !parsed ||
    typeof parsed.scenario !== 'string' ||
    !Object.hasOwn(scenarios, parsed.scenario) ||
    JSON.stringify({ scenario: parsed.scenario }) !== data
  )
    throw Error('INPUT');
  return parsed.scenario;
}
function page(nonce) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Agent Gateway · fictional proof</title>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style nonce="${nonce}">
    body{font:16px system-ui,sans-serif;background:#eef2f2;color:#17252c;margin:0}
    main{max-width:800px;margin:auto;padding:2rem}h1{font-size:2rem}p{line-height:1.5}
    button{font:inherit;padding:.65rem;margin:.2rem;border:1px solid #475965;
      border-radius:.5rem;background:white;color:#17252c}
    button:focus-visible{outline:3px solid #31669c}
    section,details{background:white;padding:1rem;margin:1rem 0;border-radius:.5rem}
    pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:.8rem}
  </style><main>
  <h1>Agent Gateway: controlled workflow</h1>
  <p>Choose a fictional scenario. The system reads a fixed record, prepares an action, applies a simulated review,
  and either records a mock result or stops. There is no real human sign-off or external action.</p>
  <p>Fictional records, opaque guest identifiers, audit events and signed mock receipts
  are retained in the demo database.
  Do not enter personal or client data; uploads and free text are not accepted.</p>
  <button data-scenario="inventory">Inventory review</button>
  <button data-scenario="quality">Quality rejection</button>
  <button data-scenario="maintenance">Maintenance review</button>
  <section id="out" aria-live="polite">
    <h2 id="result">Choose a scenario.</h2>
    <p id="action"></p><p id="review"></p><p id="effect"></p>
  </section>
  <details><summary>Technical evidence (receipt and audit)</summary><pre id="technical"></pre></details></main>
  <script nonce="${nonce}">
  const result=document.getElementById('result'),action=document.getElementById('action'),
    review=document.getElementById('review'),effect=document.getElementById('effect'),
    technical=document.getElementById('technical');
  function show(data){
    technical.textContent=JSON.stringify(data,null,2);
    action.textContent='';review.textContent='';effect.textContent='';
    if(data.state==='VERIFIED'||data.state==='ABORTED'){
      const values=data.proposal.payload;
      const descriptions={
        inventory:'Record inventory count '+values.units+' and availability '+(values.available?'yes':'no')+'.',
        quality:'Record quality score '+values.score+' and pass status '+(values.passed?'yes':'no')+'.',
        maintenance:'Record '+values.days+' days until maintenance and due status '+(values.due?'yes':'no')+'.'
      };
      action.textContent='Proposed mock action: '+descriptions[data.scenario];
      if(data.state==='VERIFIED'){
        result.textContent='Verified mock action';
        review.textContent='Simulated reviewer: approved this exact proposal.';
        effect.textContent='One fictional action recorded with signed receipt. Nothing was sent externally.';
      }else{
        result.textContent='Review declined — action stopped';
        review.textContent='Simulated reviewer: rejected this proposal.';
        effect.textContent='Zero mock effects. Nothing was sent externally.';
      }
    }else{
      result.textContent=data.status==='REPLAY'?'Already ran — no repeat':
        ['LIMIT','RETAINED_LIMIT','REQUEST_LIMIT','BUSY'].includes(data.status)?'Demo capacity reached':
        'Demo unavailable or request rejected';
      effect.textContent='No automatic retry. A previous uncertain outcome must not be repeated.';
    }
  }
  document.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',async()=>{
    document.querySelectorAll('button').forEach(x=>x.disabled=true);
    result.textContent='Running fictional workflow. Cold start or storage may be unavailable.';
    action.textContent='';review.textContent='';effect.textContent='';technical.textContent='';
    try{const r=await fetch('/guest/run',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({scenario:btn.dataset.scenario})});show(await r.json());}
    catch{show({status:'UNAVAILABLE'});}
    finally{document.querySelectorAll('button').forEach(x=>x.disabled=false);}
  }));</script></html>`;
}

export function createMockGuestServer({
  origin,
  store,
  signer,
  approvalSecret,
  cookieSecret,
}) {
  const u = new URL(origin);
  if (
    u.origin !== origin ||
    !['https:', 'http:'].includes(u.protocol) ||
    (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) ||
    typeof cookieSecret !== 'string' ||
    Buffer.byteLength(cookieSecret) < 32 ||
    cookieSecret === approvalSecret ||
    typeof approvalSecret !== 'string' ||
    Buffer.byteLength(approvalSecret) < 32
  )
    throw Error('Explicit origin and distinct server secrets required');
  let running = 0,
    requestWindow = 0,
    requests = 0;
  const server = createServer(
    { requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 4096 },
    async (req, res) => {
      try {
        // Only the configured external Host is accepted. Do not infer Host/origin
        // from client-controlled Forwarded or X-Forwarded-* values.
        const hosts = req.rawHeaders.filter(
          (_, i) => i % 2 === 0 && req.rawHeaders[i].toLowerCase() === 'host',
        );
        if (hosts.length !== 1 || req.headers.host !== u.host)
          return status(res, 421, { status: 'HOST_REJECTED' });
        const minute = Math.floor(Date.now() / 60000);
        if (minute !== requestWindow) {
          requestWindow = minute;
          requests = 0;
        }
        if (++requests > 120) return status(res, 429, { status: 'REQUEST_LIMIT' });
        if (req.method === 'GET' && req.url === '/health') {
          return status(res, 200, {
            status: 'process-ready',
            storage: 'checked on admission',
            scope: 'fictional-only',
          });
        }
        if (req.method === 'GET' && req.url === '/guest') {
          const existing = getCookie(req, cookieSecret),
            guest = existing ?? randomBytes(32).toString('hex');
          const expires = Math.floor(Date.now() / 1000) + TTL,
            token = guest + '.' + expires;
          const nonce = randomBytes(18).toString('base64');
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy':
              "default-src 'none';script-src 'nonce-" +
              nonce +
              "';style-src 'nonce-" +
              nonce +
              "';connect-src 'self';base-uri 'none';frame-ancestors 'none'",
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer',
            ...(!existing
              ? {
                  'set-cookie':
                    cookieName +
                    '=' +
                    token +
                    '.' +
                    mac(cookieSecret, token) +
                    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' +
                    TTL,
                }
              : {}),
          });
          res.end(page(nonce));
          return;
        }
        if (req.method !== 'POST' || req.url !== '/guest/run')
          return status(res, 404, { status: 'NOT_FOUND' });
        if (req.headers.origin !== origin)
          return status(res, 403, { status: 'ORIGIN_REJECTED' });
        const guest = getCookie(req, cookieSecret);
        if (!guest) return status(res, 401, { status: 'SESSION_REQUIRED' });
        if (running >= 4) return status(res, 429, { status: 'BUSY' });
        let selection;
        try {
          selection = await body(req);
        } catch {
          return status(res, 400, { status: 'INVALID_REQUEST' });
        }
        if (running >= 4) return status(res, 429, { status: 'BUSY' });
        running++;
        try {
          const workflow = mac(cookieSecret, 'workflow:' + guest + ':' + selection);
          const admitted = await store.admit(guest, workflow, selection);
          if (admitted !== 'ADMITTED')
            return status(
              res,
              admitted === 'REPLAY'
                ? 409
                : ['LIMIT', 'RETAINED_LIMIT'].includes(admitted)
                  ? 429
                  : 503,
              { status: admitted, detail: 'No action dispatched; no automatic repeat.' },
            );
          const s = scenarios[selection],
            scoped = store.scope(guest, workflow);
          const capability = {
            capabilityId: selection,
            recordId: 'FIXTURE-' + selection,
            destination: 'internal-mock-review',
            reviewerId: 'simulated_independent_reviewer',
            source: s.source,
            fields: s.fields,
            projection: Object.keys(s.fields),
          };
          const w = createTypedMockWorkflow({
            workflowId: workflow,
            capability,
            record: s.record,
            identity: { tenant: 'mock_guest', actor: guest, taints: [] },
            ...scoped,
            signer,
            approvalSecret,
          });
          const p = await w.start();
          // This is fixed scenario policy, not user/model authorization or a real independent human.
          await w.review({
            reviewerId: capability.reviewerId,
            proposalHash: p.proposalHash,
            accept: s.accept,
          });
          const result = s.accept ? await w.commit() : { state: 'ABORTED' };
          const audit = await w.audit();
          if (
            !verifyWorkflowJournal(workflow, audit) ||
            w.state() !== result.state ||
            !['VERIFIED', 'ABORTED'].includes(result.state)
          )
            throw Error('Result not established');
          return status(res, 200, {
            scope: 'fixed synthetic mock; simulated reviewer; no real action',
            scenario: selection,
            state: result.state,
            proposal: p.proposal.args,
            mockActions: w.mockActions().length,
            ...(result.receipt
              ? { receipt: result.receipt, publicKey: signer.publicKey() }
              : {}),
            auditStates: audit.map((x) => x.body.state),
          });
        } catch {
          return status(res, 503, {
            status: 'UNAVAILABLE_OR_UNCERTAIN',
            detail: 'No automatic retry; static evidence remains valid.',
          });
        } finally {
          running--;
        }
      } catch {
        if (!res.headersSent) status(res, 503, { status: 'UNAVAILABLE' });
        else res.end();
      }
    },
  );
  server.maxRequestsPerSocket = 16;
  server.keepAliveTimeout = 2000;
  server.maxConnections = 32;
  return server;
}
