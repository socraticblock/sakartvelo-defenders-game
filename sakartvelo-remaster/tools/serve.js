#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — local static server
   -----------------------------------------------------------------------------
   For browser review and for the browser suites. No dependencies, no caching,
   no cleverness: it serves the repository root and nothing else.

   It refuses path traversal, refuses anything outside the root, and reports the
   real status of every request so that a missing asset shows up as a 404 in a
   test rather than as a silent empty body.

   Usage:  node tools/serve.js [port]
   ========================================================================== */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_PORT = 8123;

const TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
});

function contentType(file) {
  return TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/* Resolve a request path inside the root, or return null. A request that
   escapes the root is refused rather than normalised into something else. */
function resolveInsideRoot(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch (_) {
    return null;
  }
  if (decoded === '' || decoded === '/') decoded = '/game.html';

  const candidate = path.resolve(ROOT, '.' + decoded);
  const rootWithSep = ROOT + path.sep;
  if (candidate !== ROOT && !candidate.startsWith(rootWithSep)) return null;
  return candidate;
}

function createServer() {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      res.end('Method not allowed');
      return;
    }

    const file = resolveInsideRoot(req.url || '/');
    if (!file) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(file, (statError, stats) => {
      if (statError || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const headers = {
        'Content-Type': contentType(file),
        'Content-Length': String(stats.size),
        'Cache-Control': 'no-store',
      };
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file).pipe(res);
    });
  });
}

function listen(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: address && typeof address === 'object' ? address.port : port });
    });
  });
}

module.exports = { createServer, listen, ROOT };

if (require.main === module) {
  const requested = Number.parseInt(process.argv[2] || String(DEFAULT_PORT), 10);
  const port = Number.isFinite(requested) ? requested : DEFAULT_PORT;
  listen(port).then(({ port: actual }) => {
    console.log('serving ' + ROOT);
    console.log('  http://127.0.0.1:' + actual + '/game.html');
  }).catch((error) => {
    console.error('serve failed: ' + String((error && error.message) || error));
    process.exit(1);
  });
}
