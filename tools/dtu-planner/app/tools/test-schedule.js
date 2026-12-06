/* Plain-Node checks of the project schedule (Gantt rows):  node tools/test-schedule.js */
'use strict';
const assert = require('assert');
const M = require('../shared/model.js');
const P = require('../shared/project.js');

let n = 0;
function test(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }
const TODAY = '2026-12-05';

function fixture() {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s), cat = ed.nodes['cat-topic1'];
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  add({ id: 'p', parent: cat.id, kind: 'group', title: 'Proj', project: { start: '2026-09-01', end: '2027-08-31' } });
  add({ id: 'wp1', parent: 'p', kind: 'group', title: 'WP1' });                                   // no dates: rolls up
  add({ id: 'a', parent: 'wp1', title: 'Span task', deadline: '2026-10-01', end: '2026-12-31' });
  add({ id: 'b', parent: 'wp1', title: 'Deadline only', deadline: '2027-02-15' });
  add({ id: 'c', parent: 'p', title: 'Undated task' });
  add({ id: 'd', parent: 'p', title: 'Ended unfinished', deadline: '2026-09-10', end: '2026-11-01' });
  add({ id: 'e', parent: 'p', title: 'After the end', deadline: '2027-09-10' });
  add({ id: 'who', parent: 'p', kind: 'person', title: 'Somebody' });
  add({ id: 'out', parent: cat.id, title: 'Outside the project', deadline: '2030-01-01' });
  ed.nodes.wp1.timeline = [{ id: 's1', title: 'D1.1 report', date: '2027-01-31', type: 'deliverable', ref: 'D1.1' }, { id: 's2', title: 'plain', date: '2027-01-01' }, { id: 's3', title: 'M1', date: '2026-11-01', type: 'milestone' }];
  M.validate(ed);
  const der = M.derive(ed, s, TODAY);
  return { ed, der, sch: P.schedule(ed, der, 'p', TODAY) };
}
const row = (sch, id) => sch.rows.find(r => r.id === id);

test('rows follow the tree; people and nodes outside the project are left out', () => {
  const { sch } = fixture();
  assert.deepStrictEqual(sch.rows.map(r => r.id), ['p', 'wp1', 'a', 'b', 'c', 'd', 'e']);
  assert.deepStrictEqual(sch.rows.map(r => r.depth), [0, 1, 2, 2, 1, 1, 1]);
});
test('a subcategory without dates spans its tasks (rolled); tasks keep their own', () => {
  const { sch } = fixture();
  const w = row(sch, 'wp1');
  assert.strictEqual(w.rolled, true); assert.strictEqual(w.start, '2026-10-01'); assert.strictEqual(w.end, '2027-02-15');
  assert.strictEqual(row(sch, 'a').rolled, false);
});
test('a deadline alone is a point; an undated task is listed as undated', () => {
  const { sch } = fixture();
  assert.strictEqual(row(sch, 'b').point, true); assert.strictEqual(row(sch, 'b').start, '2027-02-15');
  assert.strictEqual(row(sch, 'c').undated, true); assert.strictEqual(row(sch, 'c').start, null);
});
test('slipped = ended unfinished; late = ends after the project; groups never slip', () => {
  const { sch } = fixture();
  assert.strictEqual(row(sch, 'd').slipped, true);
  assert.strictEqual(row(sch, 'a').slipped, false);
  assert.strictEqual(row(sch, 'e').late, true); assert.strictEqual(row(sch, 'a').late, false);
  assert.strictEqual(row(sch, 'wp1').slipped, false);
});
test('milestones and deliverables become markers (plain steps do not); the missed one is late', () => {
  const { sch } = fixture();
  const m = row(sch, 'wp1').markers;
  assert.deepStrictEqual(m.map(x => x.type), ['milestone', 'deliverable']);   // by date
  assert.strictEqual(m[0].late, true); assert.strictEqual(m[1].ref, 'D1.1'); assert.strictEqual(m[1].late, false);
});
test('the range covers the project and anything outside it', () => {
  const { sch } = fixture();
  assert.strictEqual(sch.range.start, '2026-09-01'); assert.strictEqual(sch.range.end, '2027-09-10');
  assert.strictEqual(P.dayOf(sch.range, '2026-09-02'), 1); assert.strictEqual(P.dateAt(sch.range, 1), '2026-09-02');
});
test('not a project → null; a project with no dates and no children still works', () => {
  const { ed, der } = fixture();
  assert.strictEqual(P.schedule(ed, der, 'a', TODAY), null);
  delete ed.nodes.p.project.start; delete ed.nodes.p.project.end; ed.nodes.p.children = [];
  const s2 = P.schedule(ed, M.derive(ed, M.defaultSettings(), TODAY), 'p', TODAY);
  assert.strictEqual(s2.rows.length, 1); assert.strictEqual(s2.range, null);
});

test('dragging: move keeps the length, resize changes one end, bad results are refused', () => {
  const t = { deadline: '2026-10-01', end: '2026-10-11' };
  assert.deepStrictEqual(P.drag(t, 'move', 5), { start: '2026-10-06', end: '2026-10-16' });
  assert.deepStrictEqual(P.drag(t, 'right', -3), { start: '2026-10-01', end: '2026-10-08' });
  assert.deepStrictEqual(P.drag(t, 'left', 4), { start: '2026-10-05', end: '2026-10-11' });
  assert.strictEqual(P.drag(t, 'right', -10), null, 'end must stay after the start');
  assert.strictEqual(P.drag(t, 'left', 10), null);
  assert.strictEqual(P.drag({ deadline: '2026-10-01' }, 'right', 2), null, 'a point cannot be stretched');
  assert.deepStrictEqual(P.drag({ deadline: '2026-10-01' }, 'move', -1), { start: '2026-09-30', end: '2026-09-30' });
  assert.strictEqual(P.drag({}, 'move', 1), null, 'no dates');
  const p = M.newNode({ id: 'x', parent: 'root', kind: 'group', project: { start: '2026-10-01', end: '2026-10-01' } });
  assert.strictEqual(P.drag(p, 'right', 0).end, '2026-10-01');
  assert.strictEqual(P.drag(p, 'right', -1), null);
});

test('dependencies: listed with conflicts, cycles refused, links added and removed', () => {
  const { ed, der } = fixture();
  ed.nodes.b.after = ['a'];          // a ends 31 Dec 2026, b is due 15 Feb 2027: fine
  ed.nodes.a.after = ['d'];          // d ends 1 Nov, a starts 1 Oct: conflict
  ed.nodes.e.after = ['zzz'];        // dangling: ignored
  M.validate(ed);
  assert.deepStrictEqual(ed.nodes.e.after, undefined, 'validate drops ids that do not exist');
  const sch = P.schedule(ed, M.derive(ed, M.defaultSettings(), TODAY), 'p', TODAY);
  const dep = (f, t) => sch.deps.find(x => x.from === f && x.to === t);
  assert.strictEqual(dep('a', 'b').conflict, false);
  assert.strictEqual(dep('d', 'a').conflict, true);
  assert.strictEqual(sch.deps.length, 2);
  assert.strictEqual(P.wouldCycle(ed, 'b', 'a'), true, 'b follows a, so a may not follow b');
  assert.strictEqual(P.wouldCycle(ed, 'b', 'e'), false);
  assert.strictEqual(P.wouldCycle(ed, 'a', 'a'), true);
  assert.deepStrictEqual(P.withLink(ed.nodes.b, 'c', true), ['a', 'c']);
  assert.strictEqual(P.withLink(ed.nodes.b, 'a', true), null);
  assert.deepStrictEqual(P.withLink(ed.nodes.b, 'a', false), []);
  assert.ok(!sch.deps.some(x => x.unknown), 'all linked rows here are dated');
  const sch2 = P.schedule(ed, M.derive(ed, M.defaultSettings(), TODAY), 'p', TODAY);
  ed.nodes.c.after = ['a']; M.validate(ed);
  assert.ok(P.schedule(ed, M.derive(ed, M.defaultSettings(), TODAY), 'p', TODAY).deps.find(x => x.to === 'c').unknown, 'undated follower: unknown');
});

test('damaged dates are ignored, not drawn as NaN', () => {
  const { ed } = fixture();
  ed.nodes.a.deadline = 'garbage'; ed.nodes.b.deadline = '2026-13-45'; ed.nodes.wp1.timeline[0].date = 'nope';
  const sch = P.schedule(ed, M.derive(ed, M.defaultSettings(), TODAY), 'p', TODAY);
  assert.ok(row(sch, 'a').undated && row(sch, 'b').undated);
  assert.ok(sch.rows.every(r => r.markers.every(m => M.isDate(m.date))));
  assert.ok(!/NaN/.test(JSON.stringify(sch)));
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
