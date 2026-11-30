/* Local test server for the phone app (no Dropbox needed):
     node tools/phone-dev-server.js <phone folder> [port]
   Serves phone/ (and shared/model.js as /model.js) and a tiny file API on /dev/ that stands in for the
   Dropbox app folder. Open http://127.0.0.1:<port>/?dev=1 — the page then uses /dev/ instead of Dropbox. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..');
const folder = path.resolve(process.argv[2] || path.join(SRC, '..', 'phone-dev-folder'));
const port = +process.argv[3] || 18790;
fs.mkdirSync(folder, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function inside(p) {
  const f = path.resolve(folder, '.' + path.posix.normalize('/' + String(p || '')));
  if (!f.startsWith(folder)) throw new Error('outside');
  return f;
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/dev/list') {
      const d = inside(u.searchParams.get('path'));
      if (!fs.existsSync(d)) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end('{"error_summary":"path/not_found/"}'); }
      const entries = fs.readdirSync(d, { withFileTypes: true }).map(e => {
        const st = fs.statSync(path.join(d, e.name));
        return { '.tag': e.isDirectory() ? 'folder' : 'file', name: e.name, path_lower: (u.searchParams.get('path') + '/' + e.name).toLowerCase(), rev: e.isDirectory() ? undefined : st.mtimeMs.toString(16) + st.size.toString(16), size: st.size, server_modified: st.mtime.toISOString() };
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ entries, has_more: false }));
    }
    if (u.pathname === '/dev/file') {
      const f = inside(u.searchParams.get('path'));
      if (req.method === 'GET') {
        if (!fs.existsSync(f)) { res.writeHead(409); return res.end('{"error_summary":"path/not_found/"}'); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return fs.createReadStream(f).pipe(res);
      }
      if (req.method === 'PUT') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.concat(chunks)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: path.basename(f) })); });
        return;
      }
      if (req.method === 'DELETE') {
        if (!fs.existsSync(f)) { res.writeHead(409); return res.end('{"error_summary":"path_lookup/not_found/"}'); }
        fs.unlinkSync(f); res.writeHead(200); return res.end('{}');
      }
    }
    // static: phone/ + model.js from shared/
    let p = u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname);
    let f = p === '/model.js' ? path.join(SRC, 'shared', 'model.js') : path.join(SRC, 'phone', path.posix.normalize(p));
    if (!f.startsWith(SRC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { res.writeHead(400); res.end(String(e.message)); }
}).listen(port, '127.0.0.1', () => console.log('phone dev server on http://127.0.0.1:' + port + '/?dev=1  folder ' + folder));
