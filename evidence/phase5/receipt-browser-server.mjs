// Isolated test-only HTTP server, not a production route or key issuer.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createEphemeralReceiptSigner } from '../../apps/agent-receipt.mjs';
const signer = createEphemeralReceiptSigner();
const hash = (text) => createHash('sha256').update(text).digest('hex');
const env = await signer.sign({
  v: 1, tenant: 'browser-test', actor: 'test-actor', action: 'catalog_lookup',
  requestHash: hash('test request'), resultHash: hash('test response'),
  decision: 'ALLOW', nonce: null, idempotencyKey: 'test-action',
  at: '2026-12-29T01:30:00.000Z',
});
const prefix = '/frontier/agent-gateway/verify/';
const files = {
  [prefix]: ['index.html', 'text/html; charset=utf-8'],
  [prefix + 'verify.css']: ['verify.css', 'text/css; charset=utf-8'],
  [prefix + 'verify.mjs']: ['verify.mjs', 'text/javascript; charset=utf-8'],
  [prefix + 'receipt-format.mjs']: ['receipt-format.mjs', 'text/javascript; charset=utf-8'],
  [prefix + 'historical-receipt.json']: ['historical-receipt.json', 'application/json'],
};
const server = createServer(async (req, res) => {
  const path = req.url;
  if (path === '/api/frontier/v1/agent-gateway/public-key' || path === '/test/envelope') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(path === '/test/envelope' ? env : signer.publicKey()));
  } else if (path === '/frontier/frontier.css') {
    res.writeHead(200, { 'content-type': 'text/css' });
    res.end(await readFile(new URL('../../web/frontier.css', import.meta.url)));
  } else if (Object.hasOwn(files, path)) {
    const [file, mime] = files[path];
    res.writeHead(200, { 'content-type': mime });
    res.end(await readFile(new URL('../../web/agent-gateway/verify/' + file, import.meta.url)));
  } else { res.writeHead(404); res.end(); }
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
