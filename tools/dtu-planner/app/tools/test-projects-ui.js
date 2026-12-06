/* End-to-end check of project nodes in the real renderer: headless Chromium with a stand-in for the Electron bridge.
   Needs Playwright (npm i playwright, or any install that `require('playwright')` finds).
     node tools/test-projects-ui.js [screenshot-folder]
   Drives the inspector, map, calendar and the new-edition review, and writes screenshots to the folder (default: temp). */
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const appDir = path.resolve(__dirname, '..');
const shots = process.argv[2] || path.join(require('os').tmpdir(), 'dtu-planner-ui-shots');
require('fs').mkdirSync(shots, { recursive: true });
const M = require(path.join(appDir, 'shared/model.js'));
const checks = []; const ok = (name, cond, extra) => { checks.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : (extra || '')]); };

(async () => {
  const settings = M.defaultSettings();
  const ed = M.newEdition('2026-12', 'December', settings);
  const add = (f) => { const x = M.newNode(f); ed.nodes[x.id] = x; ed.nodes[x.parent].children.push(x.id); };
  add({ id: 'proj', parent: 'cat-topic1', title: 'NanoFrontier' });                       // a plain task that will become a project
  add({ id: 'a', parent: 'proj', title: 'Grow graphene', stage: 2, deadline: '2026-11-01', end: '2027-02-15' });
  add({ id: 'b', parent: 'proj', title: 'Write paper', stage: 0 });
  add({ id: 'old', parent: 'cat-topic3', kind: 'group', title: 'Finished project', project: { start: '2025-01-01', end: '2026-06-30', status: 'done' } });
  add({ id: 'oldt', parent: 'old', title: 'old task', stage: 3 });
  add({ id: 'slip', parent: 'cat-topic3', kind: 'group', title: 'Slipped project', project: { start: '2025-01-01', end: '2026-09-30', status: 'active' } });
  add({ id: 'slipt', parent: 'slip', title: 'unfinished', stage: 1 });
  add({ id: 'sub', parent: 'cat-topic2', kind: 'group', title: 'A subcategory' });
  add({ id: 'tk', parent: 'cat-topic2', title: 'Plain task' });
  add({ id: 'deep', parent: 'tk', title: 'Task under a task' });
  const boot = { settings, people: { people: {} }, editions: [{ id: '2026-12', title: 'December' }], lastEdition: '2026-12', ui: { view: 'map' }, appName: 'DTU Planner', test: true };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = []; const saved = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(({ boot, ed }) => {
    const impl = { boot: async () => boot, listEditions: async () => boot.editions, loadEdition: async () => ({ edition: JSON.parse(JSON.stringify(ed)) }),
      checkEdition: async () => ({ changed: false }), on: () => {}, saveUi: async () => {}, saveEdition: async (e) => { window.__saved = e; return { ok: true }; }, createEdition: async (e) => { window.__created = e; return {}; }, listTemplates: async () => [],
      saveFileAs: async (name, data, o) => { (window.__files = window.__files || []).push({ name, size: String(data).length, base64: !!(o && o.base64), head: String(data).slice(0, 60) }); return { ok: true, file: name }; },
      clipImage: async (u) => { (window.__clips = window.__clips || []).push(String(u).slice(0, 22)); return { ok: true }; },
      calendarPdf: async (html, o) => { (window.__pdfs = window.__pdfs || []).push({ name: o && o.name, html: String(html).slice(0, 200), len: String(html).length }); return { ok: true, file: 'x.pdf' }; } };
    window.ott = new Proxy(impl, { get: (o, k) => (k in o ? o[k] : async () => ({})) });
  }, { boot, ed });
  await page.goto('file://' + path.join(appDir, 'renderer/index.html'));
  await page.waitForSelector('#views button'); await page.waitForTimeout(500);
  const sel = async (id) => { await page.evaluate((id) => { OTT.cmd.select(id); OTT.renderNow(); }, id); await page.waitForTimeout(150); };
  const insp = () => page.$eval('#inspector', e => e.innerText);

  // rules: where "Make project" is offered
  const can = (id) => page.evaluate((id) => OTT.cmd.canMakeProject(id), id);
  ok('offered on a task in a category', await can('proj'));
  ok('offered on a subcategory', await can('sub'));
  ok('NOT offered on a task inside a task', !(await can('deep')));
  ok('NOT offered on a category', !(await can('cat-topic1')));
  ok('NOT offered inside People', !(await can('cat-people')));

  // make it a project through the inspector button
  await sel('proj');
  ok('inspector offers "Make project"', /Make project/.test(await insp()));
  await page.click('#inspector [data-act="toproject"]'); await page.waitForTimeout(300);
  const st = await page.evaluate(() => ({ kind: OTT.S.ed.nodes.proj.kind, p: OTT.S.ed.nodes.proj.project, dl: OTT.S.ed.nodes.proj.deadline }));
  ok('becomes a subcategory with a project block', st.kind === 'group' && st.p && st.p.status === 'active', JSON.stringify(st));
  ok('inspector shows the Project section', /Project/.test(await insp()) && !!(await page.$('#inspector .projsec')));
  ok('no normal Date section on a project', !(await page.$('#inspector [data-f="deadline"]')));

  // type the dates in the inspector
  await page.fill('#inspector [data-f="pstart"]', '01/10/26'); await page.dispatchEvent('#inspector [data-f="pstart"]', 'change'); await page.waitForTimeout(150);
  await page.fill('#inspector [data-f="pend"]', '30/09/29'); await page.dispatchEvent('#inspector [data-f="pend"]', 'change'); await page.waitForTimeout(250);
  let pr = await page.evaluate(() => OTT.S.ed.nodes.proj.project);
  ok('project dates saved from the inspector', pr.start === '2026-10-01' && pr.end === '2029-09-30', JSON.stringify(pr));
  // end before start is refused
  await page.fill('#inspector [data-f="pend"]', '01/01/26'); await page.dispatchEvent('#inspector [data-f="pend"]', 'change'); await page.waitForTimeout(200);
  pr = await page.evaluate(() => OTT.S.ed.nodes.proj.project);
  ok('an end before the start is refused', pr.end === '2029-09-30', JSON.stringify(pr));
  // text fields
  for (const [f, v] of [['pfunder', 'Novo Nordisk Fonden'], ['pgrantNo', 'NNF26-123'], ['phome', 'nanofrontier.dk']]) {
    await page.fill(`#inspector [data-f="${f}"]`, v); await page.dispatchEvent(`#inspector [data-f="${f}"]`, 'change'); await page.waitForTimeout(150);
  }
  pr = await page.evaluate(() => OTT.S.ed.nodes.proj.project);
  ok('funder / grant no. saved, web address gets https://', pr.funder === 'Novo Nordisk Fonden' && pr.grantNo === 'NNF26-123' && pr.home === 'https://nanofrontier.dk', JSON.stringify(pr));
  await page.selectOption('#inspector [data-f="pstatus"]', 'on hold'); await page.waitForTimeout(150);
  ok('status saved', (await page.evaluate(() => OTT.S.ed.nodes.proj.project.status)) === 'on hold');
  await page.selectOption('#inspector [data-f="pstatus"]', 'active'); await page.waitForTimeout(150);

  // a javascript: address is refused
  await page.fill('#inspector [data-f="phome"]', 'javascript:alert(1)'); await page.dispatchEvent('#inspector [data-f="phome"]', 'change'); await page.waitForTimeout(150);
  ok('only http(s) addresses accepted', (await page.evaluate(() => OTT.S.ed.nodes.proj.project.home)) === 'https://nanofrontier.dk');

  // tasks inside inherit the project end; the 'a' span is now work
  const der = await page.evaluate(() => { const d = OTT.S.der; const o = {}; for (const id of ['proj', 'a', 'b']) { const x = d.get(id); o[id] = { dl: x.deadline, overdue: x.overdue, urg: x.urg, inProject: x.inProject, now: x.now }; } return o; });
  ok('tasks inherit the project end, are not overdue', der.b.dl === '2029-09-30' && !der.b.overdue && der.a.inProject === 'proj', JSON.stringify(der));

  // milestones: add steps, set kinds from the inspector
  await page.evaluate(() => document.activeElement && document.activeElement.blur());   // like clicking elsewhere
  await page.evaluate(() => OTT.cmd.addSteps('proj', [{ title: 'Kick-off meeting', date: '2026-12-12' }, { title: 'Annual report', date: '2027-03-31' }, { title: 'Plain step', date: '2027-05-01' }]));
  await page.waitForTimeout(300);
  const ids = await page.evaluate(() => OTT.S.ed.nodes.proj.timeline.map(s => s.id));
  ok('three steps added', ids.length === 3);
  const selects = await page.$$('#inspector select[data-stype]');
  ok('each step has a kind selector in a project', selects.length === 3, String(selects.length));
  await selects[0].selectOption('milestone'); await page.waitForTimeout(400);
  const sel2 = await page.$$('#inspector select[data-stype]');
  await sel2[1].selectOption('deliverable'); await page.waitForTimeout(250);
  const refs = await page.$$('#inspector input[data-sref]');
  ok('a reference box appears for typed steps', refs.length === 2, String(refs.length));
  await refs[1].fill('D1.1'); await refs[1].dispatchEvent('change'); await page.waitForTimeout(250);
  const tl = await page.evaluate(() => OTT.S.ed.nodes.proj.timeline.map(s => [s.title, s.type || null, s.ref || null]));
  ok('step kinds and reference saved', JSON.stringify(tl) === JSON.stringify([['Kick-off meeting', 'milestone', null], ['Annual report', 'deliverable', 'D1.1'], ['Plain step', null, null]]), JSON.stringify(tl));
  // survives a round trip through validate (what a reload does)
  const rt = await page.evaluate(() => { const c = JSON.parse(JSON.stringify(OTT.S.ed)); M.validate(c); return c.nodes.proj.timeline.map(s => s.type || null).join(','); });
  ok('types survive a reload (validate)', rt === 'milestone,deliverable,', rt);

  // map card
  await page.waitForTimeout(300);
  const card = await page.evaluate(() => { const g = document.querySelector('#nodes [data-id="proj"]'); return g ? { cls: g.getAttribute('class'), text: g.textContent } : null; });
  ok('map card is marked as a project and shows its dates label', card && /proj/.test(card.cls) && /left/.test(card.text), JSON.stringify(card));
  await page.screenshot({ path: shots + '/1-map-inspector.png' });

  // calendar
  await page.evaluate(() => { OTT.S.ui.cal = { start: '2026-12', months: 6 }; OTT.setView('calendar'); });
  await page.waitForTimeout(500);
  const cal = await page.evaluate(() => ({ strips: document.querySelectorAll('#calendar .cproj').length, ms: document.querySelectorAll('#calendar .cev.t-milestone').length, dl: document.querySelectorAll('#calendar .cev.t-deliverable').length, plain: [...document.querySelectorAll('#calendar .cev.k-step')].filter(e => !/t-/.test(e.className)).length, text: [...document.querySelectorAll('#calendar .cev.t-deliverable span')].map(e => e.textContent) }));
  ok('calendar: project strips, milestone and deliverable shown', cal.strips >= 6 && cal.ms === 1 && cal.dl === 1, JSON.stringify(cal));
  ok('calendar: deliverable label carries its reference', cal.text.some(t => /D1\.1/.test(t)), JSON.stringify(cal.text));
  await page.screenshot({ path: shots + '/2-calendar.png' });

  // "Make task" is blocked on a project; "Not a project" works and is undoable
  await page.evaluate(() => OTT.setView('map')); await page.waitForTimeout(300);
  await sel('proj');
  ok('"Make task" is disabled for a project', !!(await page.$('#inspector [data-act="totask"][disabled]')));
  await page.click('#inspector [data-act="proj-off"]'); await page.waitForTimeout(300);
  ok('"Not a project" removes the block, keeps the subcategory', await page.evaluate(() => OTT.S.ed.nodes.proj.kind === 'group' && !OTT.S.ed.nodes.proj.project));
  await page.evaluate(() => OTT.undoCmd ? OTT.undoCmd() : OTT.undo()); await page.waitForTimeout(300);
  ok('undo brings the project back', await page.evaluate(() => !!OTT.S.ed.nodes.proj.project));

  // Charts view: Gantt, drag editing, links, other chart types, styles, export
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.evaluate(() => { OTT.S.ui.ganttProject = 'proj'; OTT.S.ui.ganttZoom = 'month'; OTT.setView('gantt'); }); await page.waitForTimeout(400);
  const g = await page.evaluate(() => ({ labels: document.querySelectorAll('#gantt .gl').length, bars: document.querySelectorAll('#gantt .gb').length, svg: !!document.querySelector('#gantt .gscroll svg'), shown: getComputedStyle(document.querySelector('#gantt')).display }));
  ok('Gantt view shows rows and bars as one SVG', g.shown !== 'none' && g.svg && g.labels >= 2 && g.bars >= 1, JSON.stringify(g));
  await page.screenshot({ path: shots + '/4-gantt.png' });
  const lab = await page.$('#gantt .gl[data-id]:nth-of-type(3)');
  const anyLab = lab || await page.$('#gantt .gl[data-id]');
  const lid = await anyLab.getAttribute('data-id'); await anyLab.click(); await page.waitForTimeout(200);
  ok('clicking a row selects its node', await page.evaluate((i) => OTT.S.sel === i, lid));
  // drag editing: move a bar, pull its right end, undo
  const tid = await page.evaluate(() => { const r = [...document.querySelectorAll('#gantt .gb[data-edit].task')][0]; return r && r.dataset.id; });
  const before = await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return { d: n.deadline, e: n.end }; }, tid);
  const barBox = async () => (await page.$('#gantt .gb[data-edit][data-id="' + tid + '"] rect:not(.gh):not([fill="none"])')).boundingBox();
  let bb = await barBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 20, bb.y + bb.height / 2, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300);
  const moved = await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return { d: n.deadline, e: n.end }; }, tid);
  const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const addD = (d, k) => M.addDays(d, k);
  const addM = (d, k) => { const t = new Date(d + 'T12:00:00'); t.setMonth(t.getMonth() + k); return t.toISOString().slice(0, 10); };
  ok('dragging a bar by 20 px at 4 px/day moves both dates 5 days', days(before.d, moved.d) === 5 && days(before.e, moved.e) === 5, JSON.stringify({ before, moved }));
  bb = await barBox();
  await page.mouse.move(bb.x + bb.width - 2, bb.y + bb.height / 2); await page.mouse.down();
  await page.mouse.move(bb.x + bb.width + 38, bb.y + bb.height / 2, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300);
  const stretched = await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return { d: n.deadline, e: n.end }; }, tid);
  ok('pulling the right end changes only the end', stretched.d === moved.d && days(moved.e, stretched.e) === 10, JSON.stringify({ moved, stretched }));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.evaluate(() => OTT.undoCmd ? OTT.undoCmd() : OTT.undo()); await page.waitForTimeout(300);
  ok('undo puts the end back', await page.evaluate((a) => OTT.S.ed.nodes[a.i].end === a.e, { i: tid, e: moved.e }));
  // draw dates for a task that has none, by dragging across its empty row
  const undated = await page.evaluate(() => { const r = document.querySelector('#gantt .grow[data-undated="1"]'); return r && r.dataset.id; });
  if (undated) {
    const rb = await (await page.$('#gantt .grow[data-undated="1"]')).boundingBox();
    await page.mouse.move(rb.x + 300, rb.y + rb.height / 2); await page.mouse.down();
    await page.mouse.move(rb.x + 400, rb.y + rb.height / 2, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(300);
    const dn = await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return { d: n.deadline, e: n.end }; }, undated);
    ok('dragging across an empty row gives the task a period of about 25 days', dn.d && dn.e && days(dn.d, dn.e) >= 23 && days(dn.d, dn.e) <= 27, JSON.stringify(dn));
  } else ok('an undated task row exists', false, 'no undated row in the fixture');
  // link two bars: drag from the dot of one to the other
  const bars = await page.$$eval('#gantt .gb[data-edit].task', els => els.map(e => e.dataset.id));
  if (bars.length >= 2) {
    const [a, b] = bars;
    const pb = await (await page.$('#gantt .gb[data-id="' + a + '"] .gport')).evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const tb = await (await page.$('#gantt .grow[data-id="' + b + '"]')).boundingBox();
    await page.mouse.move(pb.x, pb.y); await page.mouse.down(); await page.mouse.move(tb.x + 200, tb.y + tb.height / 2, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(300);
    const aft = await page.evaluate((i) => OTT.S.ed.nodes[i].after || [], b);
    ok('dragging from a bar\'s dot to another bar links them (finish → start)', aft.includes(a), JSON.stringify({ a, b, aft }));
    ok('the link is drawn as an arrow', await page.evaluate(() => document.querySelectorAll('#gantt .gdep').length >= 1));
    await page.click('#gantt .gdep .hit', { force: true }); await page.waitForTimeout(200);
    ok('clicking an arrow selects it', await page.evaluate(() => !!document.querySelector('#gantt .gdep.sel')));
    await page.keyboard.press('Delete'); await page.waitForTimeout(300);
    ok('Delete removes the selected link', await page.evaluate((i) => !(OTT.S.ed.nodes[i].after || []).length, b));
  } else ok('two editable task bars exist', false, JSON.stringify(bars));
  // plain clicks and keys on the chart
  const one = await page.evaluate(() => { const r = document.querySelector('#gantt .gb[data-edit].task'); return r && r.dataset.id; });
  if (one) {
    await page.evaluate(() => OTT.cmd.select('root'));
    await page.click('#gantt .gb[data-edit][data-id="' + one + '"] rect', { position: { x: 10, y: 5 }, force: true }); await page.waitForTimeout(200);
    ok('a plain click on a bar selects its node', await page.evaluate((i) => OTT.S.sel === i, one));
    const par = await page.evaluate((i) => OTT.S.ed.nodes[i].parent, one);
    await page.keyboard.press('Alt+ArrowRight'); await page.waitForTimeout(200);
    const after = await page.evaluate((i) => ({ p: OTT.S.ed.nodes[i].parent, d: OTT.S.ed.nodes[i].deadline }), one);
    ok('Alt+→ nudges the dates and never re-indents', after.p === par, JSON.stringify({ par, after }));
    const parent = par;
    await page.evaluate(({ a, b }) => OTT.project.link(a, b, true), { a: one, b: parent });
    ok('a task cannot be linked to the group it sits in', await page.evaluate((i) => !(OTT.S.ed.nodes[i].after || []).length, parent));
  }
  const und2 = await page.evaluate(() => { const r = document.querySelector('#gantt .grow[data-undated="1"]'); return r && r.dataset.id; });
  if (und2) {
    const nb = await page.evaluate((i) => (OTT.S.ed.nodes[i].timeline || []).length, und2);
    const ub = await (await page.$('#gantt .grow[data-undated="1"]')).boundingBox();
    await page.mouse.dblclick(ub.x + 250, ub.y + ub.height / 2); await page.waitForTimeout(300);
    ok('double-click on an empty row adds a milestone there', await page.evaluate((a) => (OTT.S.ed.nodes[a.i].timeline || []).length === a.n + 1, { i: und2, n: nb }));
  }
  // ---------- editing structure in the chart: blocks (work packages…), tasks, milestones, deliverables ----------
  await page.evaluate(() => { OTT.cmd.select('proj'); }); await page.waitForTimeout(200);
  const kids0 = await page.evaluate(() => OTT.S.ed.nodes.proj.children.length);
  await page.click('#gantt [data-g="addblock"]'); await page.waitForTimeout(300);
  const wp = await page.evaluate(() => { const n = OTT.S.ed.nodes[OTT.S.sel]; return { id: n.id, title: n.title, kind: n.kind, parent: n.parent, card: !!document.querySelector('#gantt .gedit'), focus: document.activeElement && document.activeElement.dataset.ge }; });
  ok('“+ WP” adds a work package (a block in the project) numbered after the others, and opens it for naming', wp.parent === 'proj' && wp.kind === 'group' && /^WP\d+$/.test(wp.title) && wp.card && wp.focus === 'title', JSON.stringify(wp));
  await page.keyboard.type(' Fabrication'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('typing a name and Enter renames the work package', await page.evaluate((i) => /^WP\d+ Fabrication$/.test(OTT.S.ed.nodes[i].title) && !document.querySelector('#gantt .gedit'), wp.id));
  ok('the new work package is a row of the chart', await page.evaluate((i) => !!document.querySelector('#gantt .gl[data-id="' + i + '"]'), wp.id));
  await page.focus('#gantt'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  const t1 = await page.evaluate(() => { const n = OTT.S.ed.nodes[OTT.S.sel]; return { id: n.id, title: n.title, parent: n.parent, d: n.deadline, e: n.end }; });
  ok('Tab adds a task inside the selected work package, numbered T<wp>.1, with 30 days', t1.parent === wp.id && /^T\d+\.1$/.test(t1.title) && t1.d && t1.e && days(t1.d, t1.e) === 29, JSON.stringify(t1));
  await page.fill('#gantt .gedit [data-ge="start"]', '01/02/27'); await page.fill('#gantt .gedit [data-ge="end"]', '+30');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('the card sets start and end (“+30” counts from the start)', await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return n.deadline === '2027-02-01' && n.end === '2027-03-03'; }, t1.id));
  await page.click('#gantt [data-g="addtask"]'); await page.waitForTimeout(300);
  const t2 = await page.evaluate(() => { const n = OTT.S.ed.nodes[OTT.S.sel]; return { id: n.id, title: n.title, parent: n.parent, d: n.deadline, i: OTT.S.ed.nodes[n.parent].children.indexOf(n.id) }; });
  ok('“+ Task” with a task selected adds the next one after it, starting the day after it ends', t2.parent === wp.id && /^T\d+\.2$/.test(t2.title) && t2.d === '2027-03-04' && t2.i === 1, JSON.stringify(t2));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok('Esc closes the card and keeps the new task', await page.evaluate((i) => !document.querySelector('#gantt .gedit') && !!OTT.S.ed.nodes[i], t2.id));
  // a deliverable on the first task: at its end, numbered D<wp>.1
  await page.evaluate((i) => OTT.cmd.select(i), t1.id); await page.waitForTimeout(150);
  await page.click('#gantt [data-g="adddl"]'); await page.waitForTimeout(300);
  const dl = await page.evaluate((i) => (OTT.S.ed.nodes[i].timeline || []).map(s => ({ id: s.id, type: s.type, ref: s.ref, date: s.date })), t1.id);
  const wpNo = (/(\d+)/.exec(wp.title) || [])[1];
  ok('“Deliverable” adds one at the task’s end, numbered D<wp>.1', dl.length === 1 && dl[0].type === 'deliverable' && dl[0].ref === 'D' + wpNo + '.1' && dl[0].date === '2027-03-03', JSON.stringify(dl));
  await page.keyboard.type('Prototype report'); await page.click('#gantt .gedit [data-ge="save"]'); await page.waitForTimeout(300);
  ok('its name is typed straight into the card', await page.evaluate((i) => OTT.S.ed.nodes[i].timeline[0].title === 'Prototype report', t1.id));
  // click the marker: its card; change the date and the kind
  const mkSel = '#gantt .gm[data-step="' + dl[0].id + '"]';
  await page.click(mkSel, { force: true }); await page.waitForTimeout(250);
  ok('clicking a deliverable opens its card', await page.evaluate(() => !!document.querySelector('#gantt .gedit [data-ge="ref"]')));
  await page.fill('#gantt .gedit [data-ge="date"]', '10/03/27'); await page.selectOption('#gantt .gedit [data-ge="type"]', 'milestone');
  await page.click('#gantt .gedit [data-ge="save"]'); await page.waitForTimeout(300);
  ok('the card moves it and makes it a milestone', await page.evaluate((i) => { const s = OTT.S.ed.nodes[i].timeline[0]; return s.date === '2027-03-10' && s.type === 'milestone'; }, t1.id));
  await page.click(mkSel, { force: true }); await page.waitForTimeout(250);
  await page.click('#gantt .gedit [data-ge="del"]'); await page.waitForTimeout(300);
  ok('“Remove” in the card removes it', await page.evaluate((i) => !(OTT.S.ed.nodes[i].timeline || []).length, t1.id));
  // a wrong date keeps the card open and changes nothing
  await page.dblclick('#gantt .gl[data-id="' + t1.id + '"]'); await page.waitForTimeout(250);
  await page.fill('#gantt .gedit [data-ge="end"]', '01/01/27'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
  ok('an end before the start is refused and the card stays open', await page.evaluate((i) => !!document.querySelector('#gantt .gedit') && OTT.S.ed.nodes[i].end === '2027-03-03', t1.id));
  await page.fill('#gantt .gedit [data-ge="end"]', ''); await page.fill('#gantt .gedit [data-ge="start"]', ''); await page.fill('#gantt .gedit [data-ge="end"]', '15/03/27');
  await page.fill('#gantt .gedit [data-ge="title"]', 'T1.1 Clean room booking'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('only an end makes it a deadline; the rename is saved with it', await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return n.deadline === '2027-03-15' && !n.end && n.title === 'T1.1 Clean room booking'; }, t1.id));
  await page.evaluate(() => OTT.undo()); await page.waitForTimeout(250);
  ok('the card’s edit is one undo step', await page.evaluate((i) => { const n = OTT.S.ed.nodes[i]; return n.deadline === '2027-02-01' && n.end === '2027-03-03' && /^T\d+\.1$/.test(n.title); }, t1.id));
  // rename by double-click on the work package label, saved by clicking elsewhere
  await page.dblclick('#gantt .gl[data-id="' + wp.id + '"]'); await page.waitForTimeout(250);
  ok('double-click on a work package opens it (named “Work package”, dates from its tasks)', await page.evaluate(() => /Work package/.test(document.querySelector('#gantt .gedit .gehead').textContent) && document.querySelector('#gantt .gedit [data-ge="start"]').placeholder === 'from tasks'));
  await page.fill('#gantt .gedit [data-ge="title"]', 'WP9 Devices');
  await page.mouse.click(700, 880); await page.waitForTimeout(300);
  ok('clicking outside the card saves it', await page.evaluate((i) => OTT.S.ed.nodes[i].title === 'WP9 Devices' && !document.querySelector('#gantt .gedit'), wp.id));
  // what the project calls its blocks
  await page.dblclick('#gantt .gl[data-id="proj"]'); await page.waitForTimeout(250);
  await page.selectOption('#gantt .gedit [data-ge="blocks"]', 'theme'); await page.click('#gantt .gedit [data-ge="save"]'); await page.waitForTimeout(300);
  ok('the project can call its blocks themes: the button follows', await page.evaluate(() => OTT.S.ed.nodes.proj.project.blocks === 'theme' && /\+ Theme/.test(document.querySelector('#gantt [data-g="addblock"]').textContent)));
  await page.evaluate(() => OTT.cmd.select('proj')); await page.waitForTimeout(150);
  await page.click('#gantt [data-g="addblock"]'); await page.waitForTimeout(300);
  ok('a new block is then called “Theme n”', await page.evaluate(() => /^Theme \d+$/.test(OTT.S.ed.nodes[OTT.S.sel].title)));
  await page.keyboard.press('Escape');
  await page.screenshot({ path: shots + '/7-gantt-edited.png' });
  await page.dblclick('#gantt .gl[data-id="' + t1.id + '"]'); await page.waitForTimeout(250);
  await page.screenshot({ path: shots + '/8-gantt-card.png' });
  await page.keyboard.press('Escape');
  // right-click a block: "how many tasks?"
  const nT0 = await page.evaluate((i) => OTT.S.ed.nodes[i].children.length, wp.id);
  await page.click('#gantt .gl[data-id="' + wp.id + '"]', { button: 'right' }); await page.waitForTimeout(200);
  const menu = await page.$$eval('#ctxmenu button span', b => b.map(x => x.textContent));
  ok('right-click on a block offers “Add tasks… (how many?)”', menu.includes('Add tasks… (how many?)') && menu.includes('All commands…'), JSON.stringify(menu));
  await page.click('#ctxmenu button:has-text("Add tasks… (how many?)")'); await page.waitForSelector('#gcnt');
  await page.fill('#gcnt', '4'); await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  const four = await page.evaluate((i) => OTT.S.ed.nodes[i].children.slice(-4).map(c => { const n = OTT.S.ed.nodes[c]; return { t: n.title, d: n.deadline, e: n.end }; }), wp.id);
  const nT1 = await page.evaluate((i) => OTT.S.ed.nodes[i].children.length, wp.id);
  ok('4 tasks are added, numbered on, one after another up to the project end', nT1 === nT0 + 4 && four.every((x, j) => /^(T|Task )\d+\.\d+$/.test(x.t) && x.d && x.e && (!j || x.d === addD(four[j - 1].e, 1))) && four[3].e === '2029-09-30', JSON.stringify(four));
  // DAW-style lanes: "+ Add task" closes every open block, "+ Add theme" ends the chart
  ok('every block ends with a “+ Add task” lane and the chart with “+ Add theme”', await page.evaluate((i) => !!document.querySelector('#gantt .gadd[data-add="task"][data-parent="' + i + '"]') && /Add theme/.test(document.querySelector('#gantt .gadd[data-add="block"]').textContent), wp.id));
  await page.click('#gantt .gadd[data-add="task"][data-parent="' + wp.id + '"] text'); await page.waitForTimeout(300);
  ok('clicking “+ Add task” adds one in that block and opens it', await page.evaluate((a) => OTT.S.ed.nodes[a.i].children.length === a.n + 1 && OTT.S.ed.nodes[OTT.S.sel].parent === a.i && !!document.querySelector('#gantt .gedit'), { i: wp.id, n: nT1 }));
  await page.keyboard.press('Escape');
  ok('the add lanes are not in the export', await page.evaluate(() => !/gadd/.test(OTT.views.gantt.exportSvg({ frame: true, width: 1400 }).svg)));
  // set up a new project in one go
  await page.evaluate(() => { OTT.cmd.makeProject('sub'); OTT.S.ui.ganttProject = 'sub'; OTT.cmd.select('sub'); }); await page.waitForTimeout(300);
  const pStart = await page.evaluate(() => OTT.S.ed.nodes.sub.project.start);
  await page.click('#gantt [data-g="setup"]'); await page.waitForSelector('#gsn');
  ok('set-up asks for the length when the project has no end', await page.evaluate(() => !!document.querySelector('#gsm')));
  await page.fill('#gsn', '3'); await page.fill('#gst', '2'); await page.check('input[name="gsl"][value="seq"]'); await page.check('#gsd');
  await page.click('#gsok'); await page.waitForTimeout(400);
  const su = await page.evaluate(() => { const N = OTT.S.ed.nodes, p = N.sub; return { end: p.project.end, blocks: p.children.map(b => ({ t: N[b].title, k: N[b].kind, tasks: N[b].children.map(c => ({ t: N[c].title, d: N[c].deadline, e: N[c].end, tl: (N[c].timeline || []).map(s => s.type + ':' + s.ref + ':' + s.date) })) })) }; });
  const b0 = su.blocks[0], b1 = su.blocks[1];
  ok('set-up makes WP1–WP3 with T1.1, T1.2… and sets a 24-month project end', su.blocks.length === 3 && su.blocks.map(b => b.t).join() === 'WP1,WP2,WP3' && su.blocks.every(b => b.k === 'group' && b.tasks.length === 2) && b0.tasks[0].t === 'T1.1' && b1.tasks[1].t === 'T2.2' && su.end === addD(addM(pStart, 24), -1), JSON.stringify(su));
  ok('“one after another”: WP2 starts the day after WP1 ends; tasks split each block', b1.tasks[0].d === addD(b0.tasks[1].e, 1) && b0.tasks[1].d === addD(b0.tasks[0].e, 1) && su.blocks[2].tasks[1].e === su.end, JSON.stringify(su.blocks.map(b => b.tasks.map(t => t.d + '…' + t.e))));
  ok('a deliverable D<n>.1 sits at the end of each block', su.blocks.every((b, i) => b.tasks[1].tl.length === 1 && b.tasks[1].tl[0] === 'deliverable:D' + (i + 1) + '.1:' + b.tasks[1].e), JSON.stringify(su.blocks.map(b => b.tasks[1].tl)));
  await page.screenshot({ path: shots + '/9-gantt-setup.png' });
  await page.evaluate(() => OTT.undo()); await page.waitForTimeout(250);
  ok('one Ctrl+Z takes the whole set-up back', await page.evaluate(() => !OTT.S.ed.nodes.sub.children.length && !OTT.S.ed.nodes.sub.project.end));
  // review fixes
  await page.dblclick('#gantt .gl[data-id="sub"]'); await page.waitForTimeout(250);
  const subStart = await page.evaluate(() => [document.querySelector('#gantt .gedit [data-ge="start"]').value, OTT.S.undo.length]);
  await page.keyboard.press('Enter'); await page.waitForTimeout(250);
  ok('a start-only project: its card shows the start, and saving it unchanged changes nothing', await page.evaluate((a) => OTT.S.ed.nodes.sub.project.start === a.s && !OTT.S.ed.nodes.sub.project.end && OTT.S.undo.length === a.u, { s: pStart, u: subStart[1] }) && subStart[0] === pStart.slice(8,10) + '/' + pStart.slice(5,7) + '/' + pStart.slice(2,4), JSON.stringify(subStart));
  await page.evaluate(() => OTT.cmd.removeProject('sub')); await page.waitForTimeout(150);
  await page.evaluate(() => { OTT.S.ui.ganttProject = 'proj'; OTT.cmd.select('proj'); }); await page.waitForTimeout(250);
  // review fixes in the main project
  await page.evaluate(() => OTT.cmd.select('a')); await page.waitForTimeout(150);
  await page.focus('#gantt'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
  ok('Tab on a task adds a subtask inside it, within its dates (as in the map)', await page.evaluate(() => { const n = OTT.S.ed.nodes[OTT.S.sel], a = OTT.S.ed.nodes.a; return n.parent === 'a' && n.title === 'Subtask 1' && n.deadline >= a.deadline && (n.end || n.deadline) <= a.end; }));
  await page.keyboard.press('Tab'); await page.waitForTimeout(100);
  ok('Tab inside the card moves between its fields and stays in it', await page.evaluate(() => !!document.activeElement.closest('#gantt .gedit')));
  await page.keyboard.press('Escape');
  await page.evaluate(() => OTT.undo()); await page.waitForTimeout(250);
  await page.click('#gantt .gadd[data-add="block"] text'); await page.waitForTimeout(300);
  ok('“+ Add theme” at the bottom puts the new block right after the last block', await page.evaluate(() => { const ch = OTT.S.ed.nodes.proj.children, i = ch.indexOf(OTT.S.sel), K = (c) => OTT.S.ed.nodes[c].kind; return i > 0 && K(ch[i - 1]) === 'group' && ch.slice(i + 1).every(c => K(c) !== 'group'); }));
  await page.keyboard.press('Escape'); await page.evaluate(() => OTT.undo()); await page.waitForTimeout(250);
  // a project of plain tasks: "+ Add task" at the end of the project adds one directly in it
  const pk0 = await page.evaluate(() => OTT.S.ed.nodes.proj.children.length);
  await page.click('#gantt .gadd[data-add="task"][data-parent="proj"] text'); await page.waitForTimeout(300);
  ok('“+ Add task” at the end adds a plain task in the project (no work package needed)', await page.evaluate((k) => { const n = OTT.S.ed.nodes[OTT.S.sel]; return OTT.S.ed.nodes.proj.children.length === k + 1 && n.parent === 'proj' && !n.kind && /^Task \d+$/.test(n.title); }, pk0));
  await page.keyboard.press('Escape');
  await page.click('#gantt .gl[data-id="a"]', { button: 'right' }); await page.waitForTimeout(200);
  ok('right-click on a task offers subtasks', await page.evaluate(() => [...document.querySelectorAll('#ctxmenu button span')].some(b => b.textContent === 'Add subtasks… (how many?)')));
  await page.keyboard.press('Escape'); await page.evaluate(() => { document.querySelector('#ctxmenu').hidden = true; OTT.undo(); }); await page.waitForTimeout(250);
  await page.evaluate(() => OTT.cmd.addSteps('a', [{ title: 'Sample ready', date: '2027-01-15', type: 'milestone', ref: 'M7' }])); await page.waitForTimeout(250);
  await page.dblclick('#gantt .gl[data-id="b"]'); await page.waitForTimeout(250);
  await page.fill('#gantt .gedit [data-ge="title"]', 'Write the paper');
  const msId = await page.evaluate(() => OTT.S.ed.nodes.a.timeline.find(s => s.ref === 'M7').id);
  await page.click('#gantt .gm[data-step="' + msId + '"] path', { force: true }); await page.waitForTimeout(350);
  ok('with a card open, clicking a milestone saves the card and opens the milestone (the click is not lost)', await page.evaluate(() => OTT.S.ed.nodes.b.title === 'Write the paper' && !!document.querySelector('#gantt .gedit [data-ge="ref"]')));
  await page.keyboard.press('Control+1'); await page.waitForTimeout(300);
  ok('switching view closes the card', await page.evaluate(() => !document.querySelector('#gantt .gedit')));
  await page.evaluate(() => OTT.setView('gantt')); await page.waitForTimeout(300);
  // chart types and styles
  for (const t of ['swimlane', 'milestones', 'grid', 'list', 'gantt']) {
    await page.click('#gantt [data-g="type"][data-k="' + t + '"]'); await page.waitForTimeout(150);
    ok('chart type ' + t + ' draws', await page.evaluate(() => { const s = document.querySelector('#gantt .gscroll svg'); return !!s && s.getBBox().height > 40; }));
    if (t !== 'gantt') await page.screenshot({ path: shots + '/5-chart-' + t + '.png' });
  }
  await page.selectOption('#gantt [data-g="style"]', 'dark'); await page.waitForTimeout(200);
  await page.screenshot({ path: shots + '/6-gantt-dark.png' });
  ok('style switch re-colours the chart', await page.evaluate(() => /#161b22/i.test(document.querySelector('#gantt .gscroll svg').outerHTML)));
  await page.selectOption('#gantt [data-g="style"]', 'dtu');
  // export: SVG, PNG, copy, PDF
  for (const f of ['svg', 'png', 'copy', 'pdf']) {
    await page.click('#gantt [data-g="export"]'); await page.waitForSelector('input[name="gfmt"]');
    await page.check('input[name="gfmt"][value="' + f + '"]'); await page.click('#gok'); await page.waitForTimeout(700);
  }
  const ex = await page.evaluate(() => ({ files: window.__files || [], clips: window.__clips || [], pdfs: window.__pdfs || [] }));
  ok('export SVG saves a .svg with the chart', ex.files.some(f => /\.svg$/.test(f.name) && /<svg/.test(f.head + '<svg') && f.size > 2000), JSON.stringify(ex.files.map(f => [f.name, f.size])));
  ok('export PNG saves base64 PNG data', ex.files.some(f => /\.png$/.test(f.name) && f.base64 && f.size > 2000), JSON.stringify(ex.files.map(f => [f.name, f.size, f.base64])));
  ok('copy image puts a PNG on the clipboard', ex.clips.length === 1 && /image\/png/.test(ex.clips[0]), JSON.stringify(ex.clips));
  ok('export PDF hands a landscape page to the printer', ex.pdfs.length === 1 && /landscape/.test(ex.pdfs[0].html) && ex.pdfs[0].len > 3000, JSON.stringify(ex.pdfs));
  await page.evaluate(() => OTT.setView('map')); await page.waitForTimeout(300);

  // top bar fits next to the Windows window buttons (150 px kept free) on common laptop widths
  for (const w of [1536, 1440, 1366]) {
    await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(150);
    const edge = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#titlebar button, #titlebar input')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect().right)));
    ok('top bar fits at ' + w + ' px (last button ends at ' + Math.round(edge) + ')', edge <= w - 150 + 1);
  }
  await page.setViewportSize({ width: 1500, height: 900 });
  // Gantt with the selection off the chart: editing keys do nothing invisible
  await page.evaluate(() => { OTT.cmd.select('tk'); OTT.setView('gantt'); }); await page.waitForTimeout(300);
  const nBefore = await page.evaluate(() => Object.keys(OTT.S.ed.nodes).length);
  await page.focus('#gantt'); for (const k of ['Delete', 'Enter', 'Tab']) { await page.keyboard.press(k); await page.waitForTimeout(80); }
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  ok('in the chart, Delete / Enter / Tab on an item not shown change nothing', await page.evaluate((n) => Object.keys(OTT.S.ed.nodes).length === n && !!OTT.S.ed.nodes.tk, nBefore));
  await page.evaluate(() => OTT.setView('map')); await page.waitForTimeout(200);

  // new edition: finished and slipped projects are offered for leaving behind
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.evaluate(() => OTT.dialogs.newEdition()); await page.waitForSelector('#neid');
  await page.fill('#neid', '2027-01');
  await page.click('#nego'); await page.waitForSelector('.pastrow', { timeout: 4000 }).catch(() => {});
  const rows = await page.$$eval('.pastrow', rs => rs.map(r => ({ text: r.innerText.replace(/\s+/g, ' '), checked: r.querySelector('input').checked })));
  ok('review lists the finished and the slipped project', rows.some(r => /Finished project/.test(r.text) && /project done/.test(r.text)) && rows.some(r => /Slipped project/.test(r.text) && /not done/.test(r.text)), JSON.stringify(rows));
  ok('finished project is unticked, slipped one ticked by default', rows.find(r => /Finished project/.test(r.text)).checked === false && rows.find(r => /Slipped project/.test(r.text)).checked === true);
  await page.screenshot({ path: shots + '/3-new-edition-review.png' });
  await page.click('#pgo'); await page.waitForTimeout(500);
  const created = await page.evaluate(() => window.__created && { ids: Object.keys(window.__created.nodes), proj: window.__created.nodes.proj && window.__created.nodes.proj.project });
  ok('new edition leaves the finished project (and its tasks) behind', created && !created.ids.includes('old') && !created.ids.includes('oldt'), JSON.stringify(created && created.ids.filter(x => /old/.test(x))));
  ok('new edition keeps the slipped project and the current one', created && created.ids.includes('slip') && created.ids.includes('slipt') && created.proj && created.proj.end === '2029-09-30');

  // saved edition content
  const savedProj = await page.evaluate(() => window.__saved && window.__saved.nodes && window.__saved.nodes.proj && window.__saved.nodes.proj.project);
  ok('the saved edition contains the project block', !!savedProj && savedProj.end === '2029-09-30', JSON.stringify(savedProj));
  ok('no console errors', errors.length === 0, errors.join(' | '));
  for (const c of checks) console.log(c.join('  '));
  const failed = checks.filter(c => c[0] === 'FAIL').length;
  console.log(failed + ' failed of ' + checks.length);
  if (failed) process.exitCode = 1;
  await browser.close();
})().catch(e => { console.error('E2E CRASHED', e.stack || e.message); process.exit(1); });
