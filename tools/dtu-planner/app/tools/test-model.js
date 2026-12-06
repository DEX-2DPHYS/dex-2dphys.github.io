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

// ---------- work spans inside a project (step 1) ----------
function spanFixture(projectBlock, spans) {   // spans: [{id, deadline, end, stage}] as tasks of the project
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s);
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  if (projectBlock) add({ id: 'p', parent: 'cat-topic1', kind: 'group', title: 'Project', project: projectBlock });
  for (const sp of spans) add(Object.assign({ parent: projectBlock ? 'p' : 'cat-topic1', title: sp.id }, sp));
  M.validate(ed);
  return { s, ed, der: M.derive(ed, s, TODAY) };
}

test('REGRESSION: a period outside a project keeps the old rules (urgency 2 while running, never overdue)', () => {
  const { der } = spanFixture(null, [{ id: 'run', deadline: '2026-11-01', end: '2027-03-31' }, { id: 'old', deadline: '2026-09-01', end: '2026-10-31' }]);
  assert.strictEqual(der.get('run').urg, 2); assert.strictEqual(der.get('run').now, true);
  assert.strictEqual(der.get('old').overdue, false); assert.ok(!der.get('old').urg);
  assert.ok(!('slipped' in der.get('run')));
});

test('a running span in a project is calm until its END nears', () => {
  const P = { start: '2026-01-01', end: '2027-12-31' };
  const { der } = spanFixture(P, [{ id: 'far', deadline: '2026-11-01', end: '2027-03-31' }, { id: 'near', deadline: '2026-11-01', end: '2026-12-15' }, { id: 'final', deadline: '2026-11-01', end: '2026-12-07' }]);
  assert.ok(!der.get('far').urg);              // 4 months left
  assert.strictEqual(der.get('near').urg, 2);  // 10 days left, inside the 14-day lead
  assert.strictEqual(der.get('final').urg, 3); // 2 days left
  assert.strictEqual(der.get('far').now, true);
});

test('a span that ended unfinished is overdue (slipped); finished, it is not', () => {
  const P = { start: '2026-01-01', end: '2027-12-31' };
  const { der, ed, s } = spanFixture(P, [{ id: 'late', deadline: '2026-09-01', end: '2026-10-31' }, { id: 'ok', deadline: '2026-09-01', end: '2026-10-31', stage: 3 }]);
  assert.strictEqual(der.get('late').overdue, true); assert.strictEqual(der.get('late').slipped, true); assert.strictEqual(der.get('late').urg, 3);
  assert.strictEqual(der.get('ok').overdue, false); assert.ok(!der.get('ok').slipped);
  const due = M.dueItems(ed, s, TODAY);
  assert.ok(due.some(i => i.id === 'late' && i.overdue && i.days < 0));
  assert.ok(!due.some(i => i.id === 'ok'));
});

test('a span in a project is not listed as "happening now" every day, only as its end nears', () => {
  const P = { start: '2026-01-01', end: '2027-12-31' };
  const { ed, s } = spanFixture(P, [{ id: 'far', deadline: '2026-11-01', end: '2027-03-31' }]);
  assert.ok(!M.dueItems(ed, s, TODAY).some(i => i.id === 'far'));
  const { ed: e2, s: s2 } = spanFixture(null, [{ id: 'far', deadline: '2026-11-01', end: '2027-03-31' }]);
  assert.ok(M.dueItems(e2, s2, TODAY).some(i => i.id === 'far' && i.now), 'outside a project it still is (old behaviour)');
});

test('a span not yet started ramps towards its START', () => {
  const P = { start: '2026-01-01', end: '2027-12-31' };
  const { der } = spanFixture(P, [{ id: 'soon', deadline: '2026-12-10', end: '2027-02-01' }, { id: 'later', deadline: '2027-06-01', end: '2027-08-01' }]);
  assert.strictEqual(der.get('soon').urg, 2); assert.strictEqual(der.get('soon').now, false);
  assert.ok(!der.get('later').urg);
});

test('the project node itself: ramps to its end, slips when over, reports its end in dueItems', () => {
  const near = spanFixture({ start: '2026-01-01', end: '2026-12-15' }, []);
  assert.strictEqual(near.der.get('p').urg, 2);
  const item = M.dueItems(near.ed, near.s, TODAY).find(i => i.id === 'p');
  assert.ok(item && item.project && item.days === 10 && /project end/.test(item.title));
  const over = spanFixture({ start: '2026-01-01', end: '2026-11-30' }, [{ id: 'k' }]);
  assert.strictEqual(over.der.get('p').slipped, true); assert.strictEqual(over.der.get('p').overdue, true);
  assert.ok(M.dueItems(over.ed, over.s, TODAY).some(i => i.id === 'p' && i.overdue));
  const calm = spanFixture({ start: '2026-01-01', end: '2028-12-31' }, []);
  assert.ok(!M.dueItems(calm.ed, calm.s, TODAY).some(i => i.id === 'p'));
});

test('a project with status "done" is done and silent; its open milestones are still reported', () => {
  const { ed, s, der } = spanFixture({ start: '2026-01-01', end: '2026-11-30', status: 'done' }, []);
  assert.strictEqual(der.get('p').done, true); assert.ok(!der.get('p').slipped);
  ed.nodes.p.timeline = [{ id: 'm', title: 'Final report', date: '2026-12-08', done: false, type: 'deliverable' }];
  M.validate(ed);
  const due = M.dueItems(ed, s, TODAY);
  assert.ok(due.some(i => i.step === 'm'), 'open milestone of a finished project is still reported');
  assert.ok(!due.some(i => i.id === 'p' && !i.step));
});

test('a project start in the future: nothing urgent far ahead, urgent as the start nears', () => {
  assert.ok(!spanFixture({ start: '2027-06-01', end: '2028-05-31' }, []).der.get('p').urg);
  assert.strictEqual(spanFixture({ start: '2026-12-10', end: '2028-05-31' }, []).der.get('p').urg, 2);
});

test('projectLabel', () => {
  const f = (block, today) => { const x = spanFixture(block, []); return M.projectLabel(M.derive(x.ed, x.s, today).get('p'), today); };
  assert.strictEqual(f({ start: '2026-01-01', end: '2026-12-17' }, TODAY), '12 d left');
  assert.strictEqual(f({ start: '2026-01-01', end: '2026-12-05' }, TODAY), 'ends today');
  assert.strictEqual(f({ start: '2026-01-01', end: '2026-12-02' }, TODAY), '3 d late');
  assert.strictEqual(f({ start: '2027-02-05', end: '2028-01-01' }, TODAY), 'starts in 2 mo');
  assert.strictEqual(f({ start: '2026-01-01', end: '2027-12-05' }, TODAY), '12 mo left');
  assert.strictEqual(f({ start: '2026-01-01' }, TODAY), '');
  assert.strictEqual(f({ start: '2026-01-01', end: '2026-12-17', status: 'done' }, TODAY), '');
});

test('projectHealth: time elapsed against progress', () => {
  const h = (block, stages) => { const x = spanFixture(block, stages.map((st, i) => ({ id: 'k' + i, stage: st }))); return M.projectHealth(M.derive(x.ed, x.s, TODAY).get('p'), TODAY); };
  // 2026-12-05 is 50 % through 2026-10-01 .. 2027-02-01 (the project is 123 days long, 65 days in = 53 %)
  const P = { start: '2026-10-01', end: '2027-02-01' };
  assert.strictEqual(h(P, [3, 3]), null);                      // 100 % done = finished, nothing to watch
  assert.strictEqual(h(P, [2, 1]).state, 'ok');               // 50 % done, 53 % elapsed
  assert.strictEqual(h(P, [1, 1]).state, 'watch');            // 33 % done: 20 points behind
  assert.strictEqual(h(P, [0, 0]).state, 'late');             // 0 % done: 53 points behind
  assert.ok(Math.abs(h(P, [0]).elapsed - 65 / 123) < 1e-9);
  assert.strictEqual(h({ start: '2027-06-01', end: '2028-06-01' }, [0]).state, 'ok');   // not started
  assert.strictEqual(h({ end: '2027-02-01' }, [0]), null);    // no start: nothing to compare
  assert.strictEqual(h({ start: '2026-01-01', end: '2026-11-30' }, [0]).state, 'late');   // slipped
  assert.strictEqual(h({ start: '2026-10-01', end: '2027-02-01', status: 'done' }, [0]), null);
});

test('subtasks of a running work span inside a project inherit its END (not overdue)', () => {
  const { s, ed } = fixture({ start: '2026-01-01', end: '2027-12-31' });
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); return x; };
  add({ id: 'wp', parent: 'p', title: 'WP', deadline: '2026-11-01', end: '2027-03-01' });
  add({ id: 'wpt', parent: 'wp', title: 'sub' });
  M.validate(ed);
  const d = M.derive(ed, s, TODAY).get('wpt');
  assert.strictEqual(d.deadline, '2027-03-01');
  assert.strictEqual(d.overdue, false);
});

test('reminder for a project that has not started names its start, not its end', () => {
  const { s, ed } = fixture({ start: '2026-12-08', end: '2027-12-31' });
  const it = M.dueItems(ed, s, TODAY).find(x => x.id === 'p');
  assert.ok(it, 'listed');
  { assert.ok(/starts/.test(it.title), it.title); assert.strictEqual(it.deadline, '2026-12-08'); assert.strictEqual(it.days, 3); }
});

test('a done or on-hold project is quiet inside; a planned one waits for its start', () => {
  for (const status of ['done', 'on hold']) {
    const { s, ed, der } = fixture({ start: '2026-01-01', end: '2026-11-01', status });
    for (const id of ['t1', 't2', 't3']) { assert.strictEqual(der.get(id).overdue, false, status + ' ' + id); assert.ok(!der.get(id).urg, status + ' ' + id); }
    assert.strictEqual(M.dueItems(ed, s, TODAY).filter(x => x.id !== 'p').length, 0, status);
  }
  const { der } = fixture({ start: '2026-11-01', end: '2027-11-01', status: 'planned' });
  assert.ok(!der.get('p').now && !der.get('p').slipped, 'planned does not run');
  const act = fixture({ start: '2026-01-01', end: '2026-11-01', status: 'active' });
  assert.strictEqual(act.der.get('p').slipped, true);
});

test('new edition: a task picked by hand survives when its finished project is left behind', () => {
  const { s, ed } = fixture({ start: '2026-01-01', end: '2026-06-01', status: 'done' });
  const out = M.makeEdition(ed, { id: 'e2', title: 'E2', mode: 'branches', include: new Set(['t2']), exclude: new Set(['p']) }, s);
  assert.ok(!out.nodes.p, 'project left behind');
  assert.ok(out.nodes.t2 && out.nodes.t2.parent === 'cat-topic1', 'task moved up to the category');
  assert.ok(out.nodes['cat-topic1'].children.includes('t2'));
  assert.ok(!out.nodes.t1, 'unpicked task left behind');
  const kept = M.makeEdition(ed, { id: 'e3', title: 'E3', mode: 'copy', exclude: new Set() }, s);
  assert.ok(kept.nodes.p && kept.nodes.p.project, 'project copies with the edition');
});

test('a missed milestone is its own reminder; it does not fake a "project end" months away', () => {
  const { s, ed } = fixture({ start: '2026-01-01', end: '2027-06-30' });
  ed.nodes.p.timeline = [{ id: 'm1', title: 'M1', date: '2026-11-30', type: 'milestone' }];
  M.validate(ed);
  const items = M.dueItems(ed, s, TODAY);
  assert.ok(items.some(x => x.step === 'm1'), 'the milestone is listed');
  assert.ok(!items.some(x => x.id === 'p' && !x.step), 'no project-end item: ' + JSON.stringify(items.filter(x => x.id === 'p').map(x => x.title)));
  ed.nodes.p.project.end = '2026-12-10';   // now the end really is near
  assert.ok(M.dueItems(ed, s, TODAY).some(x => x.id === 'p' && !x.step && /project end/.test(x.title)));
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
