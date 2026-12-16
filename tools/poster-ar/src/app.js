// Poster AR: a paper poster on a wall, brought to life in a Quest 3 (WebXR, passthrough).
//  1. The visitor touches two opposite corners of the paper (pinch there, or the controller tip + trigger): that fixes where the
//     poster is. No camera access is needed. A poster seen before is remembered as a spatial anchor where the headset allows it.
//  2. A sharp digital copy lies on the paper (4096 px wide: readable up close), with glowing regions that can be pulled out.
//  3. The heterostack (and the box at the bottom right) come out as atoms in the air; every layer can be grabbed, turned and
//     put back. Twisting a BaTiO3 layer changes the moire glow around TaS2, with the period shown.
//  4. Touching or pointing at a question opens its answer from metriqs.eu/poster-qa.html (as written there).
// Without a headset the same page is a desktop preview: click regions, drag layers, wheel to twist.
import * as THREE from 'three';
import { posterStack, comboStack, EL, ATOM_SCALE, BOND_R, OCTA_RGB, OCTA_ALPHA, GLOW_RGB, moireQ, moirePeriod } from './stack.js';

const DATA_URL = 'data/metriqs.json';
const $ = (id) => document.getElementById(id);
const lin = (rgb) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// ================================================================ renderer, scene, desktop camera
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const DESK_BG = new THREE.Color(0x15171c);
scene.background = DESK_BG;
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 60);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xffffff, 0x30323a, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-1.2, 3, 2); scene.add(key);
const rim = new THREE.DirectionalLight(0xc8d8ff, 0.7); rim.position.set(1.5, 1.5, -2); scene.add(rim);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
const MAXANISO = renderer.capabilities.getMaxAnisotropy();

let DATA = null, ILL = {};
const SHOW_DRAFTS = /[?&]drafts\b/.test(location.search);
const S = { mode: 'desk', state: 'idle', copy: 'full', ar: false, msg: '' };
const tweens = [];
function tween(dur, fn, done) { tweens.push({ t: 0, dur, fn, done }); }

// ================================================================ text on canvases
const FONT = 'system-ui, "Segoe UI", Roboto, Arial, sans-serif';
function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
// blocks: [{ text, size, weight, color, gap, chip: {text, bg} }]  -> a plane `width` metres wide
function textPanel(blocks, { width = 0.38, px = 1400, pad = 56, bg = 'rgba(12,14,20,0.94)', border = '#3fd0ff', maxH = 2400 } = {}) {
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  let scale = 1, H = 0, laid = [];
  for (let iter = 0; iter < 6; iter++) {                          // shrink the type until it fits maxH
    laid = []; H = pad;
    for (const b of blocks) {
      if (b.img) { const ih = (px - 2 * pad) * b.img.height / b.img.width * Math.min(1, scale * 1.1); laid.push({ b, ih, y: H }); H += ih + (b.gap ?? 16); continue; }
      const size = Math.round((b.size || 30) * scale);
      ctx.font = `${b.weight || 400} ${size}px ${FONT}`;
      const lines = b.text ? wrap(ctx, b.text, px - 2 * pad - (b.indent || 0)) : [];
      laid.push({ b, size, lines, y: H + (b.chip ? 0 : 0) });
      H += (b.chip ? size * 1.6 : 0) + lines.length * size * 1.32 + (b.gap ?? size * 0.5);
    }
    H += pad - 10;
    if (H <= maxH) break;
    scale *= Math.sqrt(maxH / H) * 0.98;
  }
  cv.width = px; cv.height = Math.ceil(H);
  ctx.fillStyle = bg; roundRect(ctx, 3, 3, px - 6, cv.height - 6, 34); ctx.fill();
  if (border) { ctx.lineWidth = 6; ctx.strokeStyle = border; roundRect(ctx, 3, 3, px - 6, cv.height - 6, 34); ctx.stroke(); }
  for (const { b, size, lines, y, ih } of laid) {
    if (b.img) { const iw = ih * b.img.width / b.img.height; ctx.save(); roundRect(ctx, (px - iw) / 2, y, iw, ih, 18); ctx.clip(); ctx.drawImage(b.img, (px - iw) / 2, y, iw, ih); ctx.restore(); continue; }
    let yy = y;
    if (b.chip) {
      ctx.font = `700 ${Math.round(size * 0.95)}px ${FONT}`;
      const tw = ctx.measureText(b.chip.text).width + size * 1.2;
      ctx.fillStyle = b.chip.bg; roundRect(ctx, pad, yy, tw, size * 1.35, size * 0.3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(b.chip.text, pad + size * 0.6, yy + size * 0.7);
      yy += size * 1.6;
    }
    ctx.font = `${b.weight || 400} ${size}px ${FONT}`; ctx.fillStyle = b.color || '#e8ecf2'; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, pad + (b.indent || 0), yy + i * size * 1.32));
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAXANISO;
  const h = width * cv.height / px;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
  mesh.renderOrder = 10;
  mesh.userData.size = [width, h];
  return mesh;
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

// a one-line label, the canvas sized to the text; height in metres
function labelPanel(text, { h = 0.022, color = '#f2f5fa', bg = 'rgba(10,12,18,0.8)', weight = 700, border = null } = {}) {
  const fs = 64, pad = 26, cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  ctx.font = `${weight} ${fs}px ${FONT}`;
  cv.width = Math.ceil(ctx.measureText(text).width + 2 * pad); cv.height = fs + 2 * pad;
  ctx.fillStyle = bg; roundRect(ctx, 0, 0, cv.width, cv.height, 22); ctx.fill();
  if (border) { ctx.lineWidth = 5; ctx.strokeStyle = border; roundRect(ctx, 3, 3, cv.width - 6, cv.height - 6, 20); ctx.stroke(); }
  ctx.font = `${weight} ${fs}px ${FONT}`; ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, pad, cv.height / 2 + 2);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAXANISO;
  const w = h * cv.width / cv.height;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
  mesh.renderOrder = 12; mesh.userData = { size: [w, h], text };
  return mesh;
}
function relabel(mesh, text, opts) {               // swap a label's picture for a new text (keeps position, parent)
  if (mesh.userData.text === text) return;
  const n = labelPanel(text, opts);
  mesh.geometry.dispose(); mesh.material.map.dispose(); mesh.material.dispose();
  mesh.geometry = n.geometry; mesh.material = n.material; mesh.userData.size = n.userData.size; mesh.userData.text = text;
}

// a pressable button: a small panel; on(press) runs when it is pinched, poked, clicked or pointed at + trigger
const pressables = [];
function button(label, w, h, onPress, { color = '#1b2a3a', text = '#e8f6ff', size = 0.42 } = {}) {
  const px = 512, cv = document.createElement('canvas'); cv.width = px; cv.height = Math.round(px * h / w);
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
  mesh.renderOrder = 11;
  const draw = (hover) => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = hover ? '#2f6f9a' : color; roundRect(ctx, 4, 4, cv.width - 8, cv.height - 8, cv.height * 0.28); ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = hover ? '#9fe8ff' : '#3fd0ff'; roundRect(ctx, 4, 4, cv.width - 8, cv.height - 8, cv.height * 0.28); ctx.stroke();
    const fs = Math.round(cv.height * size);
    ctx.font = `600 ${fs}px ${FONT}`; ctx.fillStyle = text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lab = typeof mesh.userData.label === 'function' ? mesh.userData.label() : mesh.userData.label;
    let f = fs; while (ctx.measureText(lab).width > cv.width * 0.9 && f > 10) { f -= 2; ctx.font = `600 ${f}px ${FONT}`; }
    ctx.fillText(lab, cv.width / 2, cv.height / 2 + 2);
    tex.needsUpdate = true;
  };
  mesh.userData = { label, press: onPress, draw, hover: false, size: [w, h] };
  draw(false);
  pressables.push(mesh);
  return mesh;
}

// ================================================================ the poster: a frame on the wall + the digital copy
const poster = new THREE.Group(); poster.visible = false; scene.add(poster);
const sheet = new THREE.Group(); poster.add(sheet);          // unit square content, scaled to the measured size
const P = { w: 0.841, h: 1.189 };
const tileMats = [];
let tilesLoaded = 0;
function buildPoster() {
  const T = DATA.tiles, loader = new THREE.TextureLoader();
  const colW = [], rowH = [];
  for (let c = 0; c < T.cols; c++) colW.push(Math.min(Math.ceil(T.px[0] / T.cols), T.px[0] - c * Math.ceil(T.px[0] / T.cols)) / T.px[0]);
  for (let r = 0; r < T.rows; r++) rowH.push(Math.min(Math.ceil(T.px[1] / T.rows), T.px[1] - r * Math.ceil(T.px[1] / T.rows)) / T.px[1]);
  let y0 = 0;
  for (let r = 0; r < T.rows; r++) {
    let x0 = 0;
    for (let c = 0; c < T.cols; c++) {
      const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, toneMapped: false });
      const tex = loader.load(T.files[r * T.cols + c], () => { tilesLoaded++; });
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAXANISO; tex.minFilter = THREE.LinearMipmapLinearFilter;
      m.map = tex; tileMats.push(m);
      const g = new THREE.PlaneGeometry(colW[c], rowH[r]);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x0 + colW[c] / 2 - 0.5, 0.5 - (y0 + rowH[r] / 2), 0);
      sheet.add(mesh);
      x0 += colW[c];
    }
    y0 += rowH[r];
  }
  // regions you can activate: the two pop-outs and every question
  for (const p of DATA.popouts) regions.push({ kind: 'popout', id: p.id, box: p.box, data: p, label: p.label });
  for (const q of DATA.questions) regions.push({ kind: 'question', id: q.shape, box: q.box, data: q });
  setCopy(S.copy);
}
const regions = [];
// region rectangles in metres (nothing is drawn on the poster: the laser brightens over them instead)
function layoutFrames() {
  for (const r of regions) {
    const b = r.box;
    const x0 = (b.x - 0.5) * P.w, x1 = (b.x + b.w - 0.5) * P.w, y0 = (0.5 - b.y) * P.h, y1 = (0.5 - b.y - b.h) * P.h;
    r.rect = { x0, x1, y0, y1 };
  }
}
function setCopy(mode) {
  S.copy = mode;
  const op = { full: 1, faint: 0.35, off: 0 }[mode];
  for (const m of tileMats) { m.opacity = op; m.visible = op > 0; }
  if (menu) menu.userData.refresh();
}
function setPosterSize(w, h) { P.w = w; P.h = h; sheet.scale.set(w, h, 1); layoutFrames(); }
function posterLocal(world) { return poster.worldToLocal(world.clone()); }
function regionAt(local) {                                     // local point on the poster plane -> region
  const u = local.x / P.w + 0.5, v = 0.5 - local.y / P.h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  let best = null;
  for (const r of regions) { const b = r.box; if (u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h) { if (!best || r.kind === 'question') best = r; } }
  return best;
}

// the menu: never on the poster. It rides above the left controller, or on the left wrist when the palm faces you.
let menu = null;
function buildMenu() {
  menu = new THREE.Group(); scene.add(menu); menu.visible = false;
  const b1 = button('', 0.11, 0.034, () => setCopy({ full: 'faint', faint: 'off', off: 'full' }[S.copy]));
  b1.userData.label = () => ({ full: 'Digital copy: on', faint: 'Digital copy: faint', off: 'Digital copy: off' }[S.copy]);
  const b2 = button('Put up poster', 0.11, 0.034, () => startCalibration());
  const b3 = button('Put all back', 0.11, 0.034, () => { for (const v of Object.values(views)) v.putBack(); closeAnswer(); });
  menu.add(b1, b2, b3); b1.position.y = 0.04; b3.position.y = -0.04;
  menu.userData.refresh = () => b1.userData.draw(b1.userData.hover);
  menu.userData.refresh();
}
const _mq = new THREE.Quaternion(), _mp = new THREE.Vector3(), _mc = new THREE.Vector3();
function placeMenu() {                                                // follow the left hand; hide it when it is not offered
  if (!menu) return;
  const p = pointers.find((q) => q.kind === 'xr' && q.src && q.src.handedness === 'left');
  if (!p || !renderer.xr.isPresenting || S.state === 'idle') { menu.visible = false; return; }
  camera.getWorldPosition(_mc);
  if (p.isHand) {
    const w = (p.h.joints || {}).wrist; if (!w || !w.visible) { menu.visible = false; return; }
    w.getWorldPosition(_mp); w.getWorldQuaternion(_mq);
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(_mq);              // the palm's normal (WebXR wrist: -y out of the palm)
    const toEye = _mc.clone().sub(_mp).normalize();
    if (palm.dot(toEye) < 0.55) { menu.visible = false; return; }
    menu.position.copy(_mp).addScaledVector(palm, 0.05).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(_mq), 0.07);
  } else {
    p.g.getWorldPosition(_mp); p.g.getWorldQuaternion(_mq);
    menu.position.copy(_mp).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(_mq), 0.1);
  }
  menu.lookAt(_mc); menu.visible = true;
}

// ================================================================ atoms: one stack view (the poster's stack, or the combo box)
const sphere = new THREE.IcosahedronGeometry(1, 1);
const cyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const elMats = {}; for (const [e, [, rgb]] of Object.entries(EL)) elMats[e] = new THREE.MeshPhongMaterial({ color: lin(rgb), shininess: 70, specular: 0x333333 });
const bondMat = new THREE.MeshPhongMaterial({ color: lin([0.42, 0.43, 0.46]), shininess: 40 });
const octaMat = new THREE.MeshPhongMaterial({ color: lin(OCTA_RGB), transparent: true, opacity: OCTA_ALPHA, depthWrite: false, side: THREE.DoubleSide, shininess: 90 });

function layerMeshes(lay) {
  const g = new THREE.Group(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const byEl = {};
  lay.atoms.forEach((a) => { (byEl[a.el] = byEl[a.el] || []).push(a); });
  for (const [e, list] of Object.entries(byEl)) {
    const im = new THREE.InstancedMesh(sphere, elMats[e], list.length), r = EL[e][0] * ATOM_SCALE;
    list.forEach((a, i) => { m4.makeScale(r, r, r); m4.setPosition(a.x, a.y, a.z); im.setMatrixAt(i, m4); });
    im.computeBoundingSphere(); g.add(im);
  }
  if (lay.bonds.length) {
    const im = new THREE.InstancedMesh(cyl, bondMat, lay.bonds.length), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    lay.bonds.forEach(([i, j], k) => {
      const A = lay.atoms[i], B = lay.atoms[j];
      d.set(B.x - A.x, B.y - A.y, B.z - A.z); const len = d.length(); d.divideScalar(len);
      q.setFromUnitVectors(up, d); v.set((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); s.set(BOND_R, len, BOND_R);
      m4.compose(v, q, s); im.setMatrixAt(k, m4);
    });
    im.computeBoundingSphere(); g.add(im);
  }
  if (lay.polys.length) {
    const pos = [];
    for (const poly of lay.polys) for (const t of poly) for (const p of t) pos.push(p[0], p[1], p[2]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, octaMat); mesh.renderOrder = 2; g.add(mesh);
  }
  return g;
}

// the moire glow around TaS2: stacked additive planes; the pattern follows the two BaTiO3 layers' CURRENT twist
function glowMeshes(L, H) {
  const g = new THREE.Group(), planes = 11, mats = [];
  for (let k = 0; k < planes; k++) {
    const dz = -H + (2 * H * k) / (planes - 1);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { q1: { value: new THREE.Vector2() }, q2: { value: new THREE.Vector2() }, dz: { value: dz }, L: { value: L }, amp: { value: 0 }, col: { value: lin(GLOW_RGB) } },
      vertexShader: 'varying vec2 vp; void main(){ vp = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec2 q1; uniform vec2 q2; uniform float dz; uniform float L; uniform float amp; uniform vec3 col; varying vec2 vp;
        void main(){ float P = (cos(dot(q1,vp)) + cos(dot(q2,vp))) * 0.25 + 0.5; float a = (pow(P,4.0) + 0.06) * exp(-(dz*dz)/(2.6*2.6));
          vec2 e = clamp((L*0.5 - abs(vp)) / 5.0, 0.0, 1.0); a *= e.x * e.y * amp; gl_FragColor = vec4(col * a, a); }`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, L), mat); m.position.z = dz; m.renderOrder = 3; g.add(m); mats.push(mat);
  }
  g.userData.mats = mats;
  return g;
}

const views = {};
function makeView(id, spec, { height, yaw = -35 }) {
  const root = new THREE.Group(); root.visible = false; scene.add(root);           // world placement (moves when grabbed)
  const yawG = new THREE.Group(); yawG.rotation.y = yaw * Math.PI / 180; root.add(yawG);  // turned as in the poster's picture
  const stack = new THREE.Group(); stack.rotation.x = -Math.PI / 2; yawG.add(stack);  // Blender frame inside: z up, Angstrom
  const zMid = spec.zTop / 2;
  const slotFor = (gap) => {                                                       // slot heights for another gap: linear in gap
    const a = (spec.make({ L: 3, gap: 0 })).layers.map((l) => l.zc), b = (spec.make({ L: 3, gap: 1 })).layers.map((l) => l.zc);
    return a.map((z0, i) => z0 + (b[i] - z0) * gap);
  };
  const layers = spec.layers.map((lay) => {
    const g = layerMeshes(lay);
    g.position.set(0, 0, lay.zc - zMid); g.rotation.z = lay.twist * Math.PI / 180; stack.add(g);
    const tag = labelPanel(lay.label); scene.add(tag); tag.visible = false;
    return { lay, g, tag, slotZ: lay.zc, twist0: lay.twist * Math.PI / 180, seated: 1, free: false, z0: lay.z0, z1: lay.z1, L: spec.L };
  });
  const gapNow = { v: spec.gap };
  // glow
  const H = Math.min(spec.gap + 1.56, 7.0);
  const glow = glowMeshes(spec.L, H); glow.position.z = spec.zGlow - zMid; stack.add(glow);
  const MT = { h: 0.022, color: '#ffc8f6', bg: 'rgba(40,8,40,0.82)', weight: 600 };
  const mtag = labelPanel('moir\u00e9', MT); scene.add(mtag); mtag.visible = false;
  // handle under the stack + buttons
  const S0 = height / (spec.zTop + 4);
  const half = (spec.zTop / 2 + 3);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(spec.L * 0.42, 0.9, 10, 48), new THREE.MeshPhongMaterial({ color: 0x3fd0ff, emissive: 0x0b3a4a, transparent: true, opacity: 0.85 }));
  handle.position.set(0, 0, -half - 2); stack.add(handle);
  const bar = new THREE.Group(); root.add(bar);
  const bBack = button('Put back', 0.11, 0.045, () => putBack());
  const bRe = button('Reassemble', 0.11, 0.045, () => reassemble());
  const bGap = button('', 0.13, 0.045, () => setGap(gapNow.v > 5 ? 3.3 : spec.gap));
  bGap.userData.label = () => (gapNow.v > 5 ? 'Real spacing 3.3 Å' : `Exploded ${spec.gap} Å`);
  bGap.userData.draw(false);
  bar.add(bBack, bRe, bGap); bBack.position.x = -0.125; bGap.position.x = 0.135;
  let info = null;
  const V = { id, root, stack, layers, glow, handle, S0, open: false, home: null, spec };

  function setScale(s) { stack.scale.setScalar(s); bar.position.set(0, -(half + 6) * s, 0.02); }
  V.place = (homeWorld, quat, outDist) => {                                       // pop out from a point on the poster
    V.home = { pos: homeWorld.clone(), quat: quat.clone(), out: outDist };
    const q = quat.clone();
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const target = homeWorld.clone().addScaledVector(n, outDist);
    root.visible = true; V.open = true; root.quaternion.copy(q);
    if (info) info.visible = true;
    tween(0.9, (t) => { const e = ease(t); root.position.lerpVectors(homeWorld, target, e); setScale(V.S0 * (0.25 + 0.75 * e)); });
  };
  function putBack() {
    if (!V.open || !V.home) return;
    const from = root.position.clone();
    const s1 = stack.scale.x;
    tween(0.6, (t) => { const e = ease(t); root.position.lerpVectors(from, V.home.pos, e); setScale(s1 + (V.S0 * 0.25 - s1) * e); }, () => { root.visible = false; V.open = false; reassemble(true); if (info) info.visible = false; });
  }
  V.putBack = putBack;
  function reassemble(now) {
    for (const L of layers) seat(L, L.twist0, now);
  }
  function setGap(gap) {
    const slots = slotFor(gap); gapNow.v = gap;
    layers.forEach((L, i) => { L.slotZ = slots[i]; if (!L.free) seat(L, L.g.rotation.z, false); });
    const zt = slots[slots.length - 1] + (spec.layers[spec.layers.length - 1].z1);
    const zg = slots[spec.layers.findIndex((l) => l.kind === 'tas2')];
    glow.position.z = zg - zMid; V.zMid2 = zt / 2;
    bGap.userData.draw(false);
  }
  function seat(L, yawTo, now) {
    L.free = false;
    const p0 = L.g.position.clone(), q0 = L.g.quaternion.clone();
    const p1 = new THREE.Vector3(0, 0, L.slotZ - zMid), q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), yawTo);
    if (now) { L.g.position.copy(p1); L.g.quaternion.copy(q1); return; }
    tween(0.45, (t) => { const e = ease(t); L.g.position.lerpVectors(p0, p1, e); L.g.quaternion.slerpQuaternions(q0, q1, e); });
  }
  V.release = (L) => {                                                            // a layer let go: back into its slot if close
    const p = L.g.position, ez = new THREE.Vector3(0, 0, 1).applyQuaternion(L.g.quaternion);
    const tilt = Math.acos(clamp(ez.z, -1, 1));
    const near = Math.hypot(p.x, p.y) < 0.4 * spec.L && Math.abs(p.z - (L.slotZ - zMid)) < Math.max(gapNow.v * 1.2, 7) && tilt < 0.6;
    if (near) { const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(L.g.quaternion); seat(L, Math.atan2(ex.y, ex.x), false); }
    else L.free = true;
  };
  V.setInfo = (panel) => { info = panel; root.add(panel); panel.position.set(-0.42, 0.16, 0.02); panel.rotation.y = 0.3; panel.visible = false; };
  V.update = (cam, dt = 1 / 72) => {
    // twist readouts on the labels, glow from the two BaTiO3 layers
    const by = Object.fromEntries(layers.map((L) => [L.lay.name, L]));
    const b1 = by[spec.glow[0]], b2 = by[spec.glow[1]];
    const camPos = new THREE.Vector3(); cam.getWorldPosition(camPos);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    for (const L of layers) {
      L.tag.visible = root.visible;
      if (!root.visible) continue;
      const c = new THREE.Vector3(); L.g.getWorldPosition(c);
      L.tag.position.copy(c).addScaledVector(right, spec.L * 0.62 * stack.scale.x + 0.015);
      L.tag.quaternion.copy(cam.getWorldQuaternion(new THREE.Quaternion()));
      const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(L.g.quaternion);
      const deg = (Math.atan2(ex.y, ex.x) * 180) / Math.PI;
      const want = L.lay.label + (Math.abs(deg) > 0.25 ? `  \u00b7  ${deg.toFixed(1)}\u00b0` : '');
      relabel(L.tag, want, { color: L.free ? '#ffe08a' : '#f2f5fa' });
      L.tag.position.addScaledVector(right, L.tag.userData.size[0] / 2);
    }
    const on = (L) => (L && !L.free ? 1 : 0);
    const want = on(b1) * on(b2);
    glow.userData.on = (glow.userData.on ?? 1) + (want - (glow.userData.on ?? 1)) * (1 - Math.exp(-dt * 7));
    const yaw = (L) => { const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(L.g.quaternion); return Math.atan2(ex.y, ex.x); };
    let period = Infinity;
    if (b1 && b2) {
      const t1 = yaw(b1), t2 = yaw(b2), q = moireQ(t1, t2);
      for (const m of glow.userData.mats) { m.uniforms.q1.value.set(q[0][0], q[0][1]); m.uniforms.q2.value.set(q[1][0], q[1][1]); m.uniforms.amp.value = 0.42 * glow.userData.on; }
      period = moirePeriod(t2 - t1);
    }
    mtag.visible = root.visible && glow.userData.on > 0.3;
    if (mtag.visible) {
      const c = new THREE.Vector3(); glow.getWorldPosition(c);
      mtag.position.copy(c).addScaledVector(right, -(spec.L * 0.62 * stack.scale.x + 0.02 + mtag.userData.size[0] / 2));
      mtag.quaternion.copy(cam.getWorldQuaternion(new THREE.Quaternion()));
      const txt = period > 400 ? 'aligned: no moiré' : `moiré period ${period.toFixed(1)} Å`;
      relabel(mtag, txt, MT);
    }
    V.period = period;
    bar.visible = root.visible;
  };
  V.setScale = setScale; V.reassemble = reassemble; V.setGap = setGap; V.gap = () => gapNow.v; V.zMid = zMid;
  setScale(S0);
  views[id] = V;
  return V;
}

// ================================================================ answers
let answerPanel = null, answerFor = null;
const CHIP = { yes: ['Yes', '#2e9d5b'], partly: ['Partly', '#c98a16'], open: ['Open', '#2f78c4'] };
function openAnswer(region) {
  const q = region.data;
  if (answerFor === region.id) { closeAnswer(); return; }
  closeAnswer();
  // an answer the page marks as suggested (still to be checked) shows only with ?drafts
  const a0 = q.answer ? DATA.answers[q.answer] : null;
  const draft = !!(a0 && a0.draft);
  const a = a0 && (!draft || SHOW_DRAFTS) ? a0 : null;
  const ill = (a && ILL[q.shape] && ILL[q.shape].img) ? ILL[q.shape] : null;
  const blocks = [];
  if (a) {
    const [ct, cb] = draft ? ['Suggested', '#8a4fd6'] : (CHIP[a.chip] || ['', '#555']);
    blocks.push({ text: q.text, size: 46, weight: 700, color: '#ffffff', gap: 14, chip: ct ? { text: ct, bg: cb } : null });
    if (a.sub) blocks.push({ text: a.sub, size: 34, color: '#aeb8c6', gap: 22 });
    if (ill) { blocks.push({ img: ill.img, gap: 10 }); blocks.push({ text: ill.caption, size: 26, color: '#9aa6b6', gap: 24 }); }
    if (draft) blocks.push({ text: 'SUGGESTED ANSWER · STILL TO BE CHECKED BY THE TEAM', size: 28, weight: 800, color: '#c9a7ff', gap: 12 });
    blocks.push({ text: 'ANSWER', size: 30, weight: 800, color: '#3fd0ff', gap: 8 });
    for (const p of a.answer) blocks.push({ text: p, size: 38, color: '#eef2f7', gap: 18 });
    blocks.push({ text: 'THOUGHTS', size: 30, weight: 800, color: '#ffd45a', gap: 8 });
    for (const p of a.thoughts) blocks.push({ text: p, size: 33, color: '#c9d1dc', gap: 16 });
    if (a.refs && a.refs.length) {
      blocks.push({ text: 'READ MORE', size: 26, weight: 800, color: '#9aa6b6', gap: 6 });
      blocks.push({ text: a.refs.join(' · '), size: 26, color: '#9aa6b6', gap: 18 });
    }
  } else {
    blocks.push({ text: q.text, size: 46, weight: 700, color: '#ffffff', gap: 22 });
    blocks.push({ text: 'Not answered yet. This one is still open on the answers page.', size: 38, color: '#eef2f7', gap: 18 });
  }
  blocks.push({ text: (draft ? 'Suggested answer for review, metriqs.eu/poster-qa.html' : 'From metriqs.eu/poster-qa.html') + ' · pinch the question again, or here, to close', size: 26, color: '#7f8a99', gap: 0 });
  const panel = textPanel(blocks, { width: Math.min(0.4, Math.max(0.26, P.w * 0.46)), maxH: 3300, border: draft ? '#8a4fd6' : a ? (CHIP[a.chip] || ['', '#3fd0ff'])[1] : '#7f8a99' });
  const [w, h] = panel.userData.size;
  const r = region.rect, left = q.side === 'left';
  const x = left ? r.x1 + 0.015 + w / 2 : r.x0 - 0.015 - w / 2;
  const y = clamp(r.y0 - h / 2 + 0.02, -P.h / 2 + h / 2, P.h / 2 - h / 2);
  panel.position.set(x, y, 0.07); panel.rotation.y = left ? -0.12 : 0.12;
  panel.userData.press = () => closeAnswer(); pressables.push(panel);
  poster.add(panel); answerPanel = panel; answerFor = region.id;
  panel.scale.setScalar(0.6); tween(0.25, (t) => panel.scale.setScalar(0.6 + 0.4 * ease(t)));
}
function closeAnswer() {
  if (!answerPanel) return;
  poster.remove(answerPanel); const i = pressables.indexOf(answerPanel); if (i >= 0) pressables.splice(i, 1);
  answerPanel.geometry.dispose(); answerPanel.material.map.dispose(); answerPanel = null; answerFor = null;
}
function activate(region) {
  if (!region) return;
  if (region.kind === 'question') return openAnswer(region);
  const V = views[region.id];
  if (!V) return;
  if (V.open) { V.putBack(); return; }
  const b = region.data.box;
  const local = new THREE.Vector3((b.x + b.w / 2 - 0.5) * P.w, (0.5 - b.y - b.h / 2) * P.h, 0.02);
  if (region.id === 'stack') local.y = (0.5 - b.y - b.h * 0.5) * P.h;
  const world = poster.localToWorld(local.clone());
  const out = region.id === 'stack' ? 0.38 : 0.3;
  V.place(world, poster.getWorldQuaternion(new THREE.Quaternion()), out);
}

// ================================================================ calibration: two opposite corners
const cal = { stuck: { left: null, right: null }, markers: [] };
const hud = new THREE.Group(); camera.add(hud); hud.visible = false;
let hudPanel = null;
const hudButtons = [];
function setHud(text, buttons = []) {
  if (hudPanel) { hud.remove(hudPanel); hudPanel.geometry.dispose(); hudPanel.material.map.dispose(); }
  for (const b of hudButtons) { hud.remove(b); const i = pressables.indexOf(b); if (i >= 0) pressables.splice(i, 1); }
  hudButtons.length = 0;
  if (!text) { hud.visible = false; hudPanel = null; return; }
  hudPanel = textPanel(text.map((t, i) => ({ text: t, size: i ? 36 : 46, weight: i ? 400 : 700, color: i ? '#dfe6ee' : '#ffffff', gap: 16 })), { width: 0.42, px: 1300 });
  hud.add(hudPanel); hud.visible = true;
  const h = hudPanel.userData.size[1];
  buttons.forEach(([lab, fn], i) => { const b = button(lab, 0.2, 0.05, fn); b.position.set((i - (buttons.length - 1) / 2) * 0.215, -h / 2 - 0.04, 0); hud.add(b); hudButtons.push(b); });
  hud.position.set(0, -0.08, -0.75);
}
let hudTimer = 0;
function hudFor(text, ms) { setHud(text); clearTimeout(hudTimer); hudTimer = setTimeout(() => { if (S.state === 'ready') setHud(null); }, ms); }
function dropAnchor() { if (posterAnchor) { try { posterAnchor.delete(); } catch (e) { /* gone */ } posterAnchor = null; } }
// placing the poster: the two controllers (or hands) span a framed rectangle with a faint copy of the poster in it, one at each
// of two opposite corners (left up and right down, or the other way round). A trigger (or pinch) fixes that hand's corner,
// pressed again it lets go; when both are fixed the poster is placed. With only one controller, it fixes one corner, then the other.
function startCalibration() {
  S.state = 'calib'; cal.stuck = { left: null, right: null };
  for (const m of cal.markers) scene.remove(m); cal.markers = [];
  closeAnswer(); for (const v of Object.values(views)) if (v.open) v.putBack();
  poster.visible = false;
  setHud(['Place the poster',
    'Hold the two controllers at opposite corners of the paper: left up and right down, or the other way round. A faint copy of the poster follows them.',
    'Pull a trigger to fix that corner (pull it again to free it). With hands, pinch instead. The poster must hang straight.']);
  dropAnchor(); S.restoring = false;
}
const calRect = new THREE.Group(); calRect.visible = false; scene.add(calRect);
{
  const lm = new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false });
  for (let i = 0; i < 4; i++) calRect.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lm));
}
let calLabel = null, calLabelText = '';
const cornerDot = (col) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 12), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); m.visible = false; scene.add(m); return m; };
const calDots = { left: cornerDot(0xffd45a), right: cornerDot(0xffd45a) };
const handPtr = (h) => pointers.find((q) => q.kind === 'xr' && q.src && q.src.handedness === h);
const otherSide = (h) => (h === 'left' ? 'right' : 'left');
function calCursor(p) { return p.isHand ? new THREE.Vector3().setFromMatrixPosition(holdPose(p)) : tipPos(p); }
function calCorner(h) {                                            // a fixed corner, else where that hand is now
  if (cal.stuck[h]) return cal.stuck[h];
  const p = handPtr(h); if (p) return calCursor(p);
  const o = handPtr(otherSide(h)); if (o && cal.stuck[otherSide(h)]) return calCursor(o);   // one controller only: it does both corners
  return null;
}
function calSolve() {
  const a = calCorner('left'), b = calCorner('right'); if (!a || !b) return null;
  const head = new THREE.Vector3(); camera.getWorldPosition(head);
  return solveCorners(a, b, head);
}
function calHide() { calRect.visible = false; if (calLabel) calLabel.visible = false; calDots.left.visible = calDots.right.visible = false; }
function calPreview() {
  if (S.state !== 'calib') { if (calRect.visible || calDots.left.visible || calDots.right.visible) calHide(); return; }
  for (const h of ['left', 'right']) { const d = calDots[h]; d.visible = !!cal.stuck[h]; if (cal.stuck[h]) d.position.copy(cal.stuck[h]); }
  const r = calSolve();
  if (!r || !r.ok) { calRect.visible = false; poster.visible = false; if (calLabel) calLabel.visible = false; return; }
  // the faint poster itself, in the rectangle
  poster.position.copy(r.center); poster.quaternion.copy(r.quat); poster.visible = true;
  if (P.w !== r.w || P.h !== r.h) setPosterSize(r.w, r.h);
  for (const m of tileMats) { m.opacity = 0.3; m.visible = true; }
  calRect.position.copy(r.center); calRect.quaternion.copy(r.quat); calRect.visible = true;
  const w = r.w, h = r.h, t = 0.004, k = calRect.children;
  const set = (m, x, y, sw, sh) => { m.position.set(x, y, 0.003); m.scale.set(sw, sh, 1); };
  set(k[0], 0, h / 2, w + t, t); set(k[1], 0, -h / 2, w + t, t); set(k[2], -w / 2, 0, t, h); set(k[3], w / 2, 0, t, h);
  const txt = `${(w * 100).toFixed(0)} × ${(h * 100).toFixed(0)} cm`;
  if (!calLabel) { calLabel = labelPanel(txt, { h: 0.03 }); calRect.add(calLabel); calLabelText = txt; }
  else if (txt !== calLabelText) { relabel(calLabel, txt, { h: 0.03 }); calLabelText = txt; }
  calLabel.visible = true; calLabel.position.set(0, 0, 0.006);
}
function calTrigger(p) {
  const h = p.src && p.src.handedness === 'left' ? 'left' : 'right', o = otherSide(h);
  if (!cal.stuck[h]) cal.stuck[h] = calCursor(p);
  else if (!handPtr(o) && !cal.stuck[o]) cal.stuck[o] = calCursor(p);      // one controller: its second press fixes the other corner
  else { cal.stuck[h] = null; return; }                                    // pressed again: let go of that corner
  if (!cal.stuck.left || !cal.stuck.right) { setHud(['One corner fixed', 'Now the other corner: hold it there and pull that trigger (or pinch). Pull the first one again to move it.']); return; }
  const head = new THREE.Vector3(); camera.getWorldPosition(head);
  const res = solveCorners(cal.stuck.left, cal.stuck.right, head);
  if (!res.ok) { cal.stuck = { left: null, right: null }; setHud([res.why, 'Try again: hold the controllers at two opposite corners.']); return; }
  calHide();
  placePoster(res.center, res.quat, res.w, res.h); setCopy(S.copy);
  S.msg = res.note;
  saveAnchor = { pos: res.center, quat: res.quat, w: res.w, h: res.h };
  hudFor(['Poster placed', res.note || 'Point at the stack picture or a question: the laser brightens over things that open. Pull the trigger (or pinch), or touch the paper. The menu is above the left controller, or on your left wrist (turn the palm to you).'], res.note ? 9000 : 4500);
}
// two opposite corners of a vertical poster -> centre, orientation (x right, y up, z out of the wall), size
export function solveCorners(a, b, head) {
  const top = a.y >= b.y ? a : b, bot = a.y >= b.y ? b : a;
  const hd = new THREE.Vector3(bot.x - top.x, 0, bot.z - top.z);
  const w = hd.length(), h = top.y - bot.y;
  if (w < 0.08 || h < 0.08) return { ok: false, why: 'Those two points are too close together.' };
  let x = hd.clone().divideScalar(w);
  const y = new THREE.Vector3(0, 1, 0);
  let z = new THREE.Vector3().crossVectors(x, y);
  const mid = top.clone().add(bot).multiplyScalar(0.5);
  if (z.dot(head.clone().sub(mid)) < 0) { x.negate(); z.negate(); }       // the corners were top-right and bottom-left
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  const quat = new THREE.Quaternion().setFromRotationMatrix(m);
  const aspect = DATA ? DATA.size_m[0] / DATA.size_m[1] : 0.7073;
  const r = w / h / aspect;
  const note = Math.abs(r - 1) > 0.1 ? `The corners give ${(w * 100).toFixed(0)} × ${(h * 100).toFixed(0)} cm, not the poster’s shape: if the copy does not line up, use "Put up poster" in the menu.` : '';
  return { ok: true, center: mid, quat, w, h, note };
}
function placePoster(center, quat, w, h) {
  poster.position.copy(center); poster.quaternion.copy(quat); poster.visible = true;
  setPosterSize(w, h);
  const s = h / 1.189;                                                      // pop-outs scale with the print (not below a third)
  for (const v of Object.values(views)) v.S0 = v.S0base * clamp(s, 0.35, 1.2);
  S.state = 'ready';
}
function virtualPoster() {
  dropAnchor(); S.restoring = false;
  const head = new THREE.Vector3(), dir = new THREE.Vector3();
  camera.getWorldPosition(head); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
  const c = head.clone().addScaledVector(dir, 1.2); c.y = Math.max(1.35, head.y - 0.05);
  const z = dir.clone().negate(), y = new THREE.Vector3(0, 1, 0), x = new THREE.Vector3().crossVectors(y, z);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  for (const m of cal.markers) scene.remove(m); cal.markers = [];
  placePoster(c, quat, DATA.size_m[0], DATA.size_m[1]);
  setCopy('full');
  hudFor(['A virtual poster hangs in front of you', 'Point at the stack picture or a question: the laser brightens over things that open. Pinch, or pull the trigger.'], 4500);
}

// ---------------------------------------------------------------- remember the poster (spatial anchors, where the browser has them)
let saveAnchor = null, posterAnchor = null, anchorTried = false;
const ANCHOR_KEY = 'posterAR.metriqs.anchor';
function anchorFrame(frame, ref) {
  const session = renderer.xr.getSession();
  if (saveAnchor && frame.createAnchor) {
    const s = saveAnchor; saveAnchor = null;
    const old = JSON.parse(localStorage.getItem(ANCHOR_KEY) || 'null');
    try {
      frame.createAnchor(new XRRigidTransform(s.pos, s.quat), ref).then(async (a) => {
        posterAnchor = a;
        if (a.requestPersistentHandle) {
          if (old && session.deletePersistentAnchor) session.deletePersistentAnchor(old.h).catch(() => {});
          const hnd = await a.requestPersistentHandle(); localStorage.setItem(ANCHOR_KEY, JSON.stringify({ h: hnd, w: s.w, hh: s.h }));
        }
      }).catch((e) => console.warn('anchor', e));
    } catch (e) { console.warn('anchor', e); }
  }
  if (!anchorTried && session && session.restorePersistentAnchor && S.wantAnchor) {
    anchorTried = true;
    const saved = JSON.parse(localStorage.getItem(ANCHOR_KEY) || 'null');
    if (saved) {
      S.restoring = true;
      session.restorePersistentAnchor(saved.h).then((a) => { posterAnchor = a; P.w = saved.w; P.h = saved.hh; })
        .catch(() => { localStorage.removeItem(ANCHOR_KEY); S.restoring = false; startCalibration(); });
    }
  }
  if (posterAnchor) {
    const pose = frame.getPose(posterAnchor.anchorSpace, ref);
    if (pose) {
      const p = pose.transform.position, o = pose.transform.orientation;
      poster.position.set(p.x, p.y, p.z); poster.quaternion.set(o.x, o.y, o.z, o.w);
      if (S.restoring) { S.restoring = false; placePoster(poster.position.clone(), poster.quaternion.clone(), P.w, P.h); hudFor(['Welcome back: the poster is where you left it', 'Not lined up? "Put up poster" in the menu (above the left controller, or on your left wrist) places it again.'], 5000); }
    }
  }
}

// ================================================================ input: hands, controllers, mouse
const pointers = [];
const ray = new THREE.Raycaster();
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);   // spans z 0..-1
function makeLine() {
  const l = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  l.visible = false; l.renderOrder = 12; scene.add(l);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  dot.visible = false; dot.renderOrder = 12; scene.add(dot);
  return { l, dot, glow: 0 };
}
for (let i = 0; i < 2; i++) {
  const c = renderer.xr.getController(i), g = renderer.xr.getControllerGrip(i), h = renderer.xr.getHand(i);
  scene.add(c, g, h);
  const p = { i, kind: 'xr', c, g, h, src: null, isHand: false, down: false, grab: null, armed: true, vis: makeLine() };
  c.addEventListener('connected', (e) => { p.src = e.data; p.isHand = !!e.data.hand; });
  c.addEventListener('disconnected', () => { p.src = null; endGrab(p); });
  c.addEventListener('selectstart', () => onDown(p, false));
  c.addEventListener('selectend', () => onUp(p));
  c.addEventListener('squeezestart', () => { p.gripDown = true; onDown(p, true); });
  c.addEventListener('squeezeend', () => { p.gripDown = false; onUp(p); });
  pointers.push(p);
}
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _q = new THREE.Quaternion();
// where the hand or controller "holds" things: the pinch point (hands) or the controller tip, with the wrist / grip orientation
function holdPose(p) {
  if (p.kind === 'mouse') return p.mouseHold;
  if (p.isHand) {
    const j = p.h.joints || {};
    const t = j['thumb-tip'], ix = j['index-finger-tip'], w = j.wrist;
    if (t && ix && w) {
      const a = t.getWorldPosition(new THREE.Vector3()), b = ix.getWorldPosition(new THREE.Vector3());
      return new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), w.getWorldQuaternion(new THREE.Quaternion()), new THREE.Vector3(1, 1, 1));
    }
  }
  return new THREE.Matrix4().compose(p.c.getWorldPosition(new THREE.Vector3()), p.g.getWorldQuaternion(new THREE.Quaternion()), new THREE.Vector3(1, 1, 1));
}
function tipPos(p) {                                               // the point that touches the paper
  if (p.isHand) { const j = p.h.joints || {}; const ix = j['index-finger-tip']; if (ix) return ix.getWorldPosition(new THREE.Vector3()); }
  return p.c.getWorldPosition(new THREE.Vector3());
}
function pointerRay(p) {
  if (p.kind === 'mouse') return p.ray;
  const o = p.c.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).applyQuaternion(p.c.getWorldQuaternion(new THREE.Quaternion()));
  return new THREE.Ray(o, d);
}
// grabbable things: layers (direct: the hold point inside the layer slab; or along the ray) and stack handles
function layerHit(L, point, rayW) {
  const inv = new THREE.Matrix4().copy(L.g.matrixWorld).invert();
  const half = L.L / 2 + 2, z0 = L.z0 - 2.2, z1 = L.z1 + 2.2;
  if (point) {
    const q = point.clone().applyMatrix4(inv);
    if (Math.abs(q.x) <= half && Math.abs(q.y) <= half && q.z >= z0 && q.z <= z1) return { d: 0, how: 'direct' };
  }
  if (rayW) {
    const r = rayW.clone().applyMatrix4(inv), hit = new THREE.Vector3();
    if (r.intersectBox(new THREE.Box3(new THREE.Vector3(-half, -half, z0), new THREE.Vector3(half, half, z1)), hit)) {
      return { d: hit.applyMatrix4(L.g.matrixWorld).distanceTo(rayW.origin), how: 'ray' };
    }
  }
  return null;
}
function pickGrab(p, wholeStack) {
  const hold = holdPose(p), point = p.kind === 'mouse' ? null : new THREE.Vector3().setFromMatrixPosition(hold), r = pointerRay(p);
  let best = null;
  for (const V of Object.values(views)) {
    if (!V.open) continue;
    V.root.updateMatrixWorld(true);
    const hh = V.handle, hp = hh.getWorldPosition(new THREE.Vector3()), s = V.stack.scale.x;
    const R = V.spec.L * 0.42 * s;
    const nearRing = (pt) => { const l = hh.worldToLocal(pt.clone()); return Math.abs(l.z) * s < 0.035 && Math.abs(Math.hypot(l.x, l.y) * s - R) < 0.035; };
    if (point && nearRing(point)) { best = { kind: 'stack', V, d: -1 }; break; }
    if (r) {
      const ring = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1).applyQuaternion(hh.getWorldQuaternion(new THREE.Quaternion())), hp);
      const hit = r.intersectPlane(ring, new THREE.Vector3());
      if (hit && Math.abs(hit.distanceTo(hp) - R) < 0.04) { const d = hit.distanceTo(r.origin); if (!best || d < best.d) best = { kind: 'stack', V, d }; }
    }
    for (const L of V.layers) {
      const h = layerHit(L, point, r);
      if (h && (!best || h.d < best.d)) best = { kind: wholeStack ? 'stack' : 'layer', V, L, d: h.d };
    }
  }
  return best;
}
function onDown(p, squeeze) {
  p.down = true;
  scene.updateMatrixWorld(true);
  if (S.state === 'calib' && p.kind !== 'mouse') {
    const hitB = pressHit(p); if (hitB) { hitB.userData.press(); return; }
    calTrigger(p);
    return;
  }
  const other = pointers.find((q) => q !== p && q.kind === 'xr' && q.src);
  if (squeeze && other && other.gripDown && startTwoHand(p, other)) return;
  // whatever is nearer wins; touching something directly beats reaching it with the ray
  const b = pressHit(p), bd = b ? pressDist(p, b) : Infinity;
  const g = pickGrab(p, squeeze);
  if (g && g.d < bd) { startGrab(p, g); return; }
  if (b) { b.userData.press(); return; }
  if (other && other.down && other.grab && startTwoHand(p, other)) return;
  const reg = posterHit(p); if (reg) activate(reg.region);
}
function onUp(p) { p.down = false; endGrab(p); if (two && (two.a === p || two.b === p)) two = null; }
// both hands on a structure: the point between them is the pivot; spreading the hands scales, turning them turns it
let two = null;
function handPoint(p) { return new THREE.Vector3().setFromMatrixPosition(holdPose(p)); }
function startTwoHand(p, o) {
  let V = (o.grab && o.grab.V) || (p.grab && p.grab.V);
  const a = handPoint(o), b = handPoint(p), mid = a.clone().add(b).multiplyScalar(0.5);
  if (!V) {                                                         // nothing held: the nearest structure that is out
    let best = 1.5;
    for (const W of Object.values(views)) { if (!W.open) continue; const d = W.root.getWorldPosition(new THREE.Vector3()).distanceTo(mid); if (d < best) { best = d; V = W; } }
  }
  if (!V) return false;
  endGrab(o); endGrab(p);
  two = { V, a: o, b: p, mid0: mid, v0: b.clone().sub(a), pos0: V.root.position.clone(), q0: V.root.quaternion.clone(), s0: V.stack.scale.x };
  return true;
}
function twoHandUpdate() {
  const T = two; if (!T) return;
  if (!T.V.open || (T.a.kind === 'xr' && !T.a.src) || (T.b.kind === 'xr' && !T.b.src)) { two = null; return; }
  const a = handPoint(T.a), b = handPoint(T.b), mid = a.clone().add(b).multiplyScalar(0.5), v = b.clone().sub(a);
  const sNew = clamp(T.s0 * v.length() / Math.max(1e-3, T.v0.length()), T.V.S0 * 0.15, T.V.S0 * 8), k = sNew / T.s0;
  const dq = new THREE.Quaternion().setFromUnitVectors(T.v0.clone().normalize(), v.clone().normalize());
  T.V.root.quaternion.copy(dq).multiply(T.q0);
  T.V.root.position.copy(T.pos0).sub(T.mid0).applyQuaternion(dq).multiplyScalar(k).add(mid);
  T.V.setScale(sNew);
}
function startGrab(p, g) {
  const obj = g.kind === 'stack' ? g.V.root : g.L.g;
  obj.updateMatrixWorld(true);
  const M = grabMatrix(p, g);
  p.grab = { ...g, obj, off: new THREE.Matrix4().copy(M).invert().multiply(obj.matrixWorld) };
  if (g.L) g.L.free = true;
}
function grabMatrix(p, g) {
  if (p.kind === 'mouse') return p.mouseHold;
  if (g && g.d > 0.001) {                                           // a ray grab: hold the thing where the ray met it
    const r = pointerRay(p); return new THREE.Matrix4().compose(r.origin.clone().addScaledVector(r.direction, 0), p.c.getWorldQuaternion(new THREE.Quaternion()), new THREE.Vector3(1, 1, 1));
  }
  return holdPose(p);
}
function updateGrab(p) {
  const G = p.grab; if (!G) return;
  const target = new THREE.Matrix4().multiplyMatrices(grabMatrix(p, G), G.off);
  const parentInv = new THREE.Matrix4().copy(G.obj.parent.matrixWorld).invert();
  const local = parentInv.multiply(target);
  const s = G.obj.scale.clone();
  local.decompose(G.obj.position, G.obj.quaternion, _v);
  G.obj.scale.copy(s);
}
function endGrab(p) {
  const G = p.grab; if (!G) return;
  p.grab = null;
  if (G.L) G.V.release(G.L);
}
function pressHit(p) {
  const vis = pressables.filter((m) => isShown(m));
  if (p.kind !== 'mouse') {                                         // touched with the fingertip / controller tip
    const tp = tipPos(p);
    for (const m of vis) { const l = m.worldToLocal(tp.clone()); const [w, h] = m.userData.size; if (Math.abs(l.x) < w / 2 && Math.abs(l.y) < h / 2 && Math.abs(l.z) < 0.025) return m; }
  }
  const r = pointerRay(p); if (!r) return null;
  ray.ray.copy(r);
  const hits = ray.intersectObjects(vis, false);
  return hits.length ? hits[0].object : null;
}
function pressDist(p, m) {                                          // 0 when touched, else how far along the ray
  if (p.kind !== 'mouse') { const l = m.worldToLocal(tipPos(p)); const [w, h] = m.userData.size; if (Math.abs(l.x) < w / 2 && Math.abs(l.y) < h / 2 && Math.abs(l.z) < 0.025) return 0; }
  const r = pointerRay(p); if (!r) return Infinity;
  ray.ray.copy(r); const hh = ray.intersectObject(m, false)[0]; return hh ? hh.distance : Infinity;
}
function isShown(o) { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; }
function posterHit(p) {
  if (!poster.visible || S.state !== 'ready') return null;
  const r = pointerRay(p); if (!r) return null;
  const inv = new THREE.Matrix4().copy(poster.matrixWorld).invert(), lr = r.clone().applyMatrix4(inv);
  if (Math.abs(lr.direction.z) < 1e-4) return null;
  const t = -lr.origin.z / lr.direction.z; if (t < 0) return null;
  const local = lr.origin.clone().addScaledVector(lr.direction, t);
  const region = regionAt(local);
  return { region, point: poster.localToWorld(local.clone()), t };
}
// touching the paper with the index finger (or the controller tip) opens what is under it
function pokePoster(p) {
  if (!poster.visible || S.state !== 'ready' || p.grab) return;
  const l = posterLocal(tipPos(p));
  if (l.z > 0.045) p.armed = true;
  if (p.armed && Math.abs(l.z) < 0.014) { const r = regionAt(l); if (r) { p.armed = false; activate(r); } }
}

// mouse (desktop preview): click regions and buttons, drag layers or the handle, wheel twists the layer under the mouse
const mouse = { kind: 'mouse', down: false, ray: new THREE.Ray(), mouseHold: new THREE.Matrix4(), grab: null, dragDist: 1, orbit: null };
pointers.push(mouse);
const view = { yaw: 0, pitch: 0, target: new THREE.Vector3(0, 1.45, -1.6), dist: 2.3 };
function setMouseRay(e) {
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera); mouse.ray.copy(ray.ray);
  mouse.mouseHold.makeTranslation(mouse.ray.origin.x + mouse.ray.direction.x * mouse.dragDist, mouse.ray.origin.y + mouse.ray.direction.y * mouse.dragDist, mouse.ray.origin.z + mouse.ray.direction.z * mouse.dragDist);
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
  setMouseRay(e); scene.updateMatrixWorld(true);
  const b = pressHit(mouse); if (b) { b.userData.press(); return; }
  const g = pickGrab(mouse, e.shiftKey);
  if (g) { mouse.dragDist = Math.max(0.2, g.d); setMouseRay(e); startGrab(mouse, g); mouse.down = true; return; }
  const reg = posterHit(mouse); if (reg && reg.region) { activate(reg.region); return; }
  mouse.orbit = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
});
addEventListener('pointermove', (e) => {
  if (renderer.xr.isPresenting) return;
  setMouseRay(e);
  if (mouse.orbit) { view.yaw = mouse.orbit.yaw - (e.clientX - mouse.orbit.x) * 0.005; view.pitch = clamp(mouse.orbit.pitch - (e.clientY - mouse.orbit.y) * 0.004, -1.2, 1.2); }
});
addEventListener('pointerup', () => { mouse.orbit = null; if (mouse.grab) endGrab(mouse); mouse.down = false; });
renderer.domElement.addEventListener('wheel', (e) => {
  if (renderer.xr.isPresenting) return;
  e.preventDefault(); scene.updateMatrixWorld(true);
  const g = mouse.grab || pickGrab(mouse, false);
  if (g && g.L) { g.L.g.rotation.z += (e.deltaY > 0 ? 1 : -1) * 0.5 * Math.PI / 180 * (e.shiftKey ? 10 : 1); if (!mouse.grab) g.V.release(g.L); return; }
  view.dist = clamp(view.dist * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 0.25, 5);
}, { passive: false });
function deskCamera() {
  const t = view.target, d = view.dist;
  camera.position.set(t.x + Math.sin(view.yaw) * Math.cos(view.pitch) * d, t.y + Math.sin(view.pitch) * d, t.z + Math.cos(view.yaw) * Math.cos(view.pitch) * d);
  camera.lookAt(t);
}

// hover: highlight what a pointer is aiming at; rays and a dot where they land
function hover() {
  for (const m of pressables) m.userData.hoverNow = false;
  for (const r of regions) r.hoverNow = false;
  for (const p of pointers) {
    if (p.kind === 'xr' && (!p.src || !renderer.xr.isPresenting)) { if (p.vis) { p.vis.l.visible = p.vis.dot.visible = false; } continue; }
    const r = pointerRay(p); if (!r) continue;
    ray.ray.copy(r);
    let end = null, hot = false;
    const b = pressHit(p);
    if (b) { b.userData.hoverNow = true; hot = true; const hh = ray.intersectObject(b, false)[0]; end = hh ? hh.point : null; }
    else if (!p.grab && !two) {
      const g = S.state === 'ready' ? pickGrab(p, false) : null;
      if (g) { hot = true; if (g.d > 0) end = r.origin.clone().addScaledVector(r.direction, g.d); }
      else { const ph = posterHit(p); if (ph) { end = ph.point; if (ph.region) { ph.region.hoverNow = true; hot = true; } } }
    }
    p.hot = hot;
    if (p.vis) {
      const v = p.vis, len = end ? end.distanceTo(r.origin) : 0.35;
      v.glow += ((hot ? 1 : 0) - v.glow) * 0.35;
      const rad = 0.0007 + 0.0016 * v.glow;
      v.l.visible = !p.grab && !two; v.l.position.copy(r.origin); v.l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), r.direction); v.l.scale.set(rad, rad, len);
      v.l.material.opacity = 0.28 + 0.62 * v.glow; v.l.material.color.setRGB(0.55 + 0.45 * v.glow, 0.85 + 0.15 * v.glow, 1);
      v.dot.visible = !!end && v.l.visible; if (end) { v.dot.position.copy(end); v.dot.scale.setScalar(0.004 + 0.006 * v.glow); }
    }
  }
  for (const m of pressables) if (m.userData.draw && m.userData.hoverNow !== m.userData.hover) { m.userData.hover = m.userData.hoverNow; m.userData.draw(m.userData.hover); }
}

// ================================================================ loop
const clock = new THREE.Clock();
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(clock.getDelta(), 0.25);
  for (let i = tweens.length - 1; i >= 0; i--) { const t = tweens[i]; t.t += dt; const f = Math.min(1, t.t / t.dur); t.fn(f); if (f >= 1) { tweens.splice(i, 1); if (t.done) t.done(); } }
  if (!renderer.xr.isPresenting) deskCamera();
  if (frame) anchorFrame(frame, renderer.xr.getReferenceSpace());
  scene.updateMatrixWorld(true);
  for (const p of pointers) { if (p.grab) updateGrab(p); if (p.kind === 'xr' && p.src && S.state === 'ready') pokePoster(p); }
  placeMenu(); twoHandUpdate(); calPreview();
  for (const V of Object.values(views)) V.update(camera, dt);
  hover();
  renderer.render(scene, camera);
});

// ================================================================ sessions
function useBaseLayer(session) {          // Quest via Link: three's Layers path delivers no frames; take the classic path (see md-vr-lab)
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session), 'renderState');
  if (!desc || !desc.get) return;
  Object.defineProperty(session, 'renderState', { configurable: true, get() { const r = desc.get.call(session); return new Proxy(r, { get(t, k) { if (k === 'layers') return undefined; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } }); } });
}
async function enterXR(mode, how = 'corners') {
  if (renderer.xr.getSession()) return;
  try {
    const session = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking', 'anchors'] });
    useBaseLayer(session);
    S.ar = mode === 'immersive-ar';
    scene.background = S.ar ? null : new THREE.Color(0x101216);
    await renderer.xr.setSession(session);
    $('ui').style.display = 'none';
    anchorTried = false; S.wantAnchor = how === 'corners';
    session.addEventListener('end', () => { two = null; scene.background = DESK_BG; $('ui').style.display = ''; setHud(null); posterAnchor = null; S.restoring = false; for (const p of pointers) endGrab(p); });
    setTimeout(() => {
      if (how === 'virtual' || mode === 'immersive-vr') { S.state = 'ready'; virtualPoster(); return; }
      if (!S.restoring && !posterAnchor) startCalibration();
    }, 900);
  } catch (e) { $('status').textContent = 'Could not start: ' + (e.message || e); }
}

// ================================================================ boot
(async () => {
  DATA = await (await fetch(DATA_URL)).json();
  const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  ILL = await getJSON('data/illus.json');
  for (const v of Object.values(ILL)) { const im = new Image(); im.onload = () => { v.img = im; }; im.src = v.file; }
  buildPoster(); buildMenu();
  const pv = makeView('stack', Object.assign(posterStack({ L: 46, gap: 9, twist: 10 }), { make: (o) => posterStack(Object.assign({ L: 46, gap: 9, twist: 10 }, o)) }), { height: 0.5 });
  const cv = makeView('families', Object.assign(comboStack({ L: 23, gap: 3.3, twist: 10 }), { make: (o) => comboStack(Object.assign({ L: 23, gap: 3.3, twist: 10 }, o)) }), { height: 0.24 });
  pv.S0base = pv.S0; cv.S0base = cv.S0;
  const about = DATA.answers[DATA.popouts[0].about];
  if (about) {
    const [ct, cb] = CHIP[about.chip] || ['', '#555'];
    pv.setInfo(textPanel([
      { text: about.q, size: 42, weight: 700, color: '#fff', gap: 12, chip: { text: ct, bg: cb } },
      ...(about.sub ? [{ text: about.sub, size: 32, color: '#aeb8c6', gap: 16 }] : []),
      { text: about.answer.join(' '), size: 34, color: '#eef2f7', gap: 16 },
      { text: 'Grab a layer (pinch inside it) to pull it out or turn it; let go near its place and it clicks back in. Turn a BaTiO₃ layer and watch the moiré glow and its period change. The ring underneath moves the whole stack. Both grips (or a pinch with the other hand while you hold it), pulled apart: bigger; together: smaller.', size: 30, color: '#9fe8ff', gap: 0 },
    ], { width: 0.3, px: 1300 }));
  }
  // desktop preview: a poster on a virtual wall
  placePoster(new THREE.Vector3(0, 1.45, -1.6), new THREE.Quaternion(), DATA.size_m[0], DATA.size_m[1]);
  S.mode = 'desk';
  if (navigator.xr) {
    const ar = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
    const vr = await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
    $('arBtn').style.display = ar ? '' : 'none'; $('vrBtn').style.display = (vr && !ar) ? '' : 'none';
    $('status').textContent = ar ? 'Ready. Put the headset on in front of the poster and press Start.' : (vr ? 'No see-through mode here: Start in VR shows a virtual poster in a dark room.' : 'No headset found: this is the desktop preview.');
  } else $('status').textContent = 'No WebXR in this browser: this is the desktop preview.';
  $('arBtn').onclick = () => enterXR('immersive-ar', 'corners');
  $('virtBtn').onclick = () => enterXR('immersive-ar', 'virtual');
  $('virtBtn').style.display = $('arBtn').style.display;
  $('vrBtn').onclick = () => enterXR('immersive-vr');
  window.__poster = { ill: () => ILL, two: () => two, startTwoHand, menu: () => menu, calRect, THREE, S, P, views, regions, poster, activate, solveCorners, placePoster, startCalibration, virtualPoster, calTrigger, openAnswer, closeAnswer, pressables, view, camera, renderer, scene, setCopy, data: () => DATA, tilesLoaded: () => tilesLoaded, hud: () => hud.visible, pickGrab, startGrab, endGrab, onDown, onUp, pointers };
})();
