// The illustrations of the answer panels: diagrams and plots as SVG (curves computed from the formulas named in the
// captions), atomistic pictures from Blender (tools/illus/blender, files in tools/illus/out). Each entry: the question
// (poster text box), a caption, the kind (diagram / plot / computed / render) and its picture as HTML.
// render.cjs turns them into img/answers/<id>.jpg; data/illus.json lists them for the app.
const W = 1200;
const C = { bg: '#0c0e14', fg: '#e8ecf2', mut: '#aeb8c6', dim: '#6f7a89', cy: '#3fd0ff', ye: '#ffd45a', pk: '#ff7ad9', gr: '#4cc38a', rd: '#ff6b6b', ox: '#3a78c4', gph: '#9aa0a6', bl: '#5b8cff' };
const F = "font-family:'Segoe UI',system-ui,sans-serif";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const T = (x, y, s, { size = 28, fill = C.fg, w = 400, anchor = 'start', it = false } = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${w}" text-anchor="${anchor}"${it ? ' font-style="italic"' : ''} style="${F}">${s}</text>`;
const L = (x1, y1, x2, y2, { stroke = C.fg, w = 3, dash = '', arrow = '' } = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}${arrow ? ` marker-end="url(#${arrow})"` : ''}/>`;
const R = (x, y, w, h, { fill = 'none', stroke = 'none', sw = 3, rx = 0, op = 1 } = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" opacity="${op}"/>`;
const P = (d, { stroke = C.fg, w = 3, fill = 'none', dash = '', arrow = '', op = 1 } = {}) => `<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="${fill}" opacity="${op}"${dash ? ` stroke-dasharray="${dash}"` : ''}${arrow ? ` marker-end="url(#${arrow})"` : ''}/>`;
const Ci = (x, y, r, { fill = C.fg, stroke = 'none', sw = 2, op = 1 } = {}) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" opacity="${op}"/>`;
const markers = () => Object.entries({ a: C.fg, ac: C.cy, ay: C.ye, ap: C.pk, am: C.mut, ag: C.gr, ar: C.rd }).map(([id, col]) =>
  `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${col}"/></marker>`).join('');
const svg = (h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}"><defs>${markers()}</defs>${body}</svg>`;
// a honeycomb row strip (side view of a 2D layer) and a slab
const sheet = (x, y, w, col = C.gph, label = '') => { let s = ''; for (let i = 0; i <= w; i += 18) s += Ci(x + i, y + ((i / 18) % 2 ? -3 : 3), 4.5, { fill: col }); return s + L(x, y, x + w, y, { stroke: col, w: 2 }) + (label ? T(x + w + 16, y + 9, label, { size: 24, fill: C.mut }) : ''); };
// log/linear plot frame: returns {sx, sy, body}
function frame({ x0, y0, w, h, xr, yr, xlog = false, ylog = false, xt = [], yt = [], xl = '', yl = '' }) {
  const fx = (v) => (xlog ? Math.log10(v) : v), fy = (v) => (ylog ? Math.log10(v) : v);
  const sx = (v) => x0 + (fx(v) - fx(xr[0])) / (fx(xr[1]) - fx(xr[0])) * w, sy = (v) => y0 + h - (fy(v) - fy(yr[0])) / (fy(yr[1]) - fy(yr[0])) * h;
  let b = R(x0, y0, w, h, { stroke: '#3a4250', sw: 2 });
  for (const [v, lab] of xt) b += L(sx(v), y0 + h, sx(v), y0 + h + 8, { stroke: C.mut, w: 2 }) + T(sx(v), y0 + h + 36, lab, { size: 22, fill: C.mut, anchor: 'middle' });
  for (const [v, lab] of yt) b += L(x0 - 8, sy(v), x0, sy(v), { stroke: C.mut, w: 2 }) + T(x0 - 14, sy(v) + 8, lab, { size: 22, fill: C.mut, anchor: 'end' });
  b += T(x0 + w / 2, y0 + h + 70, xl, { size: 24, fill: C.fg, anchor: 'middle' });
  b += `<text transform="translate(${x0 - 78},${y0 + h / 2}) rotate(-90)" font-size="24" fill="${C.fg}" text-anchor="middle" style="${F}">${yl}</text>`;
  const id = 'pf' + Math.round(x0 * 7 + y0 * 13 + w);
  b = `<clipPath id="${id}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}"/></clipPath>` + b;
  return { sx, sy, b, clip: (c) => `<g clip-path="url(#${id})">${c}</g>` };
}
const curve = (f, xs, sx, sy, opts) => P(xs.map((x, i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(f(x)).toFixed(1)}`).join(' '), opts);
const range = (a, b, n, log = false) => Array.from({ length: n }, (_, i) => (log ? Math.pow(10, Math.log10(a) + (Math.log10(b) - Math.log10(a)) * i / (n - 1)) : a + (b - a) * i / (n - 1)));
const box = (x, y, w, h, title, lines, col = C.cy) => R(x, y, w, h, { stroke: col, rx: 18, fill: '#121722' }) + T(x + w / 2, y + 42, title, { size: 27, w: 700, anchor: 'middle', fill: col }) + lines.map((l, i) => T(x + w / 2, y + 82 + i * 32, l, { size: 22, fill: C.mut, anchor: 'middle' })).join('');
const img = (file, h) => `<img src="${file}" style="display:block;width:${W}px;height:${h}px;object-fit:contain">`;

export const ILLUS = [];
const add = (id, shape, kind, caption, h, html) => ILLUS.push({ id, shape, kind, caption, w: W, h, html });

// ---------------------------------------------------------------- answered questions
add('q6-gates', 'TextBox 83', 'diagram', 'Dual gates: the top and bottom graphene gates set carrier density n and displacement field D independently. Through an oxide, the bottom capacitance depends on field and temperature.', 600, svg(600,
  (() => {
    let s = '';
    const x = 150, w = 520;
    s += sheet(x, 120, w, C.gph) + T(x + w + 20, 128, 'graphene top gate', { size: 24, fill: C.mut });
    s += R(x, 140, w, 26, { fill: '#2b3445' }) + T(x + w + 20, 160, 'hBN', { size: 24, fill: C.mut });
    s += sheet(x, 190, w, C.ye) + T(x + w + 20, 198, '2D layer', { size: 24, fill: C.ye });
    s += R(x, 212, w, 190, { fill: C.ox, op: 0.75 }) + T(x + w / 2, 300, 'oxide membrane', { size: 30, w: 700, anchor: 'middle' }) + T(x + w / 2, 338, 'ε up to ~10⁴, depends on E and T', { size: 24, anchor: 'middle', fill: '#dfe9ff' });
    s += sheet(x, 424, w, C.gph) + T(x + w + 20, 432, 'graphene bottom gate', { size: 24, fill: C.mut });
    s += P(`M${x},120 H80 V250`, { stroke: C.cy, w: 3 }) + Ci(80, 275, 24, { fill: 'none', stroke: C.cy, sw: 3 }) + T(80, 284, 'V', { size: 26, anchor: 'middle', fill: C.cy, w: 700 });
    s += T(28, 240, 'V_t', { size: 26, fill: C.cy, w: 700 });
    s += P(`M${x},424 H80 V340`, { stroke: C.pk, w: 3 }) + Ci(80, 315, 24, { fill: 'none', stroke: C.pk, sw: 3 }) + T(80, 324, 'V', { size: 26, anchor: 'middle', fill: C.pk, w: 700 });
    s += T(28, 380, 'V_b', { size: 26, fill: C.pk, w: 700 });
    const fx = 985, fy = 300;
    s += L(fx - 150, fy, fx + 150, fy, { stroke: C.mut, w: 2, arrow: 'am' }) + L(fx, fy + 150, fx, fy - 150, { stroke: C.mut, w: 2, arrow: 'am' });
    s += T(fx + 158, fy + 8, 'n', { size: 30, it: true }) + T(fx + 10, fy - 158, 'D', { size: 30, it: true });
    s += L(fx, fy, fx + 100, fy - 100, { stroke: C.cy, w: 4, arrow: 'ac' }) + L(fx, fy, fx + 100, fy + 100, { stroke: C.pk, w: 4, arrow: 'ap' });
    s += T(fx + 106, fy - 104, 'V_t', { size: 24, fill: C.cy }) + T(fx + 106, fy + 124, 'V_b', { size: 24, fill: C.pk });
    s += T(fx, 515, 'n = (C_t V_t + C_b V_b)/e', { size: 25, anchor: 'middle' }) + T(fx, 552, 'D = (C_t V_t − C_b V_b)/2', { size: 25, anchor: 'middle' });
    const sub = (x) => `<tspan font-size="70%" baseline-shift="sub">${x}</tspan>`;
    return s.replace(/([VC])_([tb])/g, (m, p, q) => p + sub(q));
  })()));

add('q1-membranes', 'TextBox 50', 'render', 'Two BaTiO₃ membranes (2 unit cells each), the top one turned by 10° against a graphene layer between them that acts as a lubricant. Spacing exaggerated.', 640, img('../out/q1-membranes.png', 640));

// q2: lattices seen from above: hexagonal on hexagonal (aligned: every atom finds the same site) vs square on hexagonal
add('q2-lattices', 'TextBox 69', 'computed', 'Seen from above. Left: two aligned hexagonal lattices, where every atom sits on the same kind of site and the lateral forces add up. Right: a square oxide lattice (red) on graphene (grey): incommensurate at almost any angle, so the forces largely cancel (superlubricity).', 600, (() => {
  const panel = (ox, top) => {
    let s = `<g clip-path="url(#c${ox})">`;
    const a = 30, cx = ox + 270, cy = 290;
    for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
      const x = cx + a * (i + j / 2), y = cy + a * j * Math.sqrt(3) / 2;
      s += Ci(x, y, 6, { fill: C.gph }) + Ci(x + a / 2, y + a / (2 * Math.sqrt(3)), 6, { fill: C.gph });
    }
    const t = 7 * Math.PI / 180;
    if (top === 'hex') {
      for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) { const x = cx + a * (i + j / 2), y = cy + a * j * Math.sqrt(3) / 2; s += Ci(x, y, 9, { fill: 'none', stroke: C.cy, sw: 3.5 }) + Ci(x + a / 2, y + a / (2 * Math.sqrt(3)), 9, { fill: 'none', stroke: C.cy, sw: 3.5 }); }
    } else {
      const b = a * 3.9 / 2.46;
      for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) { const u = b * i, v = b * j; s += Ci(cx + u * Math.cos(t) - v * Math.sin(t), cy + u * Math.sin(t) + v * Math.cos(t), 10, { fill: 'none', stroke: C.rd, sw: 4 }); }
    }
    return `<clipPath id="c${ox}"><rect x="${ox + 40}" y="40" width="460" height="460" rx="20"/></clipPath>` + s + '</g>' + R(ox + 40, 40, 460, 460, { stroke: '#3a4250', rx: 20 });
  };
  return svg(600, panel(0, 'hex') + panel(620, 'sq') + T(270, 560, 'aligned (commensurate): sticks', { size: 26, anchor: 'middle', fill: C.cy }) + T(890, 560, 'square on hexagonal: slides', { size: 26, anchor: 'middle', fill: C.rd }));
})());

add('q3-bearing', 'TextBox 71', 'render', 'A round oxide membrane on graphene, turned after the device is built: the twist angle becomes a knob in one sample. Graphene as the "skin" of the rough oxide surface.', 640, img('../out/q3-bearing.png', 640));

// q4: what passes a spacer of thickness d: electrostatic moire potential ~ exp(-2 pi d / lambda), contact coupling much shorter
add('q4-spacers', 'TextBox 59', 'plot', 'How much of the oxide\'s influence passes a spacer of thickness d. An electrostatic moiré potential of period λ falls as exp(−2πd/λ), so long periods reach further. Chemical and tunnelling coupling (schematic, decay length 0.15 nm) is gone after one or two layers. Ticks: hBN layers, 0.33 nm each.', 640, (() => {
  const f = frame({ x0: 170, y0: 40, w: 760, h: 470, xr: [0, 3.3], yr: [1e-3, 1], ylog: true, xt: [[0, '0'], [1, '1'], [2, '2'], [3, '3']], yt: [[1, '1'], [0.1, '0.1'], [0.01, '0.01'], [0.001, '0.001']], xl: 'spacer thickness d (nm)', yl: 'fraction that passes' });
  let s = f.b;
  for (let k = 1; k <= 9; k++) s += L(f.sx(0.333 * k), 510, f.sx(0.333 * k), 498, { stroke: C.ye, w: 3 });
  const xs = range(0, 3.3, 120);
  const cols = { 2: C.rd, 5: C.ye, 10: C.gr, 25: C.cy };
  for (const [lam, col] of Object.entries(cols)) {
    s += f.clip(curve((d) => Math.exp(-2 * Math.PI * d / lam), xs, f.sx, f.sy, { stroke: col, w: 4 }));
    const d0 = { 2: 0.62, 5: 2.0, 10: 2.0, 25: 2.0 }[lam], y = Math.exp(-2 * Math.PI * d0 / lam);
    s += T(f.sx(d0) + (lam == 2 ? 14 : 0), f.sy(y) + (lam == 2 ? 0 : -14), `λ = ${lam} nm`, { size: 23, fill: col });
  }
  s += f.clip(curve((d) => Math.exp(-d / 0.15), range(0, 1.1, 60), f.sx, f.sy, { stroke: C.mut, w: 4, dash: '10 8' }));
  s += T(f.sx(0.02), f.sy(0.0016), 'contact coupling', { size: 23, fill: C.mut });
  s += T(960, 300, 'moiré potential', { size: 24, fill: C.fg, w: 700 }) + T(960, 332, 'exp(−2πd/λ)', { size: 24, fill: C.fg });
  s += T(960, 400, 'yellow ticks:', { size: 22, fill: C.ye }) + T(960, 428, 'hBN layers', { size: 22, fill: C.ye });
  return svg(640, s);
})());

// q5: twisting moves the Brillouin zones; K points separate by 2|K| sin(theta/2)
add('q5-twist', 'TextBox 85', 'computed', 'Twisting turns the two layers\' Brillouin zones against each other. Their K points move apart by Δk = 2|K| sin(θ/2), which sets both the moiré period λ = a/(2 sin(θ/2)) and how hard it is for electrons and phonons to cross between the layers. Drawn at θ = 9°.', 600, (() => {
  const cx = 360, cy = 300, Rr = 230, th = 9 * Math.PI / 180;
  const hex = (rot, col) => { const pts = []; for (let k = 0; k < 6; k++) { const t = rot + Math.PI / 6 + k * Math.PI / 3; pts.push([cx + Rr * Math.cos(t), cy - Rr * Math.sin(t)]); } return P('M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' L') + ' Z', { stroke: col, w: 4 }) + pts.map((p, i) => Ci(p[0], p[1], 8, { fill: i % 2 ? col : C.bg, stroke: col, sw: 3 })).join(''); };
  let s = hex(0, C.cy) + hex(th, C.pk) + Ci(cx, cy, 6, { fill: C.fg }) + T(cx - 14, cy + 36, 'Γ', { size: 28 });
  const t0 = Math.PI / 6, k1 = [cx + Rr * Math.cos(t0), cy - Rr * Math.sin(t0)], k2 = [cx + Rr * Math.cos(t0 + th), cy - Rr * Math.sin(t0 + th)];
  s += L(cx, cy, k1[0], k1[1], { stroke: C.cy, w: 2, dash: '6 6' }) + L(cx, cy, k2[0], k2[1], { stroke: C.pk, w: 2, dash: '6 6' });
  s += T(k1[0] + 16, k1[1] + 28, 'K (layer 1)', { size: 23, fill: C.cy }) + T(k2[0] + 18, k2[1] - 6, 'K (layer 2)', { size: 23, fill: C.pk });
  s += P(`M${cx + 80 * Math.cos(t0)},${cy - 80 * Math.sin(t0)} A80,80 0 0 0 ${cx + 80 * Math.cos(t0 + th)},${cy - 80 * Math.sin(t0 + th)}`, { stroke: C.fg, w: 2 }) + T(cx + 96 * Math.cos(t0 + th / 2), cy - 96 * Math.sin(t0 + th / 2) + 8, 'θ', { size: 26 });
  // zoom: the two K points and the mini Brillouin zone
  const zx = 900, zy = 250, d = Math.hypot(k2[0] - k1[0], k2[1] - k1[1]), z = 190 / d;
  s += R(700, 70, 420, 340, { stroke: '#3a4250', rx: 18 }) + T(910, 108, 'near K, enlarged', { size: 22, fill: C.mut, anchor: 'middle' });
  s += Ci(zx - 95, zy + 30, 10, { fill: C.cy }) + Ci(zx + 95, zy + 30, 10, { fill: C.pk });
  s += L(zx - 82, zy + 30, zx + 82, zy + 30, { stroke: C.ye, w: 4, arrow: 'ay' }) + T(zx, zy + 8, 'Δk = 2|K| sin(θ/2)', { size: 25, fill: C.ye, anchor: 'middle' });
  const mh = (ox, oy) => { const p = []; for (let k = 0; k < 6; k++) { const t = k * Math.PI / 3; p.push([ox + 110 * Math.cos(t), oy + 110 * Math.sin(t) * 0.0 + 95 * Math.sin(t)]); } return P('M' + p.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' L') + ' Z', { stroke: C.mut, w: 2, dash: '6 6' }); };
  s += mh(zx, zy + 30) + T(zx, zy + 160, 'moiré Brillouin zone', { size: 22, fill: C.mut, anchor: 'middle' });
  s += T(910, 470, 'λ = a / (2 sin(θ/2))', { size: 27, anchor: 'middle' }) + T(910, 508, 'graphene: λ ≈ 1.6 nm at 9°, 14 nm at 1°', { size: 22, fill: C.mut, anchor: 'middle' });
  void z; return svg(600, s);
})());

// q7: the same weak potential V on a wide and on a flat band
add('q7-flatbands', 'TextBox 123', 'diagram', 'The same weak imprinted potential V (yellow) on a wide band and on a flat band of width W. When V is comparable to W, the imprint can tip the balance between competing phases. Candidates: graphene multilayers, WSe₂, 2D ferromagnets, 2D superconductors.', 560, (() => {
  const band = (ox, Wd, title) => {
    const f = frame({ x0: ox, y0: 60, w: 380, h: 340, xr: [-1, 1], yr: [-1.2, 1.2], xt: [[-1, '−π/a'], [0, '0'], [1, 'π/a']], yt: [], xl: 'momentum k', yl: 'energy' });
    let s = f.b + curve((k) => -Wd * Math.cos(Math.PI * k), range(-1, 1, 80), f.sx, f.sy, { stroke: C.cy, w: 5 });
    s += L(f.sx(1) + 24, f.sy(-Wd), f.sx(1) + 24, f.sy(Wd), { stroke: C.cy, w: 2, arrow: 'ac' }) + L(f.sx(1) + 24, f.sy(Wd), f.sx(1) + 24, f.sy(-Wd), { stroke: C.cy, w: 2, arrow: 'ac' });
    s += T(f.sx(1) + 34, f.sy(0) + 8, 'W', { size: 26, fill: C.cy, it: true });
    s += R(f.sx(-0.2), f.sy(0.13), f.sx(0.2) - f.sx(-0.2), f.sy(-0.13) - f.sy(0.13), { fill: C.ye, op: 0.85 }) + T(f.sx(0), f.sy(0.13) - 10, 'V', { size: 26, fill: C.ye, it: true, anchor: 'middle' });
    return s + T(ox + 190, 40, title, { size: 26, w: 700, anchor: 'middle' });
  };
  return svg(560, band(130, 1.0, 'wide band: V ≪ W, little effect') + band(720, 0.12, 'flat band: V ~ W, phases can change'));
})());

// q8: interaction between two charges in the 2D layer: bare, on a high-k oxide, and cut off by a graphene gate at d = 5 nm
add('q8-screening', 'TextBox 122', 'plot', 'Interaction between two charges in the 2D layer, V(r) = e²/(4πε₀ε r). With hBN on both sides ε ≈ 4. On a high-k oxide ε ≈ (4 + 300)/2: weaker at all distances. A graphene layer 5 nm away cuts the interaction off beyond about 2d, by its image charge (1/r − 1/√(r² + 4d²)). Disorder and correlations live at different r, so the two can be tuned separately.', 640, (() => {
  const f = frame({ x0: 180, y0: 40, w: 760, h: 470, xr: [1, 300], yr: [0.01, 1000], xlog: true, ylog: true, xt: [[1, '1'], [10, '10'], [100, '100']], yt: [[1000, '1000'], [100, '100'], [10, '10'], [1, '1'], [0.1, '0.1'], [0.01, '0.01']], xl: 'distance r (nm)', yl: 'interaction energy (meV)' });
  const k = 1440, xs = range(1, 300, 160, true), d = 5;
  let s = f.b;
  s += f.clip(curve((r) => k / (4 * r), xs, f.sx, f.sy, { stroke: C.fg, w: 4 }) + curve((r) => k / (152 * r), xs, f.sx, f.sy, { stroke: C.bl, w: 4 }) + curve((r) => k / 4 * (1 / r - 1 / Math.sqrt(r * r + 4 * d * d)), xs, f.sx, f.sy, { stroke: C.pk, w: 4 }));
  s += T(f.sx(1.25), f.sy(k / (4 * 1.25)) - 14, 'hBN on both sides (ε ≈ 4)', { size: 22, fill: C.fg });
  s += T(f.sx(1.25), f.sy(k / (152 * 1.25)) - 14, 'on a high-k oxide (ε ≈ 152)', { size: 22, fill: C.bl });
  s += T(f.sx(30), f.sy(0.06), 'graphene layer 5 nm away', { size: 22, fill: C.pk, anchor: 'end' });
  s += T(970, 120, 'e²/4πε₀ = 1.44 eV·nm', { size: 22, fill: C.mut });
  return svg(640, s);
})());

// q9: square on square (twisted) gives a square moire; square on hexagonal gives stripes (computed interference of the lattices)
add('q9-superlattices', 'TextBox 132', 'computed', 'Moiré patterns computed from two overlaid lattices of atoms (bright where the atoms of both coincide, smoothed to show the large-scale pattern). Left: square on square twisted by 6°: a square superlattice. Right: a square lattice on a hexagonal one, matched within 8 % along one direction only: stripes.', 600, `<canvas id="cv" width="1200" height="600"></canvas><script>
  const cv = document.getElementById('cv'), g = cv.getContext('2d');
  g.fillStyle = '${C.bg}'; g.fillRect(0, 0, 1200, 600);
  const rot = (v, t) => [Math.cos(t) * v[0] - Math.sin(t) * v[1], Math.sin(t) * v[0] + Math.cos(t) * v[1]];
  // a lattice of round opaque atoms (radius 0.28 of the spacing) from its real-space basis vectors
  function dots(a1, a2) {
    const det = a1[0] * a2[1] - a1[1] * a2[0], rr = 0.28 * Math.min(Math.hypot(...a1), Math.hypot(...a2));
    return (x, y) => { const u = (x * a2[1] - y * a2[0]) / det, v = (y * a1[0] - x * a1[1]) / det; let best = 1e9;
      for (const du of [0, 1]) for (const dv of [0, 1]) { const i = Math.floor(u) + du, j = Math.floor(v) + dv, px = i * a1[0] + j * a2[0], py = i * a1[1] + j * a2[1]; best = Math.min(best, Math.hypot(x - px, y - py)); }
      return best < rr ? 1 : 0; };
  }
  const t6 = 6 * Math.PI / 180;
  const sqA = dots([1, 0], [0, 1]), sqB = dots(rot([1, 0], t6), rot([0, 1], t6));
  const ah = 1, hex = dots([ah, 0], [ah / 2, ah * Math.sqrt(3) / 2]);
  const as = (ah * Math.sqrt(3) / 2) / 1.08, sqC = dots([0, as], [-as, 0].map((v) => v));
  function draw(ox, f1, f2, col, span) {
    const N = 470, raw = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let t = 0;
      for (let sj = 0; sj < 2; sj++) for (let si = 0; si < 2; si++) { const x = ((i + si / 2) / N - 0.5) * span, y = ((j + sj / 2) / N - 0.5) * span; t += (1 - 0.85 * f1(x, y)) * (1 - 0.85 * f2(x, y)); }
      raw[j * N + i] = t / 4;
    }
    const r = Math.round(N / span * 1.6), sm = new Float32Array(N * N), tmp = new Float32Array(N * N);
    for (let pass = 0; pass < 2; pass++) {
    const src = pass ? sm.slice() : raw;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const ii = i + k; if (ii >= 0 && ii < N) { s += src[j * N + ii]; n++; } } tmp[j * N + i] = s / n; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const jj = j + k; if (jj >= 0 && jj < N) { s += tmp[jj * N + i]; n++; } } sm[j * N + i] = s / n; }
    }
    let lo = 1e9, hi = -1e9; for (const v of sm) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const im = g.createImageData(N, N);
    for (let k = 0; k < N * N; k++) { const b = Math.pow((sm[k] - lo) / (hi - lo), 1.4) * 0.88 + 0.12 * raw[k]; im.data[4 * k] = 12 + b * col[0]; im.data[4 * k + 1] = 14 + b * col[1]; im.data[4 * k + 2] = 20 + b * col[2]; im.data[4 * k + 3] = 255; }
    g.putImageData(im, ox, 40);
    g.strokeStyle = '#3a4250'; g.lineWidth = 2; g.strokeRect(ox, 40, N, N);
  }
  draw(65, sqA, sqB, [243, 108, 245], 40);
  draw(665, hex, sqC, [63, 208, 255], 40);
  g.font = "26px 'Segoe UI', system-ui"; g.textAlign = 'center'; g.fillStyle = '${C.pk}'; g.fillText('square on square, 6°: square superlattice', 300, 555);
  g.fillStyle = '${C.cy}'; g.fillText('square on hexagonal: stripes', 900, 555);
</script>`);

// q10: depolarising field in a thin ferroelectric, screened by graphene electrodes
add('q10-thin', 'TextBox 73', 'diagram', 'A ferroelectric only a few nanometres thick. Without electrodes, the bound charge at its surfaces sets up a depolarising field that opposes the polarisation P. Graphene on both sides supplies screening charge and helps keep P.', 560, (() => {
  const slab = (ox, gph) => {
    let s = '';
    if (gph) s += sheet(ox, 150, 420, C.gph) + sheet(ox, 370, 420, C.gph);
    s += R(ox, 175, 420, 170, { fill: C.ox, op: 0.7 });
    for (let i = 0; i < 6; i++) s += L(ox + 45 + i * 66, 320, ox + 45 + i * 66, 205, { stroke: C.ye, w: 5, arrow: 'ay' });
    for (let i = 0; i < 9; i++) s += T(ox + 28 + i * 46, 198, '+', { size: 26, fill: C.rd, w: 700, anchor: 'middle' }) + T(ox + 28 + i * 46, 340, '−', { size: 28, fill: C.cy, w: 700, anchor: 'middle' });
    if (gph) for (let i = 0; i < 9; i++) s += T(ox + 28 + i * 46, 138, '−', { size: 28, fill: C.cy, w: 700, anchor: 'middle' }) + T(ox + 28 + i * 46, 402, '+', { size: 26, fill: C.rd, w: 700, anchor: 'middle' });
    else for (let i = 0; i < 3; i++) s += L(ox + 110 + i * 100, 225, ox + 110 + i * 100, 300, { stroke: C.pk, w: 4, dash: '8 6', arrow: 'ap' });
    return s;
  };
  let s = slab(80, false) + slab(700, true);
  s += T(290, 70, 'bare membrane', { size: 27, w: 700, anchor: 'middle' }) + T(290, 450, 'depolarising field (pink) fights P', { size: 23, anchor: 'middle', fill: C.pk });
  s += T(910, 70, 'between graphene electrodes', { size: 27, w: 700, anchor: 'middle' }) + T(910, 450, 'screening charge in graphene keeps P', { size: 23, anchor: 'middle', fill: C.gr });
  s += T(600, 520, 'yellow: polarisation P · red/blue: bound and screening charges', { size: 21, anchor: 'middle', fill: C.mut });
  return svg(560, s);
})());

// q12: quantum twisting microscope
add('q12-qtm', 'TextBox 114', 'diagram', 'A quantum twisting microscope: a 2D crystal on the apex of a tip forms a tunnel junction with the sample. The twist θ is turned continuously in situ, and the tunnelling current maps the electronic structure against angle in one experiment.', 580, (() => {
  let s = '';
  s += P('M440,60 L760,60 L640,300 L560,300 Z', { fill: '#2b3445', stroke: C.mut, w: 3 });
  s += sheet(540, 312, 120, C.cy) + T(680, 322, '2D crystal on the tip', { size: 23, fill: C.cy });
  s += P('M520,250 A90,22 0 1 0 680,250', { stroke: C.ye, w: 4, arrow: 'ay' }) + T(700, 240, 'twist θ', { size: 26, fill: C.ye });
  s += L(600, 330, 600, 368, { stroke: C.pk, w: 4, arrow: 'ap' }) + T(616, 360, 'tunnelling current', { size: 22, fill: C.pk });
  s += sheet(220, 384, 760, C.gph) + R(220, 398, 760, 70, { fill: C.ox, op: 0.75 }) + T(600, 444, 'sample: oxide membrane / 2D stack', { size: 25, anchor: 'middle' });
  s += T(600, 530, 'one sample, every angle: a phase map against θ', { size: 25, anchor: 'middle', fill: C.mut });
  return svg(580, s);
})());

// q13: wet release separated from dry assembly
add('q13-stacking', 'TextBox 133', 'diagram', 'Keeping the critical interface dry: the membrane is released and cleaned onto a dry carrier first, then picked up with the 2D stack by standard hot pick-up, so the oxide/2D interface never sees liquid.', 520, svg(520,
  box(20, 60, 270, 300, '1  Grow', ['oxide film on a', 'water-soluble', 'sacrificial layer']) +
  box(320, 60, 270, 300, '2  Release', ['dissolve the', 'sacrificial layer;', 'film on a carrier'], C.bl) +
  box(620, 60, 270, 300, '3  Dry & clean', ['dry carrier,', 'remove residues', '(anneal)'], C.ye) +
  box(920, 60, 260, 300, '4  Dry stack', ['hot pick-up with', 'the 2D layers:', 'interface dry'], C.gr) +
  L(292, 210, 316, 210, { arrow: 'a' }) + L(592, 210, 616, 210, { arrow: 'a' }) + L(892, 210, 916, 210, { arrow: 'a' }) +
  R(20, 400, 570, 50, { fill: '#16304a', rx: 12 }) + T(305, 434, 'wet', { size: 25, anchor: 'middle', fill: C.bl, w: 700 }) +
  R(620, 400, 560, 50, { fill: '#1f3a2a', rx: 12 }) + T(900, 434, 'dry: the oxide/2D interface is formed here', { size: 24, anchor: 'middle', fill: C.gr, w: 700 })));

// q14: a self-driving lab loop
add('q14-loop', 'TextBox 135', 'diagram', 'A self-driving lab closes the loop: fabricate, characterise, update a model, and let the model choose the next stack. Each step can be automated; closing the loop for 2D/3D hybrids is the open goal.', 600, (() => {
  const cx = 600, cy = 300, rx = 330, ry = 200;
  const nodes = [['Fabricate', 'robotic stacking', -90, C.cy], ['Characterise', 'optics, AFM, transport', 0, C.ye], ['Update model', 'machine learning', 90, C.pk], ['Choose next stack', 'where to look next', 180, C.gr]];
  let s = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#3a4250" stroke-width="3" stroke-dasharray="10 10"/>`;
  for (let k = 0; k < 4; k++) {
    const a0 = (nodes[k][2] + 22) * Math.PI / 180, a1 = (nodes[(k + 1) % 4][2] - 22 + (k === 3 ? 360 : 0)) * Math.PI / 180;
    s += P(`M${cx + rx * Math.cos(a0)},${cy + ry * Math.sin(a0)} A${rx},${ry} 0 0 1 ${cx + rx * Math.cos(a1)},${cy + ry * Math.sin(a1)}`, { stroke: C.fg, w: 4, arrow: 'a' });
  }
  for (const [t, sub, ang, col] of nodes) {
    const a = ang * Math.PI / 180, x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
    s += R(x - 140, y - 46, 280, 92, { fill: '#121722', stroke: col, rx: 16 }) + T(x, y - 6, t, { size: 26, w: 700, anchor: 'middle', fill: col }) + T(x, y + 26, sub, { size: 21, anchor: 'middle', fill: C.mut });
  }
  s += T(cx, cy + 10, 'closed loop', { size: 30, w: 700, anchor: 'middle', fill: C.fg });
  return svg(600, s);
})());

// q15: three routes to devices from oxides that resist etching
add('q15-shaping', 'TextBox 137', 'diagram', 'Three ways around etching an oxide: shape it before release (patterned growth or sacrificial layer), cut it after release (mechanically or with a laser), or leave it whole and define the device electrostatically with patterned graphene gates.', 520, svg(520,
  box(30, 60, 360, 320, 'Shape before release', ['patterned growth or', 'patterned sacrificial', 'layer: the membrane', 'comes off in shape']) +
  box(420, 60, 360, 320, 'Cut after release', ['mechanical or laser', 'cutting; ion milling', 'works but damages', '(oxygen vacancies)'], C.ye) +
  box(810, 60, 360, 320, 'Do not etch at all', ['pattern the graphene', 'gates instead; the', 'potential defines', 'the device'], C.gr) +
  T(600, 450, 'which route works best is still open', { size: 25, anchor: 'middle', fill: C.mut })));

// q16: the multiscale chain
add('q16-chain', 'TextBox 151', 'diagram', 'A twisted oxide/2D supercell holds tens of thousands of atoms or more, far beyond direct first-principles calculation. The answer is a chain of methods, each handing its results to the next, from interface chemistry to device transport.', 560, (() => {
  const steps = [['DFT', ['small cells,', 'interface chemistry'], '10²–10³ atoms', C.cy], ['Fitted models', ['tight binding,', 'ML potentials'], 'trained on DFT', C.ye], ['Relaxation', ['the real twisted', 'structure'], '10⁴–10⁶ atoms', C.pk], ['Transport', ['electrons and bands', 'on the relaxed cell'], 'device scale', C.gr]];
  let s = '';
  steps.forEach(([t, l, n, col], i) => { const x = 20 + i * 295; s += box(x, 70, 270, 260, t, l, col) + T(x + 135, 300, n, { size: 22, anchor: 'middle', fill: col, w: 700 }); if (i < 3) s += L(x + 272, 200, x + 291, 200, { arrow: 'a' }); });
  s += L(60, 420, 1140, 420, { stroke: C.mut, w: 3, arrow: 'am' }) + T(600, 470, 'larger systems, coarser descriptions →', { size: 24, anchor: 'middle', fill: C.mut });
  return svg(560, s);
})());

// q17: accuracy against cost (qualitative)
add('q17-mlip', 'TextBox 153', 'diagram', 'Machine-learned potentials trained on DFT reach close to DFT accuracy at a cost that grows linearly with system size, like classical force fields. Classical force fields struggle at oxide/2D interfaces, which mix ionic, covalent and van der Waals bonding. Qualitative.', 600, (() => {
  let s = L(170, 500, 1060, 500, { stroke: C.mut, w: 3, arrow: 'am' }) + L(170, 500, 170, 60, { stroke: C.mut, w: 3, arrow: 'am' });
  s += T(615, 560, 'cost of a large simulation →', { size: 25, anchor: 'middle' }) + `<text transform="translate(120,280) rotate(-90)" font-size="25" fill="${C.fg}" text-anchor="middle" style="${F}">accuracy at oxide/2D interfaces →</text>`;
  const pt = (x, y, col, t, sub) => Ci(x, y, 22, { fill: col }) + T(x + 36, y - 2, t, { size: 27, w: 700, fill: col }) + T(x + 36, y + 30, sub, { size: 21, fill: C.mut });
  s += pt(880, 120, C.cy, 'DFT', 'cost grows ~N³') + pt(300, 420, C.mut, 'classical force fields', 'cost ~N, misses mixed bonding') + pt(360, 150, C.pk, 'ML potentials', 'cost ~N, near-DFT accuracy');
  s += P('M330,400 C320,300 330,230 350,180', { stroke: C.pk, w: 3, dash: '8 8', arrow: 'ap' }) + T(352, 300, 'trained on DFT', { size: 22, fill: C.pk });
  s += P('M860,130 C700,100 520,120 400,145', { stroke: C.cy, w: 2, dash: '6 8', arrow: 'ac' });
  return svg(600, s);
})());

// ---------------------------------------------------------------- open questions (suggested answers in data/drafts.json)
add('o10-excitons', 'TextBox 10', 'diagram', 'Left: an interlayer exciton in a 2D heterobilayer, with the electron in one layer and the hole in the other, so it carries an out-of-plane dipole. Right: a periodic potential imprinted by a twisted oxide forms a lattice of exciton traps. A high-k oxide also weakens the electron–hole binding.', 560, (() => {
  let s = '';
  s += R(80, 90, 160, 60, { fill: '#2b3445' }) + R(80, 330, 160, 60, { fill: '#2b3445' }) + T(160, 128, 'CB', { size: 24, anchor: 'middle', fill: C.mut }) + T(160, 368, 'VB', { size: 24, anchor: 'middle', fill: C.mut });
  s += R(280, 160, 160, 60, { fill: '#2b3445' }) + R(280, 400, 160, 60, { fill: '#2b3445' }) + T(360, 198, 'CB', { size: 24, anchor: 'middle', fill: C.mut }) + T(360, 438, 'VB', { size: 24, anchor: 'middle', fill: C.mut });
  s += T(160, 60, 'layer 1', { size: 25, anchor: 'middle' }) + T(360, 60, 'layer 2', { size: 25, anchor: 'middle' });
  s += Ci(160, 150, 14, { fill: C.cy }) + T(160, 157, '−', { size: 26, anchor: 'middle', w: 700, fill: C.bg }) + Ci(360, 400, 14, { fill: C.rd }) + T(360, 408, '+', { size: 26, anchor: 'middle', w: 700, fill: C.bg });
  s += L(174, 160, 346, 392, { stroke: C.ye, w: 3, dash: '8 6' }) + T(268, 300, 'bound', { size: 22, fill: C.ye, anchor: 'start' });
  s += T(260, 510, 'interlayer exciton: a dipole', { size: 24, anchor: 'middle', fill: C.mut });
  const x0 = 600, w = 540;
  s += P(Array.from({ length: 121 }, (_, i) => { const x = x0 + w * i / 120; const y = 300 + 70 * Math.cos(2 * Math.PI * i / 30); return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join(' '), { stroke: C.pk, w: 4 });
  for (let k = 0; k < 4; k++) s += Ci(x0 + w * (15 + 30 * k) / 120, 352, 16, { fill: C.ye });
  s += T(x0 + w / 2, 160, 'potential from the twisted oxide', { size: 25, anchor: 'middle', fill: C.pk }) + T(x0 + w / 2, 440, 'excitons trapped in the minima', { size: 24, anchor: 'middle', fill: C.ye }) + T(x0 + w / 2, 510, 'switchable with the ferroelectric', { size: 24, anchor: 'middle', fill: C.mut });
  return svg(560, s);
})());

add('o11-vacancies', 'TextBox 11', 'render', 'Oxygen vacancies (glowing) at the surface of a BaTiO₃ membrane under graphene. Each is a positively charged site that dopes the oxide and scatters carriers in the 2D layer. At twisted oxide interfaces, dislocation networks may instead give an ordered pattern.', 640, img('../out/o11-vacancies.png', 640));

add('o14-memory', 'TextBox 14', 'plot', 'A ferroelectric gate shifts the resistance peak of a graphene channel (the Dirac point) depending on which way the polarisation points, so the same gate voltage reads two resistances: a non-volatile memory. Partly switched domains give intermediate states, the basis of a memristor. Schematic curves.', 600, (() => {
  const f = frame({ x0: 170, y0: 50, w: 740, h: 420, xr: [-10, 10], yr: [0, 1.15], xt: [[-10, '−10'], [-5, '−5'], [0, '0'], [5, '5'], [10, '10']], yt: [], xl: 'gate voltage (V)', yl: 'channel resistance' });
  const r = (v0) => (v) => 0.15 + 0.85 / (1 + ((v - v0) / 2.2) ** 2);
  const xs = range(-10, 10, 120);
  let s = f.b + curve(r(-3), xs, f.sx, f.sy, { stroke: C.cy, w: 5 }) + curve(r(3), xs, f.sx, f.sy, { stroke: C.pk, w: 5 });
  s += L(f.sx(0), f.sy(0), f.sx(0), f.sy(1.12), { stroke: C.mut, w: 2, dash: '6 6' });
  s += Ci(f.sx(0), f.sy(r(-3)(0)), 9, { fill: C.cy }) + Ci(f.sx(0), f.sy(r(3)(0)), 9, { fill: C.pk });
  s += T(f.sx(-3), f.sy(1.04), 'P up', { size: 25, fill: C.cy, anchor: 'middle', w: 700 }) + T(f.sx(3), f.sy(1.04), 'P down', { size: 25, fill: C.pk, anchor: 'middle', w: 700 });
  s += T(940, 180, 'read at 0 V:', { size: 24 }) + T(940, 214, 'two states', { size: 24, fill: C.ye }) + T(940, 248, 'without power', { size: 24, fill: C.ye });
  return svg(600, s);
})());

add('o16-conduction', 'TextBox 16', 'diagram', 'Ways for current to cross an ultrathin oxide between two electrodes: direct tunnelling (thinnest), field-assisted Fowler–Nordheim tunnelling, hopping through defect states such as oxygen vacancies, and conduction along a conducting surface or interface. Temperature, thickness and field tell them apart.', 580, (() => {
  let s = R(60, 120, 140, 340, { fill: '#2b3445' }) + R(1000, 120, 140, 340, { fill: '#2b3445' }) + T(130, 100, 'electrode', { size: 23, anchor: 'middle', fill: C.mut }) + T(1070, 100, 'electrode', { size: 23, anchor: 'middle', fill: C.mut });
  s += P('M200,150 L1000,260 L1000,460 L200,460 Z', { fill: C.ox, op: 0.35, stroke: C.ox, w: 3 }) + T(600, 438, 'oxide barrier (tilted by the applied field)', { size: 23, anchor: 'middle', fill: '#cfe0ff' });
  s += L(200, 300, 1000, 300, { stroke: C.cy, w: 4, arrow: 'ac' }) + T(600, 290, 'direct tunnelling', { size: 23, anchor: 'middle', fill: C.cy });
  s += P('M200,222 L723,222', { stroke: C.ye, w: 4, dash: '10 7' }) + L(723, 222, 1000, 222, { stroke: C.ye, w: 4, arrow: 'ay' }) + T(330, 210, 'Fowler–Nordheim', { size: 23, anchor: 'middle', fill: C.ye });
  for (let k = 0; k < 4; k++) s += R(330 + k * 160, 352, 50, 8, { fill: C.pk });
  s += P('M200,380 Q265,330 330,356 Q410,330 490,356 Q570,330 650,356 Q730,330 810,356 Q900,330 1000,380', { stroke: C.pk, w: 3, dash: '8 6', arrow: 'ap' }) + T(600, 400, 'hopping via vacancy states', { size: 23, anchor: 'middle', fill: C.pk });
  s += L(200, 520, 1000, 520, { stroke: C.gr, w: 5, arrow: 'ag' }) + T(600, 556, 'along a conducting surface or interface', { size: 23, anchor: 'middle', fill: C.gr });
  return svg(580, s);
})());

add('o18-temperature', 'TextBox 18', 'plot', 'The Coulomb energy at the scale of the superlattice period, e²/(4πε₀ελ), here for ε = 5 and ε = 50, against the thermal energy at 4 K, 77 K and 300 K. Shorter periods give larger energy scales; screening by the oxide scales them down. Correlated phases need such energy scales to stay large compared with temperature (and the bandwidth small).', 600, (() => {
  const f = frame({ x0: 180, y0: 40, w: 740, h: 440, xr: [1, 50], yr: [0.1, 1000], xlog: true, ylog: true, xt: [[1, '1'], [2, '2'], [5, '5'], [10, '10'], [20, '20'], [50, '50']], yt: [[1000, '1000'], [100, '100'], [10, '10'], [1, '1'], [0.1, '0.1']], xl: 'superlattice period λ (nm)', yl: 'energy (meV)' });
  const xs = range(1, 50, 100, true);
  let s = f.b + curve((l) => 1440 / (5 * l), xs, f.sx, f.sy, { stroke: C.cy, w: 5 }) + curve((l) => 1440 / (50 * l), xs, f.sx, f.sy, { stroke: C.bl, w: 5 });
  for (const [Tk, lab] of [[4, '4 K'], [77, '77 K'], [300, '300 K']]) { const e = 0.08617 * Tk; s += L(f.sx(1), f.sy(e), f.sx(50), f.sy(e), { stroke: C.ye, w: 2, dash: '8 8' }) + T(f.sx(50) + 12, f.sy(e) + 8, `k_BT, ${lab}`.replace('k_BT', 'k<tspan font-size="70%" baseline-shift="sub">B</tspan>T'), { size: 22, fill: C.ye }); }
  s += T(f.sx(1.15), f.sy(1440 / 5 / 1.15) - 14, 'ε = 5', { size: 23, fill: C.cy }) + T(f.sx(1.15), f.sy(1440 / 50 / 1.15) - 14, 'ε = 50', { size: 23, fill: C.bl });
  return svg(600, s);
})());

add('o184-bring', 'TextBox 184', 'diagram', 'What each family brings. 2D materials: atomically clean, twistable interfaces, gating and a wide range of electronic phases. Transition-metal oxides: strong correlations and ferroic orders that persist to room temperature. Together: switchable, structured environments for quantum states.', 600, (() => {
  let s = `<circle cx="420" cy="330" r="245" fill="${C.cy}" fill-opacity="0.12" stroke="${C.cy}" stroke-width="4"/><circle cx="780" cy="330" r="245" fill="${C.ox}" fill-opacity="0.18" stroke="${C.bl}" stroke-width="4"/>`;
  s += T(360, 54, '2D materials', { size: 30, w: 700, anchor: 'middle', fill: C.cy }) + T(840, 54, 'oxides (TMOs)', { size: 30, w: 700, anchor: 'middle', fill: C.bl });
  ['clean, flat interfaces', 'twist angle', 'electrostatic gating', 'Dirac & flat bands', '2D magnets,', 'superconductors'].forEach((t, i) => { s += T(355, 214 + i * 42, t, { size: 22, anchor: 'middle' }); });
  ['ferroelectricity', 'magnetism', 'huge dielectric', 'constant', 'strong correlations', 'to room temperature'].forEach((t, i) => { s += T(845, 214 + i * 42, t, { size: 22, anchor: 'middle' }); });
  s += T(600, 300, 'hybrid', { size: 27, w: 700, anchor: 'middle', fill: C.ye }) + T(600, 334, 'metamaterials', { size: 24, w: 700, anchor: 'middle', fill: C.ye }) + T(600, 374, 'switchable', { size: 21, anchor: 'middle', fill: C.mut }) + T(600, 400, 'environments', { size: 21, anchor: 'middle', fill: C.mut });
  return svg(600, s);
})());

add('o20-family', 'TextBox 20', 'diagram', 'Candidate members of the hybrid family: any crystal that can be made as a free-standing membrane with a clean surface. Suggestions, grouped by family.', 380, svg(380,
  box(20, 40, 370, 300, '2D materials', ['graphene, hBN', 'TMDs (MoS₂, WSe₂, TaS₂)', '2D magnets (CrI₃, CrSBr)', 'MXenes', '2D ferroelectrics', '(In₂Se₃, sliding bilayers)']) +
  box(415, 40, 370, 300, 'Oxide membranes', ['perovskites (SrTiO₃, BaTiO₃)', 'multiferroics (BiFeO₃)', 'manganites', 'cuprates, nickelates', 'spinels, garnets', '(magnetic insulators)'], C.bl) +
  box(810, 40, 370, 300, 'Other membranes', ['Si, Ge, III–V', 'nanomembranes', 'halide perovskites', 'Heusler alloys', 'molecular and', 'organic layers'], C.ye)));

add('o25-assembled', 'TextBox 25', 'render', 'An assembled crystal: graphene, hBN, 2H-TaS₂ and BaTiO₃ layers stacked in a chosen order, each at its own twist angle. Spacing exaggerated.', 900, img('../out/o25-assembled.png', 900));
