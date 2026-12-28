/* Plain-Node checks of the calendar file for projects:  node tools/test-ics.js */
'use strict';
const assert = require('assert');
const M = require('../shared/model.js');
const { buildIcs } = require('../main/ics.js');

let n = 0;
function test(name, fn) { try { fn(); n++; console.log('ok   ' + name); } catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }

function fixture(project, extra) {
  const s = M.defaultSettings(), ed = M.newEdition('t', 't', s);
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); };
  add(Object.assign({ id: 'p', parent: 'cat-topic1', kind: 'group', title: 'NanoFrontier', project, timeline: [
    { id: 'm1', title: 'Kick-off', date: '2026-10-02', done: false, type: 'milestone' },
    { id: 'd1', title: 'Report', date: '2027-03-31', done: false, type: 'deliverable', ref: 'D1.1' },
    { id: 'x', title: 'plain step', date: '2027-04-01', done: false }] }, extra || {}));
  add({ id: 't', parent: 'p', title: 'Task' });
  M.validate(ed);
  return { s, ed };
}
const opts = (o) => Object.assign({ on: true, skip: [], done: false, steps: false, link: '' }, o);
const lines = (r, key) => r.text.split('\r\n').filter(l => l.startsWith(key));

test('the project span is one all-day event, end date included', () => {
  const { s, ed } = fixture({ start: '2026-10-01', end: '2029-09-30' });
  const r = buildIcs(ed, s, opts());
  assert.ok(lines(r, 'SUMMARY').includes('SUMMARY:NanoFrontier (project)'));
  assert.ok(lines(r, 'DTSTART;VALUE=DATE:20261001').length === 1);
  assert.ok(lines(r, 'DTEND;VALUE=DATE:20291001').length === 1);   // exclusive end = day after 2029-09-30
});

test('milestones and deliverables always go in; plain steps only with the steps option', () => {
  const { s, ed } = fixture({ start: '2026-10-01', end: '2029-09-30' });
  const off = buildIcs(ed, s, opts({ steps: false })), on = buildIcs(ed, s, opts({ steps: true }));
  const sum = (r) => lines(r, 'SUMMARY').join('|');
  assert.ok(/◆ Kick-off/.test(sum(off)) && /▣ D1\.1 Report/.test(sum(off)) && !/plain step/.test(sum(off)));
  assert.ok(/plain step/.test(sum(on)));
  assert.strictEqual(off.events, 3); assert.strictEqual(on.events, 4);
});

test('a finished project is left out, but its open milestones stay', () => {
  const { s, ed } = fixture({ start: '2026-10-01', end: '2026-11-30', status: 'done' });
  const r = buildIcs(ed, s, opts());
  assert.ok(!/\(project\)/.test(lines(r, 'SUMMARY').join('|')));
  assert.ok(/D1\.1 Report/.test(lines(r, 'SUMMARY').join('|')));
  assert.ok(/\(project\)/.test(lines(buildIcs(ed, s, opts({ done: true })), 'SUMMARY').join('|')));
});

test('a project without dates adds no span event and does not break the file', () => {
  const { s, ed } = fixture({ funder: 'X' });
  const r = buildIcs(ed, s, opts());
  assert.ok(!/\(project\)/.test(lines(r, 'SUMMARY').join('|')));
  assert.ok(/^BEGIN:VCALENDAR/.test(r.text) && /END:VCALENDAR\r\n$/.test(r.text));
});

test('after the rename to MindPlanner: the calendar shows the new name, the file and the event ids keep the old ones', () => {
  assert.strictEqual(M.getAppName(), 'MindPlanner');
  assert.strictEqual(M.getFileName(), 'DTU Planner');     // calendar/DTU Planner.ics, phone/DTU Planner.pdf, Dropbox Apps folder
  const { s, ed } = fixture({ start: '2026-10-01', end: '2029-09-30' });
  const r = buildIcs(ed, s, opts());
  assert.ok(lines(r, 'X-WR-CALNAME:').join('').includes('MindPlanner'));
  assert.ok(lines(r, 'UID:').length && lines(r, 'UID:').every(l => /@dtuplanner$/.test(l)), 'UIDs stay …@dtuplanner so subscribed calendars update in place');
  const { icsPath } = require('../main/ics.js');
  if (icsPath) assert.ok(/DTU Planner\.ics$/.test(icsPath({ p: (...a) => a.join('/') })));
});

console.log(n + ' passed' + (process.exitCode ? ', with failures' : ''));
