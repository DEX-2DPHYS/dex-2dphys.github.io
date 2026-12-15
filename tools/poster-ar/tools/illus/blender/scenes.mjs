// Atom scenes for the Blender illustrations of the answer panels, built with the same lattice code as the pop-out stack
// (src/stack.js), written as JSON for render.py.   node tools/illus/blender/scenes.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { honeycomb, bto, tas2, EL } from '../../../src/stack.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const rot = (a, t) => { const c = Math.cos(t), s = Math.sin(t); return { ...a, x: c * a.x - s * a.y, y: s * a.x + c * a.y }; };
// a layer moved into the scene: twist (deg) about z, then shifted; keep() drops atoms (with their bonds and octahedra)
function put(lay, { twist = 0, dx = 0, dy = 0, dz = 0, keep = null, name = 'layer' } = {}) {
  const t = twist * Math.PI / 180;
  const idx = [];
  const atoms = [];
  lay.atoms.forEach((a, i) => { if (!keep || keep(a)) { idx[i] = atoms.length; atoms.push(a); } });
  const tr = (a) => { const r = rot(a, t); return [r.x + dx, r.y + dy, r.z + dz]; };
  const bonds = lay.bonds.filter(([i, j]) => idx[i] !== undefined && idx[j] !== undefined).map(([i, j]) => [idx[i], idx[j]]);
  const kept = new Set(atoms.map((a) => `${a.x.toFixed(3)},${a.y.toFixed(3)},${a.z.toFixed(3)}`));
  const polys = lay.polys.filter((tris) => tris.every((tri) => tri.every((p) => kept.has(`${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}`))))
    .map((tris) => tris.map((tri) => tri.map((p) => tr({ x: p[0], y: p[1], z: p[2] }))));
  return { name, atoms: atoms.map((a) => ({ el: a.el, p: tr(a) })), bonds, polys };
}
const BTO = ['BaO', 'TiO2', 'BaO', 'TiO2'];
const circle = (r) => (a) => Math.hypot(a.x, a.y) <= r;
const scenes = {};

// q1: two oxide membranes twisted against each other, with a graphene layer between them as a lubricant
scenes['q1-membranes'] = {
  az: -38, el: 24, res: [1200, 640],
  layers: [
    put(bto(34, BTO), { name: 'bto-bottom' }),
    put(honeycomb(34, 2.46, 'C', 'C'), { dz: 6 + 6.5, twist: 4, name: 'graphene' }),
    put(bto(34, BTO.slice().reverse()), { dz: 6 + 13, twist: 14, name: 'bto-top' }),
  ],
};

// q3: a round oxide membrane on a graphene sheet, turned like a bearing (render.py adds the curved arrow)
scenes['q3-bearing'] = {
  az: -30, el: 30, res: [1200, 640], arrow: { r: 19, z: 12, from: 25, to: 165 },
  layers: [
    put(honeycomb(56, 2.46, 'C', 'C'), { name: 'graphene' }),
    put(bto(40, BTO), { dz: 3.4 + 0.4, twist: 22, keep: circle(15.5), name: 'bto-disk' }),
  ],
};

// open question 11: oxygen vacancies at the surface of an oxide membrane (glowing), under a graphene layer
{
  const slab = bto(34, BTO);
  const zTop = 6;
  let n = 0;
  const vac = [];
  const keep = (a) => {
    if (a.el !== 'O' || Math.abs(a.z - zTop) > 0.01) return true;
    const h = Math.abs(Math.sin(a.x * 12.9898 + a.y * 78.233) * 43758.5453) % 1;     // fixed pseudo-random pick
    if (h < 0.09 && Math.hypot(a.x, a.y) < 15) { vac.push([a.x, a.y, a.z]); n++; return false; }
    return true;
  };
  const layers = [put(slab, { keep, name: 'bto' }), put(honeycomb(34, 2.46, 'C', 'C'), { dz: zTop + 3.4, twist: 9, name: 'graphene', keep: (a) => a.x > -4 })];
  scenes['o11-vacancies'] = { az: -34, el: 34, res: [1200, 640], glow: vac.map((p) => [p[0], p[1], p[2]]), layers };
}

// open question 25: a tall assembled crystal - many different layers, each at its own twist
{
  const L = 30, layers = [];
  let z = 0;
  const seq = [['g', 0], ['bto', 0], ['h', 7], ['t', 0], ['h', 0], ['bto', 12], ['g', 5], ['t', 18], ['h', 3], ['g', 16]];
  for (const [k, tw] of seq) {
    if (k === 'g') { layers.push(put(honeycomb(L, 2.46, 'C', 'C'), { dz: z, twist: tw, name: 'g' + z })); z += 4.2; }
    if (k === 'h') { layers.push(put(honeycomb(L, 2.50, 'B', 'N'), { dz: z, twist: tw, name: 'h' + z })); z += 4.2; }
    if (k === 't') { z += 1.56; layers.push(put(tas2(L), { dz: z, twist: tw, name: 't' + z })); z += 1.56 + 4.2; }
    if (k === 'bto') { layers.push(put(bto(L, BTO), { dz: z, twist: tw, name: 'b' + z })); z += 6 + 4.2; }
  }
  scenes['o25-assembled'] = { az: -36, el: 20, res: [1100, 900], layers };
}

fs.mkdirSync(path.join(here, 'json'), { recursive: true });
for (const [id, s] of Object.entries(scenes)) {
  s.elements = Object.fromEntries(Object.entries(EL).map(([e, [r, c]]) => [e, { r, c }]));
  fs.writeFileSync(path.join(here, 'json', id + '.json'), JSON.stringify(s));
  console.log(id, s.layers.reduce((n, l) => n + l.atoms.length, 0), 'atoms');
}
