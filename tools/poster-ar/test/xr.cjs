// Drives the poster page in Chrome with Meta's Immersive Web Emulation Runtime (IWER, Quest 3) standing in for the headset:
// the desktop preview, then passthrough: two corners touched with the controller tip find a "paper" hung at a known place,
// a question opens its answer (pointing + trigger), touching the stack on the paper pulls it out, a BaTiO3 layer is grabbed
// and turned 20 degrees (the moire period must follow), layers pulled out and reassembled, the gap switched, hands (pinch and
// fingertip), and the poster remembered when the session starts again.
//
//   node test/xr.cjs [out dir for screenshots]
// needs iwer + puppeteer-core (in %LOCALAPPDATA%\mdvr-build and \ink2latex-deps on Peter's PCs).
const fs = require('fs'), path = require('path'), http = require('http');
const LA = process.env.LOCALAPPDATA;
const DIRS = ['mdvr-build', 'ulam-build', 'ink2latex-deps'];
const req = (m) => { for (const d of DIRS) { const p = path.join(LA, d, 'node_modules', m); if (fs.existsSync(p)) return require(p); } return require(m); };
const puppeteer = req('puppeteer-core');
const IWER = DIRS.map((d) => path.join(LA, d, 'node_modules', 'iwer', 'build', 'iwer.min.js')).find((p) => fs.existsSync(p));
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(LA, 'Temp', 'poster-ar-shots');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/iwer.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(fs.readFileSync(IWER)); return; }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  let body = fs.readFileSync(f);
  if (u === '/' || u === '/index.html') body = body.toString().replace('<head>', () => '<head><script src="/iwer.js"></script><script>if(!location.search.includes("noxr")){window.__dev = new IWER.XRDevice(IWER.metaQuest3); window.__dev.installRuntime({forceInstall:true});}</script>');
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(body);
}).listen(0, '127.0.0.1');
let fail = 0; const ok = (name, cond, info = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) fail++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAPER = { cx: 0.2, cy: 1.45, z: -0.9, w: 0.841, h: 1.189 };   // where the "paper" hangs, facing +z (the user stands at the origin)

let st;
(async () => {
  await new Promise((r) => srv.listening ? r() : srv.once('listening', r));
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1400,900', `--user-data-dir=${path.join(LA, 'Temp', 'posterar-' + Date.now())}`],
  });
  const p = await browser.newPage(); await p.setViewport({ width: 1400, height: 900 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const ev = (f, ...a) => p.evaluate(f, ...a);
  const shot = async (name) => { await p.screenshot({ path: path.join(OUT, name + '.png') }); };

  // ---------------------------------------------------------------- desktop preview
  await p.goto(base + '?noxr', { waitUntil: 'load' });
  for (let i = 0; i < 40 && !(await ev(() => window.__poster && window.__poster.tilesLoaded() === 4)); i++) await wait(250);
  ok('desktop preview: the four poster tiles load', await ev(() => window.__poster.tilesLoaded()) === 4);
  ok('24 questions and 2 pop-outs are regions on the poster', await ev(() => window.__poster.regions.filter((r) => r.kind === 'question').length === 24 && window.__poster.regions.filter((r) => r.kind === 'popout').length === 2));
  await ev(() => { const P = window.__poster; P.view.dist = 1.75; P.view.target.set(0, 1.45, -1.6); });
  await wait(400); await shot('1-desktop-poster');
  await ev(() => { const P = window.__poster; P.view.dist = 0.42; P.view.target.set(-0.33, 1.45 + (0.5 - 0.40) * 1.189, -1.6); });
  await wait(500); await shot('2-desktop-questions-close');
  // open an answer and pull both pop-outs out
  await ev(() => { const P = window.__poster; P.activate(P.regions.find((r) => r.data.answer === 'q2')); });
  await ev(() => { const P = window.__poster; P.view.dist = 0.95; P.view.target.set(-0.15, 1.5, -1.55); }); await wait(600); await shot('3-desktop-answer');
  ok('24 illustrations load for the answer panels', await ev(() => Object.values(window.__poster.ill()).filter((v) => v.img && v.img.naturalWidth > 0).length) === 24);
  ok('every answer carries its Read more references, eight are marked as suggested', await ev(() => { const A = Object.values(window.__poster.data().answers); return A.every((x) => x.refs.length > 0) && A.filter((x) => x.draft).length === 8; }));
  ok('a suggested (draft) answer without ?drafts says it is not answered yet', await ev(() => { const P = window.__poster; P.closeAnswer(); P.activate(P.regions.find((r) => r.id === 'TextBox 10')); const p = P.poster.children.find((c) => c.userData && c.userData.press && c.geometry); return !!p && p.geometry.parameters.height < 0.25; }));
  await ev(() => window.__poster.closeAnswer());
  // the drafts, only with ?drafts
  await p.goto(base + '?noxr&drafts', { waitUntil: 'load' });
  for (let i = 0; i < 40 && !(await ev(() => window.__poster && window.__poster.tilesLoaded() === 4 && Object.values(window.__poster.ill()).filter((v) => v.img).length === 24)); i++) await wait(250);
  ok('with ?drafts an open question shows its suggested answer and picture', await ev(() => { const P = window.__poster; P.activate(P.regions.find((r) => r.id === 'TextBox 14')); const p = P.poster.children.find((c) => c.userData && c.userData.press && c.geometry); return !!p && p.geometry.parameters.height > 0.3; }));
  await ev(() => { const P = window.__poster; P.view.dist = 1.0; P.view.target.set(-0.15, 1.45, -1.55); }); await wait(600); await shot('3b-desktop-draft');
  await ev(() => { const P = window.__poster; P.closeAnswer(); P.activate(P.regions.find((r) => r.data.answer === 'q8')); P.view.dist = 1.0; P.view.target.set(-0.15, 1.45, -1.55); }); await wait(600); await shot('3c-desktop-answer-picture');
  await ev(() => window.__poster.closeAnswer());
  await p.goto(base + '?noxr', { waitUntil: 'load' });
  for (let i = 0; i < 40 && !(await ev(() => window.__poster && window.__poster.tilesLoaded() === 4)); i++) await wait(250);
  await ev(() => { const P = window.__poster; P.closeAnswer(); P.activate(P.regions.find((r) => r.id === 'stack')); P.activate(P.regions.find((r) => r.id === 'families')); });
  await wait(1400);
  ok('desktop: both pop-outs open', await ev(() => window.__poster.views.stack.open && window.__poster.views.families.open));
  await ev(() => { const P = window.__poster; P.view.dist = 1.45; P.view.yaw = 0.35; P.view.pitch = 0.08; P.view.target.set(0.05, 1.4, -1.25); }); await wait(500); await shot('4-desktop-popouts');
  await ev(() => { const P = window.__poster; P.view.dist = 0.62; P.view.yaw = 0.25; P.view.pitch = 0.05; P.view.target.set(0, 1.42, -1.22); }); await wait(500); await shot('5-desktop-stack-close');

  // ---------------------------------------------------------------- passthrough with the emulated Quest 3
  await p.goto(base, { waitUntil: 'load' });
  for (let i = 0; i < 40 && !(await ev(() => window.__poster && window.__poster.tilesLoaded() === 4)); i++) await wait(250);
  ok('the page offers Start at the poster (immersive-ar)', await ev(() => document.getElementById('arBtn').style.display !== 'none'));
  ok('see-through is the start: no Start in VR button where AR exists', await ev(() => document.getElementById('vrBtn').style.display === 'none'));
  await ev(() => { window.__dev.position.set(0, 1.6, 0); });
  await ev(() => document.getElementById('arBtn').click()); await wait(2500);
  ok('session started, asking for the corners', await ev(() => window.__poster.renderer.xr.isPresenting && window.__poster.S.state === 'calib' && window.__poster.hud()));
  ok('see-through: no background drawn', await ev(() => window.__poster.scene.background === null));

  const C = 'right';
  // put the controller tip (the target-ray origin) exactly at a point, pointing along dir; IWER poses the grip, so correct twice
  const tipAt = async (x, y, z, dir = [0, 0, -1], hand = C) => {
    await ev((h, d) => {
      const P = window.__poster, T = P.THREE, c = window.__dev.controllers[h];
      const want = new T.Vector3(...d).normalize();
      c.quaternion.set(...new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, -1), want).toArray());
    }, hand, dir);
    for (let k = 0; k < 4; k++) {
      await wait(160);
      await ev((h, X, Y, Z, d) => {
        const P = window.__poster, T = P.THREE, ctl = P.pointers.find((q) => q.kind === 'xr' && q.src && q.src.handedness === h);
        const o = ctl.c.getWorldPosition(new T.Vector3()), dw = new T.Vector3(0, 0, -1).applyQuaternion(ctl.c.getWorldQuaternion(new T.Quaternion()));
        const c = window.__dev.controllers[h];
        c.position.set(c.position.x + X - o.x, c.position.y + Y - o.y, c.position.z + Z - o.z);
        const fix = new T.Quaternion().setFromUnitVectors(dw, new T.Vector3(...d).normalize());
        const q = new T.Quaternion(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w).premultiply(fix);
        c.quaternion.set(q.x, q.y, q.z, q.w);
      }, hand, x, y, z, dir);
    }
    await wait(160);
  };
  const trigger = async (v, hand = C) => { await ev((h, val) => window.__dev.controllers[h].updateButtonValue('trigger', val), hand, v); await wait(220); };
  const press = async (hand = C) => { await trigger(1, hand); await trigger(0, hand); };
  const pt = (u, v, dz = 0) => [PAPER.cx + (u - 0.5) * PAPER.w, PAPER.cy + (0.5 - v) * PAPER.h, PAPER.z + dz];

  // the two controllers span a framed rectangle with a faint poster in it; each trigger fixes its corner
  const L = 'left', R = 'right';
  const posterState = () => ev(() => { const P = window.__poster; const e = new P.THREE.Euler().setFromQuaternion(P.poster.quaternion, 'YXZ'); return { pos: P.poster.position.toArray(), yaw: e.y * 180 / Math.PI, w: P.P.w, h: P.P.h, state: P.S.state, vis: P.poster.visible }; });
  const onPaper = (st) => Math.hypot(st.pos[0] - PAPER.cx, st.pos[1] - PAPER.cy, st.pos[2] - PAPER.z) < 0.003 && Math.abs(st.yaw) < 0.3 && Math.abs(st.w - PAPER.w) < 0.003 && Math.abs(st.h - PAPER.h) < 0.003;
  await tipAt(...pt(0.1, 0.2), undefined, L); await tipAt(...pt(0.8, 0.9), undefined, R); await wait(300);
  st = await ev(() => { const P = window.__poster, Rr = P.calRect; return { rect: Rr.visible, w: Rr.children[0].scale.x, h: Rr.children[2].scale.y, poster: P.poster.visible, op: P.S.copy, state: P.S.state }; });
  ok('the two controllers span a framed rectangle with a faint poster in it', st.state === 'calib' && st.rect && st.poster && Math.abs(st.w - 0.7 * PAPER.w - 0.004) < 0.006 && Math.abs(st.h - 0.7 * PAPER.h) < 0.006, JSON.stringify(st));
  await shot('6a-xr-placing');
  await tipAt(...pt(0, 0), undefined, L); await press(L);
  await tipAt(...pt(0.3, 0.4), undefined, L);                       // the fixed corner stays when the controller moves on
  await tipAt(...pt(1, 1), undefined, R); await wait(300);
  st = await ev(() => { const Rr = window.__poster.calRect; return { w: Rr.children[0].scale.x, state: window.__poster.S.state }; });
  ok('left trigger fixes the top-left corner; it stays when the controller moves', st.state === 'calib' && Math.abs(st.w - PAPER.w - 0.004) < 0.006, JSON.stringify(st));
  await press(R); await wait(300);
  st = await posterState();
  ok('right trigger fixes the other corner: the poster lies on the paper (centre within 3 mm, square, A0)', st.state === 'ready' && onPaper(st), JSON.stringify(st));

  // the other diagonal (right hand up, left hand down), right first; and a corner let go by pressing again
  await ev(() => window.__poster.startCalibration()); await wait(300);
  await tipAt(...pt(0.5, 0.5), undefined, L); await press(L); await press(L);
  const freed = await ev(() => window.__poster.S.state === 'calib');
  await tipAt(...pt(1, 0), undefined, R); await press(R); await tipAt(...pt(0, 1), undefined, L); await press(L); await wait(300);
  st = await posterState();
  ok('a corner pressed again is let go; right up + left down gives the same poster', freed && st.state === 'ready' && onPaper(st), JSON.stringify(st));

  ok('nothing drawn on the poster but the copy: no frames, tags or buttons', await ev(() => window.__poster.poster.children.length === 1 && window.__poster.calRect.visible === false), await ev(() => window.__poster.poster.children.length));
  ok('the menu rides above the left controller (3 buttons), not on the poster', await ev(() => { const m = window.__poster.menu(); return m.visible && m.children.length === 3 && m.parent === window.__poster.scene; }));
  // point at a question from 50 cm and pull the trigger: its answer opens beside it
  const qbox = await ev(() => window.__poster.data().questions.find((q) => q.answer === 'q2').box);
  const [qx, qy] = pt(qbox.x + qbox.w / 2, qbox.y + qbox.h / 2);
  await tipAt(qx + 0.1, qy - 0.15, PAPER.z + 0.5, [-0.1, 0.15, -0.5]); await wait(300);
  const hotQ = await ev(() => window.__poster.pointers.find((q) => q.kind === 'xr' && q.src && q.src.handedness === 'right').hot);
  await tipAt(...pt(0.5, 0.03, 0.5)); await wait(300);
  const hotBlank = await ev(() => window.__poster.pointers.find((q) => q.kind === 'xr' && q.src && q.src.handedness === 'right').hot);
  ok('the laser glows over a question and not over the title', hotQ === true && hotBlank === false, JSON.stringify({ hotQ, hotBlank }));
  await tipAt(qx + 0.1, qy - 0.15, PAPER.z + 0.5, [-0.1, 0.15, -0.5]); await press(); await wait(400);
  ok('pointing at a question + trigger opens its answer', await ev(() => { const P = window.__poster; return P.poster.children.some((c) => c.userData && c.userData.press && c.geometry && c.geometry.parameters && c.geometry.parameters.width > 0.2); }));
  await press(); await wait(300);
  ok('the same question again closes it', await ev(() => !window.__poster.poster.children.some((c) => c.geometry && c.geometry.parameters && c.geometry.parameters.width > 0.25)));

  // touch the stack picture on the paper: it comes out
  const sbox = await ev(() => window.__poster.data().popouts[0].box);
  const [sx, sy] = pt(sbox.x + sbox.w / 2, sbox.y + sbox.h / 2);
  await tipAt(sx, sy, PAPER.z + 0.08); await tipAt(sx, sy, PAPER.z + 0.002); await wait(1300);
  ok('touching the stack on the paper pulls it out', await ev(() => window.__poster.views.stack.open));
  await tipAt(sx, sy, PAPER.z + 0.3); await wait(400);
  st = await ev(() => { const V = window.__poster.views.stack; return { root: V.root.position.toArray(), scale: V.stack.scale.x, period: V.period }; });
  ok('the stack hangs ~38 cm in front of the poster at full size, moire period 22.9 A', Math.abs(st.root[2] - (PAPER.z + 0.38 + 0.02)) < 0.01 && Math.abs(st.period - 22.95) < 0.05, JSON.stringify(st));
  await shot('6-xr-stack-out');

  // grab the twisted BaTiO3 layer at its centre, turn the controller 20 degrees about the vertical, let go: it stays seated, twisted 30
  const layerC = (name) => ev((n) => { const V = window.__poster.views.stack, L = V.layers.find((l) => l.lay.name === n); return L.g.getWorldPosition(new window.__poster.THREE.Vector3()).toArray(); }, name);
  let c = await layerC('bto2');
  await tipAt(c[0], c[1] + 0.012, c[2]); await trigger(1);
  ok('the layer is held', await ev(() => window.__poster.pointers.some((q) => q.grab && q.grab.L && q.grab.L.lay.name === 'bto2')));
  await ev((h) => { const T = window.__poster.THREE, q = window.__dev.controllers[h].quaternion, r = new T.Quaternion(q.x, q.y, q.z, q.w).premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 20 * Math.PI / 180)); q.set(r.x, r.y, r.z, r.w); }, C);
  await wait(400); await trigger(0); await wait(700);
  st = await ev(() => { const V = window.__poster.views.stack, L = V.layers.find((l) => l.lay.name === 'bto2'); return { free: L.free, period: V.period, yaw: L.g.rotation.z * 180 / Math.PI }; });
  const exp = 4 / (2 * Math.sin(15 * Math.PI / 180));
  ok('turned 20 degrees and let go: back in its slot at ~30 degrees, moire period ~7.7 A', !st.free && Math.abs(st.yaw - 30) < 2.5 && Math.abs(st.period - exp) < 0.7, JSON.stringify(st) + ` expected ${exp.toFixed(2)}`);

  // pull the top hBN out sideways: it stays where it was put; then a BaTiO3: the glow goes out
  c = await layerC('hbn2');
  await tipAt(c[0], c[1], c[2]); await trigger(1); await tipAt(c[0] + 0.35, c[1] + 0.05, c[2] + 0.05); await trigger(0); await wait(500);
  ok('a layer pulled out sideways stays out', await ev(() => window.__poster.views.stack.layers.find((l) => l.lay.name === 'hbn2').free));
  c = await layerC('bto1');
  await tipAt(c[0], c[1], c[2]); await trigger(1); await tipAt(c[0] - 0.3, c[1] - 0.05, c[2] + 0.1); await trigger(0); await wait(900);
  st = await ev(() => { const V = window.__poster.views.stack; return { on: V.glow.userData.on, free: V.layers.find((l) => l.lay.name === 'bto1').free }; });
  ok('a BaTiO3 out of the stack: the moire glow fades', st.free && st.on < 0.2, JSON.stringify(st));
  await shot('7-xr-layers-out');

  // the Reassemble button, by pointing at it
  const bpos = await ev(() => { const P = window.__poster; const b = P.pressables.find((m) => m.userData.label === 'Reassemble' && m.parent && m.parent.parent === P.views.stack.root); return b.getWorldPosition(new P.THREE.Vector3()).toArray(); });
  await tipAt(bpos[0], bpos[1] - 0.1, bpos[2] + 0.35, [0, 0.1, -0.35]); await press(); await wait(900);
  st = await ev(() => { const V = window.__poster.views.stack; return { free: V.layers.filter((l) => l.free).length, period: V.period, glow: V.glow.userData.on }; });
  ok('Reassemble (pointed at + trigger): every layer back, twist 10 degrees, moire 22.9 A', st.free === 0 && Math.abs(st.period - 22.95) < 0.1, JSON.stringify(st));
  // the gap switch
  await ev(() => { const P = window.__poster; P.pressables.find((m) => typeof m.userData.label === 'function' && /Real spacing/.test(m.userData.label()) && m.parent.parent === P.views.stack.root).userData.press(); }); await wait(700);
  st = await ev(() => { const V = window.__poster.views.stack, z = V.layers.map((l) => l.g.position.z); return { gap: V.gap(), span: z[z.length - 1] - z[0] }; });
  ok('Real spacing 3.3 A: the stack closes up', Math.abs(st.gap - 3.3) < 1e-6 && st.span < 45, JSON.stringify(st));
  // both grips on the stack, hands pulled apart: it grows around the point between the hands
  const ctrlAt = async (h, x, y, z) => { for (let k = 0; k < 3; k++) { await wait(150); await ev((H, X, Y, Z) => { const P = window.__poster, T = P.THREE, q = P.pointers.find((s) => s.kind === 'xr' && s.src && s.src.handedness === H); const o = q.c.getWorldPosition(new T.Vector3()), c = window.__dev.controllers[H]; c.position.set(c.position.x + X - o.x, c.position.y + Y - o.y, c.position.z + Z - o.z); }, h, x, y, z); } };
  const sc = await ev(() => { const V = window.__poster.views.stack; return { s: V.stack.scale.x, p: V.root.position.toArray() }; });
  const [mx, my, mz] = [sc.p[0], sc.p[1], sc.p[2] + 0.15];
  await ctrlAt('left', mx - 0.08, my, mz); await ctrlAt('right', mx + 0.08, my, mz);
  await ev(() => window.__dev.controllers.left.updateButtonValue('squeeze', 1)); await wait(200);
  await ev(() => window.__dev.controllers.right.updateButtonValue('squeeze', 1)); await wait(300);
  const twoOn = await ev(() => !!window.__poster.two());
  await ctrlAt('left', mx - 0.16, my, mz); await ctrlAt('right', mx + 0.16, my, mz); await wait(200);
  st = await ev(() => { const V = window.__poster.views.stack; return { s: V.stack.scale.x, p: V.root.position.toArray() }; });
  await ev(() => { window.__dev.controllers.left.updateButtonValue('squeeze', 0); window.__dev.controllers.right.updateButtonValue('squeeze', 0); }); await wait(300);
  ok('both grips pulled apart: the stack doubles in size, pivoting between the hands', twoOn && Math.abs(st.s / sc.s - 2) < 0.06 && Math.abs((st.p[2] - mz) - 2 * (sc.p[2] - mz)) < 0.01 && !(await ev(() => !!window.__poster.two())), JSON.stringify({ twoOn, before: sc, after: st }));
  await shot('7a-xr-stack-scaled');
  await ctrlAt('left', mx - 0.16, my, mz); await ctrlAt('right', mx + 0.16, my, mz);
  await ev(() => window.__dev.controllers.left.updateButtonValue('squeeze', 1)); await wait(200);
  await ev(() => window.__dev.controllers.right.updateButtonValue('squeeze', 1)); await wait(300);
  await ctrlAt('left', mx - 0.06, my, mz); await ctrlAt('right', mx + 0.06, my, mz); await wait(200);
  st = await ev(() => window.__poster.views.stack.stack.scale.x);
  await ev(() => { window.__dev.controllers.left.updateButtonValue('squeeze', 0); window.__dev.controllers.right.updateButtonValue('squeeze', 0); }); await wait(300);
  ok('pushed together: smaller again', Math.abs(st / sc.s - 0.75) < 0.04, (st / sc.s).toFixed(3));

  // hands: the index fingertip touching a question on the paper opens it; a pinch holds a layer
  await ev(() => { window.__dev.primaryInputMode = 'hand'; }); await wait(800);
  const hasHand = await ev(() => window.__poster.pointers.some((q) => q.kind === 'xr' && q.src && q.isHand));
  ok('hand tracking: hands connect', hasHand);
  if (hasHand) {
    const tip = async (x, y, z) => {
      for (let k = 0; k < 4; k++) {
        await wait(150);
        await ev((X, Y, Z) => { const P = window.__poster, q = P.pointers.find((s) => s.isHand && s.src && s.src.handedness === 'right'); const ix = q.h.joints['index-finger-tip']; if (!ix) return; const t = ix.getWorldPosition(new P.THREE.Vector3()), H = window.__dev.hands.right; H.position.set(H.position.x + X - t.x, H.position.y + Y - t.y, H.position.z + Z - t.z); }, x, y, z);
      }
      await wait(150);
    };
    const q2 = await ev(() => window.__poster.data().questions.find((q) => q.answer === 'q13').box);
    const [hx, hy] = pt(q2.x + q2.w / 2, q2.y + q2.h / 2);
    await ev(() => { const P = window.__poster; for (const v of Object.values(P.views)) v.putBack(); P.closeAnswer(); }); await wait(900);
    await tip(hx, hy, PAPER.z + 0.08); await tip(hx, hy, PAPER.z + 0.003); await wait(400);
    ok('the index fingertip touching a question on the paper opens its answer', await ev(() => window.__poster.poster.children.some((c) => c.userData && c.userData.press && c.geometry && c.geometry.parameters && c.geometry.parameters.width > 0.2)));
    await tip(hx, hy, PAPER.z + 0.1);
    await ev(() => { const P = window.__poster; P.activate(P.regions.find((r) => r.id === 'stack')); }); await wait(1300);
    c = await layerC('g2');
    const pinchAt = async (x, y, z) => {
      for (let k = 0; k < 4; k++) {
        await wait(150);
        await ev((X, Y, Z) => { const P = window.__poster, q = P.pointers.find((s) => s.isHand && s.src && s.src.handedness === 'right'); const j = q.h.joints; const a = j['thumb-tip'].getWorldPosition(new P.THREE.Vector3()), b = j['index-finger-tip'].getWorldPosition(new P.THREE.Vector3()); const m = a.add(b).multiplyScalar(0.5), H = window.__dev.hands.right; H.position.set(H.position.x + X - m.x, H.position.y + Y - m.y, H.position.z + Z - m.z); }, x, y, z);
      }
      await wait(150);
    };
    await pinchAt(c[0], c[1], c[2]); await ev(() => window.__dev.hands.right.updatePinchValue(1)); await wait(400);
    const held = await ev(() => window.__poster.pointers.some((q) => q.grab && q.grab.L && q.grab.L.lay.name === 'g2'));
    await ev(() => { const H = window.__dev.hands.right; H.position.set(H.position.x, H.position.y + 0.25, H.position.z); }); await wait(400);
    await ev(() => window.__dev.hands.right.updatePinchValue(0)); await wait(500);
    ok('a pinch inside the top graphene holds it; lifted 25 cm it stays out', held && await ev(() => window.__poster.views.stack.layers.find((l) => l.lay.name === 'g2').free));
    // the menu on the left wrist: shown when the palm faces the eyes, hidden otherwise
    const palmTo = async (toEye) => ev((t) => {
      const P = window.__poster, T = P.THREE, q = P.pointers.find((s) => s.isHand && s.src && s.src.handedness === 'left'); if (!q) return null;
      const w = q.h.joints.wrist, H = window.__dev.hands.left;
      const head = P.camera.getWorldPosition(new T.Vector3()), wp = w.getWorldPosition(new T.Vector3());
      const palm = new T.Vector3(0, -1, 0).applyQuaternion(w.getWorldQuaternion(new T.Quaternion()));
      const want = head.sub(wp).normalize().multiplyScalar(t ? 1 : -1);
      const fix = new T.Quaternion().setFromUnitVectors(palm, want);
      const hq = new T.Quaternion(H.quaternion.x, H.quaternion.y, H.quaternion.z, H.quaternion.w).premultiply(fix);
      H.quaternion.set(hq.x, hq.y, hq.z, hq.w); return true;
    }, toEye);
    await palmTo(true); await wait(300); await palmTo(true); await wait(400);
    const shown = await ev(() => window.__poster.menu().visible);
    await palmTo(false); await wait(300); await palmTo(false); await wait(400);
    const hidden = await ev(() => !window.__poster.menu().visible);
    ok('hands: the menu shows on the left wrist when the palm faces you, and hides when it does not', shown && hidden, JSON.stringify({ shown, hidden }));
    await ev(() => { window.__dev.primaryInputMode = 'controller'; }); await wait(500);
  }

  // leave and come back: the poster is remembered (spatial anchor) - no corners asked
  await ev(() => window.__poster.renderer.xr.getSession().end()); await wait(900);
  await ev(() => document.getElementById('arBtn').click()); await wait(3000);
  st = await ev(() => { const P = window.__poster; return { state: P.S.state, pos: P.poster.position.toArray(), w: P.P.w }; });
  ok('next session: the poster is remembered where it was (no corners asked)', st.state === 'ready' && Math.hypot(st.pos[0] - PAPER.cx, st.pos[1] - PAPER.cy, st.pos[2] - PAPER.z) < 0.005 && Math.abs(st.w - PAPER.w) < 0.003, JSON.stringify(st));
  await ev(() => window.__poster.renderer.xr.getSession().end()); await wait(600);

  // a virtual poster from the page
  await ev(() => { window.__dev.position.set(0, 1.6, 0); window.__dev.quaternion.set(0, 0, 0, 1); });
  await ev(() => document.getElementById('virtBtn').click()); await wait(2500);
  st = await ev(() => { const P = window.__poster; return { state: P.S.state, pos: P.poster.position.toArray() }; });
  ok('Start with a virtual poster: it hangs 1.2 m ahead, in passthrough', st.state === 'ready' && await ev(() => window.__poster.scene.background === null) && Math.abs(st.pos[2] + 1.2) < 0.05 && Math.abs(st.pos[0]) < 0.05, JSON.stringify(st));
  await ev(() => window.__poster.renderer.xr.getSession().end()); await wait(500);

  const bad = errs.filter((e) => !/favicon/i.test(e));
  ok('no page errors', bad.length === 0, bad.slice(0, 4).join(' | '));
  await browser.close(); srv.close();
  console.log(fail ? fail + ' FAILED' : 'all poster checks passed', '  screenshots in', OUT);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
