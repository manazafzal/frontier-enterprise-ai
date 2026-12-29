import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './worker.mjs';
import { memoryStore } from './server-core.mjs';
const root = dirname(fileURLToPath(import.meta.url)),
  store = memoryStore();
const mime = {
  '.json': 'application/json;charset=utf-8',
  '.html': 'text/html;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.mjs': 'application/javascript;charset=utf-8',
  '.js': 'application/javascript;charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:8787');
    if (url.pathname.startsWith('/api/frontier/')) {
      const r = await handle(
        new Request(url, {
          method: req.method,
          headers: req.headers,
          ...(req.method === 'POST' ? { body: req, duplex: 'half' } : {}),
        }),
        process.env,
        { local: true, store },
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405);
      res.end();
      return;
    }
    if (url.pathname === '/') {
      res.writeHead(302, { Location: '/frontier/' });
      res.end();
      return;
    }
    let folder, rel;
    if (url.pathname.startsWith('/decision-register/')) {
      folder = resolve(root, 'web/decision-register');
      rel = url.pathname.slice('/decision-register/'.length);
    } else if (url.pathname.startsWith('/frontier/')) {
      folder = resolve(root, 'web');
      rel = url.pathname.slice(10);
    } else if (url.pathname.startsWith('/run/')) {
      folder = resolve(root, 'supporting-browser');
      rel = url.pathname.slice(5);
    } else {
      res.writeHead(404);
      res.end('Not bundled in local source; use public portfolio for full visual assets.');
      return;
    }
    let path = resolve(folder, rel || 'index.html');
    if (rel.endsWith('/')) path = resolve(path, 'index.html');
    if (!path.startsWith(folder + '/') || !mime[extname(path)]) {
      res.writeHead(404);
      res.end();
      return;
    }
    const data = await readFile(path);
    res.writeHead(200, {
      'content-type': mime[extname(path)],
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not available');
  }
});
server.listen(8787, '127.0.0.1', () =>
  console.log('Local applications: http://127.0.0.1:8787/frontier/'),
);
