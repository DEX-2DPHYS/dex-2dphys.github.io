/* Plain-Node checks of shared/model.js (no dependencies):  node tools/test-model.js */
'use strict';
const assert = require('assert');
const M = require('../shared/model.js');

let n = 0;
function test(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }

const TODAY = '2026-12-05';
function fixture(projectBlock, extra) {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s), cat = ed.nodes['cat-topic1'];
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  add(Object.assign({ id: 'p', parent: cat.id, kind: 'group', title: 'Project', project: projectBlock }, extra || {}));
  add({ id: 't1', parent: 'p', title: 'Task without date' });
  add({ id: 't2', parent: 'p', title: 'Task with own deadline', deadline: '2027-01-15' });
  add({ id: 't3', parent: 'p', title: 'Task after project end', deadline: '2027-09-01' });
  M.validate(ed);
  return { s, ed, der: M.derive(ed, s, TODAY) };
}

test('children of a running project are not overdue (inherit the project END, not its start)', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2027-06-30' });
  const d = der.get('t1');
  assert.strictEqual(d.deadline, '2027-06-30');
  assert.strictEqual(d.overdue, false);
  assert.ok(!d.urg, 'no urgency from a deadline 7 months away, got ' + d.urg);
});

test('a task dated after the project end is flagged late; one inside is not', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2027-06-30' });
  assert.strictEqual(der.get('t3').late, true);
  assert.strictEqual(der.get('t2').late, false);
});

test('urgency ramps as the project end approaches (5 days left: inside the 14-day lead → 2)', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2026-12-10' });
  assert.strictEqual(der.get('t1').urg, 2);
});

test('the project node itself reports no own deadline, so dueItems does not list it', () => {
  const { ed, s, der } = fixture({ start: '2026-10-01', end: '2026-12-10' });
  assert.strictEqual(der.get('p').deadlineOwn, false);
  assert.ok(!M.dueItems(ed, s, TODAY).some(i => i.id === 'p'));
});

test('a project without an end date changes nothing', () => {
  const { der } = fixture({ start: '2026-10-01' });
  assert.strictEqual(der.get('t1').deadline, null);
});

test('isProject / projectEnd', () => {
  assert.strictEqual(M.isProject({ kind: 'group', project: {} }), true);
  assert.strictEqual(M.isProject({ kind: 'group' }), false);
  assert.strictEqual(M.isProject({ project: {} }), false);            // not a subcategory
  assert.strictEqual(M.projectEnd({ project: { end: '2027-01-02' } }), '2027-01-02');
  assert.strictEqual(M.projectEnd({ project: { end: 'soon' } }), null);
});

test('validate keeps step type and ref, drops unknown types', () => {
  const { ed } = fixture({ start: '2026-10-01' }, { timeline: [
    { id: 'a', title: 'Report', date: '2027-03-31', done: false, type: 'deliverable', ref: ' D1.1 ' },
    { id: 'b', title: 'Kick-off', date: '2026-10-01', done: true, type: 'milestone' },
    { id: 'c', title: 'Other', date: '2027-04-01', type: 'bogus' }] });
  const [a, b, c] = ed.nodes.p.timeline;
  assert.deepStrictEqual([a.type, a.ref], ['deliverable', 'D1.1']);
  assert.strictEqual(b.type, 'milestone');
  assert.ok(!('type' in c) && !('ref' in c));
});

test('validate removes a damaged project block, keeps a good one', () => {
  assert.ok(!('project' in fixture('nonsense').ed.nodes.p));
  assert.ok(!('project' in fixture([1, 2]).ed.nodes.p));
  assert.deepStrictEqual(fixture({ start: '2026-10-01', funder: 'X' }).ed.nodes.p.project, { start: '2026-10-01', funder: 'X' });
});

test('a full-copy new edition carries the project block and step types', () => {
  const { ed, s } = fixture({ start: '2026-10-01', end: '2027-06-30' }, { timeline: [{ id: 'a', title: 'D', date: '2027-03-31', type: 'deliverable' }] });
  const next = M.makeEdition(ed, { id: 'n', title: 'n', mode: 'copy' }, s);
  assert.strictEqual(next.nodes.p.project.end, '2027-06-30');
  assert.strictEqual(next.nodes.p.timeline[0].type, 'deliverable');
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
