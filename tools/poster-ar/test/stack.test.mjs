// The port must make the poster's atoms: these are the numbers Blender printed when it rendered the poster
// (Heterostack figure/render_poster.log: build_stack.v6a.py size=46 gap=9, twist 10).   node test/stack.test.mjs
import { posterStack, comboStack, moirePeriod } from '../src/stack.js';

let fail = 0;
const ok = (name, cond, info = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) fail++; };
const count = (S) => S.layers.reduce((s, l) => [s[0] + l.atoms.length, s[1] + l.bonds.length, s[2] + l.polys.length], [0, 0, 0]);

const t0 = Date.now();
const P = posterStack({ L: 46, gap: 9, twist: 10 });
const [na, nb, np] = count(P);
ok('poster stack: 6499 atoms, as in the Blender render', na === 6499, `${na} atoms`);
ok('poster stack: 8782 bonds', nb === 8782, `${nb} bonds`);
ok('poster stack: 480 TiO6 octahedra / pyramids', np === 480, `${np}`);
ok('poster stack: 69.1 A high', Math.abs(P.zTop - 69.12) < 0.05, `${P.zTop.toFixed(2)} A`);
ok('moire period at 10 degrees: 22.9 A', Math.abs(moirePeriod(10 * Math.PI / 180) - 22.9) < 0.05, moirePeriod(10 * Math.PI / 180).toFixed(2) + ' A');
ok('moire period at 20 degrees: 11.5 A (the B version)', Math.abs(moirePeriod(20 * Math.PI / 180) - 11.5) < 0.05);
const polyTris = P.layers.flatMap((l) => l.polys).map((p) => p.length);
ok('octahedra have 8 faces, pyramids 4 + a square base (6 triangles)', polyTris.every((n) => n === 8 || n === 6), [...new Set(polyTris)].join(','));
ok('built in under 3 s', Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
const C = comboStack();
const [ca, cb] = count(C);
console.log(`combo (bottom-right box): ${ca} atoms, ${cb} bonds, ${C.zTop.toFixed(1)} A`);
ok('combo stack builds', ca > 500 && cb > 500);
process.exit(fail ? 1 : 0);
