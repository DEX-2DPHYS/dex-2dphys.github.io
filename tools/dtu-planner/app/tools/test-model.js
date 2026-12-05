/* Plain-Node checks of shared/model.js (no dependencies):  node tools/test-model.js */
'use strict';
const assert = require('assert');
const M = require('../shared/model.js');

let n = 0;
function test(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }

const TODAY = '2026-12-05';
function fixture(projectBlock, extra, outerDeadline) {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s), cat = ed.nodes['cat-topic1'];
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  // optional ancestor subcategory with a deadline, the project sits inside it
  const holder = outerDeadline ? add({ id: 'outer', parent: cat.id, kind: 'group', title: 'Outer', deadline: outerDeadline }) : cat;
  add(Object.assign({ id: 'p', parent: holder.id, kind: 'group', title: 'Project', project: projectBlock }, extra || {}));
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

test('the project node has no own deadline (its end is not stored in deadline)', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2026-12-10' });
  assert.strictEqual(der.get('p').deadlineOwn, false);
  // KNOWN GAP, to be closed in step 1: dueItems() and the calendar file only report a node's own deadline, so the
  // project end itself creates no reminder or calendar entry yet (its tasks do inherit the date and its urgency).
});

test('a project without an end date changes nothing: a date from above still passes through', () => {
  assert.strictEqual(fixture({ start: '2026-10-01' }).der.get('t1').deadline, null);
  assert.strictEqual(fixture({ start: '2026-10-01' }, null, '2027-01-10').der.get('t1').deadline, '2027-01-10');
});

test('an earlier date from above wins over a later project end, and the project is flagged late', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2027-06-30' }, null, '2027-01-10');
  assert.strictEqual(der.get('t1').deadline, '2027-01-10');
  assert.strictEqual(der.get('p').late, true);
  assert.strictEqual(der.get('p').inhDeadline, '2027-01-10');
});

test('a later date from above does not push the project end out', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2027-06-30' }, null, '2028-01-01');
  assert.strictEqual(der.get('t1').deadline, '2027-06-30');
  assert.strictEqual(der.get('p').late, false);
});

test('a project that also has its own deadline: the earlier of the two reaches the tasks', () => {
  const { der } = fixture({ start: '2026-10-01', end: '2027-06-30' }, { deadline: '2026-12-08' });
  assert.strictEqual(der.get('t1').deadline, '2026-12-08');
  assert.strictEqual(der.get('t1').urg, 3);   // 3 days away
});

test('a project inside a project cannot outlast the outer one for its tasks', () => {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s);
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  add({ id: 'o', parent: 'cat-topic1', kind: 'group', project: { start: '2026-10-01', end: '2027-01-31' } });
  add({ id: 'i', parent: 'o', kind: 'group', project: { start: '2026-11-01', end: '2027-12-31' } });
  add({ id: 'k', parent: 'i', title: 'task' });
  M.validate(ed);
  const der = M.derive(ed, s, TODAY);
  assert.strictEqual(der.get('k').deadline, '2027-01-31');
  assert.strictEqual(der.get('i').late, true);
});

test('"Make task" on a project (kind removed, block kept) stops it acting as a project', () => {
  const { ed, s } = fixture({ start: '2026-10-01', end: '2026-12-07' });
  delete ed.nodes.p.kind;                      // what C.toTask does
  const der = M.derive(ed, s, TODAY);
  assert.strictEqual(M.isProject(ed.nodes.p), false);
  assert.strictEqual(M.projectEnd(ed.nodes.p), null);
  assert.strictEqual(der.get('t1').deadline, null);
  assert.ok('project' in ed.nodes.p, 'the block is kept so "Make subcategory" can bring it back');
});

test('isProject / projectEnd', () => {
  assert.strictEqual(M.isProject({ kind: 'group', project: {} }), true);
  assert.strictEqual(M.isProject({ kind: 'group' }), false);
  assert.strictEqual(M.isProject({ project: {} }), false);            // not a subcategory
  assert.strictEqual(M.isProject({ kind: 'group', project: [] }), false);   // arrays are not blocks
  assert.strictEqual(M.projectEnd({ kind: 'group', project: { end: '2027-01-02' } }), '2027-01-02');
  assert.strictEqual(M.projectEnd({ kind: 'group', project: { end: 'soon' } }), null);
  assert.strictEqual(M.projectEnd({ kind: 'group', project: { end: '2027-02-30' } }), null);   // not a real date
  assert.strictEqual(M.projectEnd({ project: { end: '2027-01-02' } }), null);                 // not a subcategory
  assert.strictEqual(M.isDate('2028-02-29'), true);
  assert.strictEqual(M.isDate('2027-02-29'), false);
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

test('validate drops project dates that are not real dates, or an end before the start', () => {
  const a = fixture({ start: '2027-13-01', end: '2027-02-30', funder: 'X' }).ed.nodes.p.project;
  assert.deepStrictEqual(a, { funder: 'X' });
  const b = fixture({ start: '2027-06-30', end: '2026-10-01' }).ed.nodes.p.project;
  assert.deepStrictEqual(b, { start: '2027-06-30' });
  const fixes = M.validate(fixture({ start: '2027-06-30', end: '2026-10-01' }).ed);
  assert.ok(fixes.length === 0, 'second validate has nothing left to fix: ' + fixes);
});

test('a project whose end is before today ("ended") hands tasks an overdue deadline', () => {
  const { der } = fixture({ start: '2026-01-01', end: '2026-11-30' });
  assert.strictEqual(der.get('t1').overdue, true);   // open task of a finished project: correct to flag
});

test('a full-copy new edition carries the project block and step types', () => {
  const { ed, s } = fixture({ start: '2026-10-01', end: '2027-06-30' }, { timeline: [{ id: 'a', title: 'D', date: '2027-03-31', type: 'deliverable' }] });
  const next = M.makeEdition(ed, { id: 'n', title: 'n', mode: 'copy' }, s);
  assert.strictEqual(next.nodes.p.project.end, '2027-06-30');
  assert.strictEqual(next.nodes.p.timeline[0].type, 'deliverable');
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
