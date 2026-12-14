// The camera test page, headless: a fake camera (Chrome's test pattern) stands in for the headset cameras, IWER for the headset.
// Checks the detectors on a frame holding the poster's own QR code and an ArUco marker, the ordinary-page camera path and the
// passthrough path (session with camera-access asked for, camera opened inside it, the report).   node test/camtest.cjs
const fs = require('fs'), path = require('path'), http = require('http');
const LA = process.env.LOCALAPPDATA;
const DIRS = ['mdvr-build', 'ink2latex-deps'];
const req = (m) => { for (const d of DIRS) { const p = path.join(LA, d, 'node_modules', m); if (fs.existsSync(p)) return require(p); } return require(m); };
const puppeteer = req('puppeteer-core');
const IWER = DIRS.map((d) => path.join(LA, d, 'node_modules', 'iwer', 'build', 'iwer.min.js')).find((p) => fs.existsSync(p));
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/iwer.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(fs.readFileSync(IWER)); return; }
  const f = path.join(ROOT, u);
  if (!fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  let body = fs.readFileSync(f);
  if (u === '/camera-test.html') body = body.toString().replace('<head>', () => '<head><script src="/iwer.js"></script><script>window.__dev = new IWER.XRDevice(IWER.metaQuest3); window.__dev.installRuntime({forceInstall:true});</script>');
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(body);
}).listen(0, '127.0.0.1');
let fail = 0; const ok = (name, cond, info = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) fail++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await new Promise((r) => srv.once('listening', r));
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--user-data-dir=${path.join(LA, 'Temp', 'camt-' + Date.now())}`] });
  const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  await p.goto(base + 'camera-test.html', { waitUntil: 'load' }); await wait(800);
  // a frame with the poster's QR code and ArUco marker 7, as a camera would see them
  const r = await p.evaluate(async (qrUrl) => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d');
    x.fillStyle = '#888'; x.fillRect(0, 0, 1280, 720); x.fillStyle = '#fff'; x.fillRect(60, 120, 470, 470); x.fillRect(700, 140, 440, 440);
    x.drawImage(await load(qrUrl), 80, 140, 430, 430);
    const svg = document.querySelector('#marker svg').outerHTML;
    x.drawImage(await load('data:image/svg+xml;base64,' + btoa(svg)), 740, 180, 360, 360);
    c.videoWidth = 1280; c.videoHeight = 720;
    const d = await window.__cam.detect(c);
    return { markers: d.markers.map((m) => m.dict + ':' + m.id), qrs: d.qrs.map((q) => q.text), ms: d.ms };
  }, base + 'test/qr-poster-qa.png');
  ok('the detector reads the poster\'s QR code', r.qrs.includes('https://metriqs.eu/poster-qa.html'), JSON.stringify(r));
  ok('the detector finds ArUco marker 7 (36h12), and nothing in the QR code', r.markers.includes('36h12:7') && r.markers.every((m) => m === '36h12:7'), JSON.stringify(r.markers));
  // the ordinary page with a (fake) camera
  await p.click('#camBtn'); await wait(2500);
  let rep = await p.$eval('#rep', (e) => e.textContent);
  ok('ordinary page: getUserMedia works and the settings are reported', /getUserMedia: ok/.test(rep) && /settings: \{/.test(rep), rep.split('\n').filter((l) => /getUserMedia|cameras/.test(l)).join(' | '));
  ok('detections run on the live picture', /detections\/s/.test(rep) || (await p.evaluate(() => document.getElementById('ov').width)) > 0);
  await p.click('#stopBtn');
  // passthrough
  await p.click('#xrBtn'); await wait(3500);
  rep = await p.$eval('#rep', (e) => e.textContent);
  ok('passthrough: the session starts (camera-access asked for)', /session started with optional features/.test(rep), rep.split('\n').filter((l) => /session|camera-access/.test(l)).join(' | '));
  ok('inside the session the camera opens and new frames arrive', /in session, getUserMedia: ok/.test(rep) && (await p.evaluate(() => window.__cam.xr.det)) > 0, JSON.stringify(await p.evaluate(() => ({ det: window.__cam.xr.det, cam: window.__cam.xr.camFrames, frames: window.__cam.xr.frames }))));
  ok('raw camera access is reported (yes or no)', /raw camera access \(XRView.camera\): (yes|no)/.test(rep));
  ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log('\n--- report ---\n' + rep);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
