/* Plain-Node checks of the chart SVG (all types × all styles):  node tools/test-chart.js [outdir]  (writes the SVGs when outdir is given) */
'use strict';
const assert = require('assert');
const fs = require('fs'), path = require('path');
const M = require('../shared/model.js');
const P = require('../shared/project.js');
const C = require('../shared/chart.js');

let n = 0;
function test(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }
const TODAY = '2026-12-05';

function fixture() {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s), cat = ed.nodes['cat-topic1'];
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  add({ id: 'p', parent: cat.id, kind: 'group', title: 'NanoFrontier <2026> & "co"', project: { start: '2026-09-01', end: '2028-08-31', funder: 'Novo Nordisk Fonden', grantNo: 'NNF26-1' } });
  add({ id: 'wp1', parent: 'p', kind: 'group', title: 'WP1 Growth' });
  add({ id: 'a', parent: 'wp1', title: 'Grow graphene on SiC', deadline: '2026-10-01', end: '2027-03-31' });
  add({ id: 'b', parent: 'wp1', title: 'Characterise', deadline: '2027-04-15', end: '2027-08-01', after: ['a'] });
  add({ id: 'wp2', parent: 'p', kind: 'group', title: 'WP2 Devices' });
  add({ id: 'c', parent: 'wp2', title: 'Fabricate a very long named device batch for the first round', deadline: '2027-08-15', end: '2028-02-28', after: ['b'] });
  add({ id: 'd', parent: 'wp2', title: 'Early test', deadline: '2026-09-10', end: '2026-11-01', after: ['c'] });   // starts before c ends: conflict
  add({ id: 'e', parent: 'wp2', title: 'Review meeting', deadline: '2027-06-01' });
  add({ id: 'f', parent: 'p', title: 'Write paper' });
  ed.nodes.wp1.timeline = [{ id: 's1', title: 'Report', date: '2027-01-31', type: 'deliverable', ref: 'D1.1' }, { id: 's2', title: 'Wafers ready', date: '2026-11-01', type: 'milestone', ref: 'M1' }];
  ed.nodes.p.timeline = [{ id: 's3', title: 'Final report', date: '2028-08-15', type: 'deliverable', ref: 'D9' }, { id: 's4', title: 'Kick-off', date: '2026-09-01', type: 'milestone', done: true }];
  M.validate(ed);
  const der = M.derive(ed, s, TODAY);
  return P.schedule(ed, der, 'p', TODAY);
}
const sch = fixture();
const out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });
const OPT = { catColor: (c) => '#2f6d9a', project: { funder: 'Novo Nordisk Fonden', grantNo: 'NNF26-1', logo: 'data:image/png;base64,iVBORw0KGgo=' } };

// minimal well-formedness check: tags balance, attributes quoted, no raw & or < in text
function wellFormed(svg) {
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|<!--|[^<]+/g;
  let m, pos = 0;
  while ((m = re.exec(svg))) {
    if (m.index !== pos) throw new Error('unparsable at ' + pos + ': ' + svg.slice(pos, pos + 60));
    pos = re.lastIndex;
    if (!m[2]) { if (/&(?!(amp|lt|gt|quot|#39);)/.test(m[0])) throw new Error('raw & in text: ' + m[0].slice(0, 40)); continue; }
    if (m[4]) continue;
    if (m[1]) { const t = stack.pop(); if (t !== m[2]) throw new Error('mismatched </' + m[2] + '> for <' + t + '>'); } else stack.push(m[2]);
  }
  if (pos !== svg.length) throw new Error('trailing junk');
  if (stack.length) throw new Error('unclosed ' + stack.join(','));
}

for (const type of C.TYPES.map(t => t.id)) for (const style of Object.keys(C.STYLES)) {
  test(`${type} / ${style}: valid SVG, sized, escaped title`, () => {
    for (const frame of [false, true]) {
      const r = C.render(sch, Object.assign({ type, style, frame, deps: true }, OPT));
      assert.ok(r && r.width > 300 && r.height > 80, 'size ' + (r && r.width + 'x' + r.height));
      wellFormed(r.svg);
      assert.ok(!/NaN|undefined|Infinity/.test(r.svg), 'NaN/undefined in ' + (r.svg.match(/.{20}(NaN|undefined|Infinity).{20}/) || [''])[0]);
      assert.ok(r.svg.includes('NanoFrontier &lt;2026&gt; &amp; &quot;co&quot;') || type === 'milestones' && !frame, 'title escaped');
      if (out && frame) fs.writeFileSync(path.join(out, `${type}-${style}.svg`), C.render(sch, { type, style, frame, deps: true, fitWidth: 1500, catColor: OPT.catColor, project: { funder: 'Novo Nordisk Fonden', grantNo: 'NNF26-1' } }).svg);   // as the export makes it
    }
  });
}
test('gantt: bars for dated rows, links drawn, the conflict one is marked', () => {
  const r = C.render(sch, Object.assign({ type: 'gantt', interactive: true }, OPT)).svg;
  assert.strictEqual((r.match(/class="gdep/g) || []).length, 3);
  assert.strictEqual((r.match(/class="gdep bad/g) || []).length, 1);
  assert.ok(/data-grip="left"/.test(r) && /data-port="1"/.test(r), 'grips and link ports when interactive');
  const plain = C.render(sch, Object.assign({ type: 'gantt' }, OPT)).svg;
  assert.ok(!/data-grip|data-port|data-edit/.test(plain), 'none of that in an export');
  assert.ok(!/class="gdep/.test(C.render(sch, Object.assign({ type: 'gantt', deps: false }, OPT)).svg), 'links can be hidden');
});
test('folding hides the rows below; the label column and geometry follow the zoom', () => {
  const full = C.render(sch, Object.assign({ type: 'gantt' }, OPT)), fold = C.render(sch, Object.assign({ type: 'gantt', collapsed: new Set(['wp1', 'wp2']) }, OPT));
  assert.ok(fold.height < full.height);
  assert.ok(C.render(sch, Object.assign({ type: 'gantt', zoom: 'week' }, OPT)).width > full.width);
  assert.ok(C.render(sch, Object.assign({ type: 'gantt', zoom: 'year' }, OPT)).width < full.width);
});
test('milestone markers carry their step id for dragging; milestones chart lists every marker once', () => {
  const g = C.render(sch, Object.assign({ type: 'gantt', interactive: true }, OPT)).svg;
  assert.ok(/data-step="s1"/.test(g));
  const m = C.render(sch, Object.assign({ type: 'milestones' }, OPT)).svg;
  for (const t of ['D1.1', 'M1', 'D9', 'Kick-off', 'Start', 'End']) assert.ok(m.includes(t), t);
});
test('no schedule dates → null (the view shows a hint instead)', () => {
  assert.strictEqual(C.render({ rows: [], range: null }, {}), null);
});
test('labels right of the last bar fit inside the picture (also in the export)', () => {
  for (const type of ['gantt', 'swimlane', 'milestones']) for (const fit of [0, 1400]) {
    const r = C.render(sch, Object.assign({ type, fitWidth: fit, frame: true }, OPT));
    const xs = [...r.svg.matchAll(/<text x="([\d.]+)"(?![^>]*text-anchor)[^>]*>([^<]*)<\/text>/g)].map(m => +m[1] + String(m[2]).replace(/&[a-z#0-9]+;/g, '·').length * 11 * 0.54 * 0.9);
    assert.ok(Math.max(...xs) <= r.width + 4, type + ' ' + fit + ': text reaches ' + Math.round(Math.max(...xs)) + ' of ' + r.width);
  }
});
test('an on-screen chart never gets absurdly wide (week zoom over decades)', () => {
  const s2 = JSON.parse(JSON.stringify(sch)); s2.range = { start: '2000-01-01', end: '2040-12-31' };
  const r = C.render(s2, Object.assign({ type: 'gantt', zoom: 'week' }, OPT));
  assert.ok(r.width < 33000, 'width ' + r.width);
});

test('control characters in titles (pasted from Office) never reach the SVG', () => {
  const s2 = JSON.parse(JSON.stringify(sch));
  s2.rows[1].title = 'Pasted\u000btitle\u0001 here'; s2.rows[1].markers[0].title = 'Bad\u0008 step';
  for (const type of C.TYPES.map(t => t.id)) {
    const r = C.render(s2, Object.assign({ type, frame: true }, OPT)).svg;
    assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(r), type + ' still holds a control character');
  }
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
