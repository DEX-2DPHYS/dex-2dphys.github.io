// The METRIQS heterostack, atom by atom: a port of the Blender scripts that drew the poster's picture
// (ADM - 2DPHYS/2026 12 Poster Session/Heterostack figure/build_stack.v6a.py and build_icons.py, Dec 2026).
// Same lattices, same square crop, same bond rules, same TiO6 octahedra, so the same atoms: test/stack.test.mjs checks the counts
// against what Blender logged for the poster (6499 atoms, 8782 bonds, 480 octahedra, 69.1 A, moire period 22.9 A).
//
// Units are Angstrom, z up (Blender's frame). Each layer is built UNtwisted around the stack axis; its twist is a rotation of
// the whole layer about that axis, exactly as the script does (it crops the square first and rotates afterwards).
// Pure JavaScript, no three.js, so it runs in node too.

export const EL = {                       // radius (A), colour (linear RGB) - as in the Blender script
  C: [0.34, [0.30, 0.30, 0.32]],
  B: [0.34, [0.95, 0.42, 0.42]],
  N: [0.34, [0.06, 0.12, 0.85]],
  Ba: [0.78, [0.02, 0.55, 0.10]],
  Ti: [0.46, [0.55, 0.57, 0.60]],
  O: [0.36, [0.85, 0.02, 0.01]],
  Ta: [0.62, [0.10, 0.40, 0.95]],
  S: [0.46, [0.95, 0.75, 0.05]],
};
export const ATOM_SCALE = 1.25, BOND_R = 0.16;
export const OCTA_RGB = [0.25, 0.55, 1.0], OCTA_ALPHA = 0.55;
export const GLOW_RGB = [1.0, 0.30, 0.95];
export const A_BTO = 4.00;

const f32 = Math.fround;                  // mathutils.Vector is single precision: the crop must see the same numbers

function lattice(L, a1, a2, basis, z0) {
  const n = Math.floor(L / Math.min(Math.hypot(a1[0], a1[1]), Math.hypot(a2[0], a2[1]))) + 4;
  const out = [];
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const ox = f32(f32(f32(a1[0]) * i) + f32(f32(a2[0]) * j)), oy = f32(f32(f32(a1[1]) * i) + f32(f32(a2[1]) * j));
      for (const [el, [bx, by], dz] of basis) {
        const x = ox + bx, y = oy + by;
        if (Math.abs(x) <= L / 2 && Math.abs(y) <= L / 2) out.push({ el, x: f32(x), y: f32(y), z: f32(z0 + dz) });
      }
    }
  }
  return out;
}

function connect(atoms, pairs, dmax) {
  const ok = (a, b) => pairs.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
  const bonds = [];
  for (let k = 0; k < atoms.length; k++) {
    for (let m = k + 1; m < atoms.length; m++) {
      const A = atoms[k], B = atoms[m];
      if (!ok(A.el, B.el)) continue;
      if (Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z) < dmax) bonds.push([k, m]);
    }
  }
  return bonds;
}

// TiO6 octahedra: the convex hull of the O neighbours (< 2.1 A) of every Ti; 6 -> octahedron, 5 (flake face/edge) -> pyramid,
// fewer are cut-edge fragments and skipped. Returned as triangles (each a list of 3 [x,y,z]).
function octahedra(atoms) {
  const oxy = atoms.filter((a) => a.el === 'O');
  const polys = [];
  for (const ti of atoms) {
    if (ti.el !== 'Ti') continue;
    const nb = oxy.filter((o) => Math.hypot(o.x - ti.x, o.y - ti.y, o.z - ti.z) < 2.1).map((o) => [o.x, o.y, o.z]);
    if (nb.length < 5) continue;
    polys.push(hull(nb));
  }
  return polys;
}

// convex hull of a handful of points: every plane through three of them with all others on one side is a face; points on the
// same plane are gathered and fanned once (the square base of a pyramid would otherwise be covered twice)
function hull(P) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const c = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[1] / P.length, s[2] + p[2] / P.length], [0, 0, 0]);
  const tris = [], seen = new Set();
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (let k = j + 1; k < P.length; k++) {
    let n = cross(sub(P[j], P[i]), sub(P[k], P[i]));
    const len = Math.hypot(...n); if (len < 1e-6) continue;
    n = n.map((v) => v / len);
    if (dot(n, sub(c, P[i])) > 0) n = n.map((v) => -v);            // outward
    const d = P.map((p) => dot(n, sub(p, P[i])));
    if (d.some((v) => v > 1e-4)) continue;
    const on = P.map((_, m) => m).filter((m) => Math.abs(d[m]) <= 1e-4);
    const key = on.join(','); if (seen.has(key)) continue; seen.add(key);
    const fc = on.reduce((s, m) => [s[0] + P[m][0] / on.length, s[1] + P[m][1] / on.length, s[2] + P[m][2] / on.length], [0, 0, 0]);
    const u = sub(P[on[0]], fc), v = cross(n, u);
    on.sort((a, b) => Math.atan2(dot(sub(P[a], fc), v), dot(sub(P[a], fc), u)) - Math.atan2(dot(sub(P[b], fc), v), dot(sub(P[b], fc), u)));
    for (let m = 1; m + 1 < on.length; m++) tris.push([P[on[0]], P[on[m]], P[on[m + 1]]]);
  }
  return tris;
}

// ---------------------------------------------------------------- layers (each centred on z = 0 of its own; zc = where it sits)
export function honeycomb(L, a, e1, e2) {
  const a1 = [a, 0], a2 = [a / 2, a * Math.sqrt(3) / 2];
  const atoms = lattice(L, a1, a2, [[e1, [0, 0], 0], [e2, [a / 2, a / (2 * Math.sqrt(3))], 0]], 0);
  return { atoms, bonds: connect(atoms, [[e1, e2]], a / Math.sqrt(3) * 1.15), polys: [], z0: 0, z1: 0 };
}
export function bto(L, order) {                  // two unit cells of cubic BaTiO3, planes 2.0 A apart, listed bottom to top
  const a = A_BTO, basis = [];
  order.forEach((pl, k) => {
    const dz = 2.0 * k;
    if (pl === 'BaO') basis.push(['Ba', [0, 0], dz], ['O', [a / 2, a / 2], dz]);
    else basis.push(['Ti', [a / 2, a / 2], dz], ['O', [a / 2, 0], dz], ['O', [0, a / 2], dz]);
  });
  const atoms = lattice(L, [a, 0], [0, a], basis, 0);
  return { atoms, bonds: connect(atoms, [['Ti', 'O']], 2.1), polys: octahedra(atoms), z0: 0, z1: 2.0 * (order.length - 1) };
}
export function tas2(L) {                        // 2H-TaS2: Ta triangular lattice a = 3.31 A, S at +-1.56 A (trigonal prismatic)
  const a = 3.31, s = [a / 2, a / (2 * Math.sqrt(3))];
  const atoms = lattice(L, [a, 0], [a / 2, a * Math.sqrt(3) / 2], [['Ta', [0, 0], 0], ['S', s, 1.56], ['S', s, -1.56]], 0);
  return { atoms, bonds: connect(atoms, [['Ta', 'S']], 2.6), polys: [], z0: -1.56, z1: 1.56 };
}

function place(lay, name, label, kind, zBase, twist) {   // zBase: where the layer's own z = 0 goes
  return Object.assign(lay, { name, label, kind, zc: zBase, twist });
}

// The poster's stack, bottom to top: graphene | BaTiO3 (2 u.c.) | hBN | 2H-TaS2 | hBN | BaTiO3 (twisted) | graphene (twisted).
export function posterStack({ L = 46, gap = 9, twist = 10 } = {}) {
  const layers = [];
  let z = 0;
  layers.push(place(honeycomb(L, 2.46, 'C', 'C'), 'g1', 'graphene', 'graphene', z, 0));
  z += gap; layers.push(place(bto(L, ['BaO', 'TiO2', 'BaO', 'TiO2']), 'bto1', 'BaTiO₃ (2 unit cells)', 'bto', z, 0)); z += 6;
  z += gap; layers.push(place(honeycomb(L, 2.50, 'B', 'N'), 'hbn1', 'hBN', 'hbn', z, 0));
  z += gap + 1.56; layers.push(place(tas2(L), 'tas2', '2H-TaS₂', 'tas2', z, 0)); const zt = z;
  z += 1.56 + gap; layers.push(place(honeycomb(L, 2.50, 'B', 'N'), 'hbn2', 'hBN', 'hbn', z, 0));
  z += gap; layers.push(place(bto(L, ['TiO2', 'BaO', 'TiO2', 'BaO']), 'bto2', 'BaTiO₃ (2 unit cells), twisted', 'bto', z, twist)); z += 6;
  z += gap; layers.push(place(honeycomb(L, 2.46, 'C', 'C'), 'g2', 'graphene, twisted', 'graphene', z, twist));
  return { L, gap, layers, zTop: z, zGlow: zt, glow: ['bto1', 'bto2'] };
}

// The bottom-right box ("METRIQS metamaterials combine 2 nanomaterial families"): BaTiO3 / 2H-TaS2 / BaTiO3, top twisted.
export function comboStack({ L = 23, gap = 3.3, twist = 10 } = {}) {
  const layers = [];
  let z = 0;
  layers.push(place(bto(L, ['BaO', 'TiO2', 'BaO', 'TiO2']), 'bto1', 'BaTiO₃: a transition metal oxide', 'bto', z, 0)); z += 6;
  z += gap + 1.56; layers.push(place(tas2(L), 'tas2', '2H-TaS₂: a 2D material', 'tas2', z, 0)); const zt = z;
  z += 1.56 + gap; layers.push(place(bto(L, ['TiO2', 'BaO', 'TiO2', 'BaO']), 'bto2', 'BaTiO₃, twisted', 'bto', z, twist)); z += 6;
  return { L, gap, layers, zTop: z, zGlow: zt, glow: ['bto1', 'bto2'] };
}

// moire of two square lattices (period a) twisted by dTheta: q_i = R(th2) G_i - R(th1) G_i, period a / (2 sin(dTheta/2))
export function moireQ(th1, th2, a = A_BTO) {
  const g = 2 * Math.PI / a, q = [];
  for (const [gx, gy] of [[g, 0], [0, g]]) {
    const r = (t) => [Math.cos(t) * gx - Math.sin(t) * gy, Math.sin(t) * gx + Math.cos(t) * gy];
    const p2 = r(th2), p1 = r(th1);
    q.push([p2[0] - p1[0], p2[1] - p1[1]]);
  }
  return q;
}
export function moirePeriod(dTheta, a = A_BTO) {
  const s = Math.abs(Math.sin(dTheta / 2));
  return s < 1e-6 ? Infinity : a / (2 * s);
}
