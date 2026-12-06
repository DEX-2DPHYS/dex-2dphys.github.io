/* DTU Planner — project charts view. The picture itself is an SVG string made by shared/chart.js (five chart types, five
   styles); this file puts it on screen, handles editing on top of it and exports it:
     drag a bar to move it, pull an end to resize, drag across an empty row to give a task its dates,
     drag from a bar's dot to another bar to link them (finish → start), double-click empty space in a row to add a milestone
     (Shift: deliverable), drag a milestone to move it, Alt+←/→ to nudge the selected task by a day (Shift: a week).
   Building: + block (work package, theme…) / + Task / milestone / deliverable in the toolbar, and an edit card (double-click a
   bar or a name, Enter, or click a milestone) for names, dates, references.
   Dates are never invented here: a row shows the dates its node carries (or its tasks' span). */
(function () {
  'use strict';
  const S = OTT.S, C = OTT.cmd;
  const P = OTTProject, CH = OTTChart;
  const box = $('#gantt');
  let scrollX = null, scrollY = 0;        // chart scroll, kept while the view is redrawn
  let selDep = null;                       // the link picked by a click: { from, to }
  const collapsed = new Set();             // rows folded in this session
  let last = null;                         // { sch, out } of the latest draw (geometry for the pointer code)

  OTT.registerView({ id: 'gantt', icon: 'gantt', label: 'Gantt', title: 'Project charts: Gantt, swimlanes, milestones, month grid, list', el: '#gantt', typeToEdit: false });

  const ui = (k, d) => (S.ui['gantt' + k] != null ? S.ui['gantt' + k] : d);
  const setUi = (k, v) => { S.ui['gantt' + k] = v; OTT.saveUiSoon(); };
  const projects = () => Object.values(S.ed.nodes).filter(n => M.isProject(n));
  /** The project shown: the one picked, else the one around the selection, else the first. */
  function current() {
    const all = projects();
    if (!all.length) return null;
    const picked = ui('Project', null);
    if (picked && S.ed.nodes[picked] && M.isProject(S.ed.nodes[picked])) return picked;
    const d = S.der.get(S.sel) || {};
    return d.isProject ? S.sel : d.inProject || all[0].id;
  }
  const opts = (extra) => Object.assign({
    type: ui('Type', 'gantt'), style: ui('Style', 'dtu'), zoom: ui('Zoom', 'month'), deps: ui('Deps', true), compact: ui('Compact', false),
    monthNumbers: ui('MonthNo', 'calendar'), collapsed, sel: S.sel, selDep, catColor: OTT.catColor, interactive: true,
  }, extra || {});
  const schedule = (pid) => P.schedule(S.ed, S.der, pid, M.todayStr());

  // ---------- drawing ----------
  function toolbar(pid, sch, type) {
    const o = projects().map(n => `<option value="${E(n.id)}" ${n.id === pid ? 'selected' : ''}>${E(OTT.title(n))}</option>`).join('');
    const chips = (list, cur, key) => list.map(x => `<button class="chip ${x.id === cur ? 'on' : ''}" data-g="${key}" data-k="${x.id}" title="${E(x.hint || '')}">${E(x.name)}</button>`).join('');
    const styles = Object.keys(CH.STYLES).map(k => `<option value="${k}" ${k === ui('Style', 'dtu') ? 'selected' : ''}>${E(CH.STYLES[k].name)}</option>`).join('');
    const zooms = (type === 'gantt' || type === 'swimlane') ? `<span class="gsep"></span>` + Object.keys(CH.ZOOMS).map(k => `<button class="chip ${ui('Zoom', 'month') === k ? 'on' : ''}" data-g="zoom" data-k="${k}">${CH.ZOOMS[k].name}</button>`).join('') : '';
    const deps = (type === 'gantt' || type === 'swimlane') ? `<label class="gopt" title="Show the links between tasks"><input type="checkbox" data-g="deps" ${ui('Deps', true) ? 'checked' : ''}> Links</label>` : '';
    const mno = type === 'grid' ? `<label class="gopt" title="Number the columns M1, M2… from the project start"><input type="checkbox" data-g="monthno" ${ui('MonthNo', 'calendar') === 'project' ? 'checked' : ''}> Project months</label>` : '';
    return `<div class="gtop"><select data-g="project" title="Project shown">${o}</select><span class="gsep"></span>${chips(CH.TYPES, type, 'type')}${zooms}
      <span class="gsep"></span><select data-g="style" title="Colours and look">${styles}</select>${deps}${mno}
      <label class="gopt" title="Tighter rows"><input type="checkbox" data-g="compact" ${ui('Compact', false) ? 'checked' : ''}> Compact</label>
      <span class="gsep"></span><button class="gbtn" data-g="addblock" title="Add a ${E(blockDef(pid).name.toLowerCase())} to the project (what the first level is called: open the project row)">+ ${E(blockDef(pid).short)}</button><button class="gbtn" data-g="addtask" title="Add a task in the selected ${E(blockDef(pid).name.toLowerCase())} (Tab)">+ Task</button><button class="gbtn" data-g="addms" title="Add a milestone to the selected row">◆ Milestone</button><button class="gbtn" data-g="adddl" title="Add a deliverable to the selected row">▣ Deliverable</button><button class="gbtn" data-g="setup" title="Create ${E(blockDef(pid).name.toLowerCase())}s and their tasks in one go: how many, and how they lie in time">Set up…</button><button class="gbtn" data-g="edit" title="Name and dates of the selected row (Enter, or double-click it)">Edit…</button>
      <span class="hint">${E(M.projectLabel(S.der.get(pid)) || '')}</span><span class="grow"></span>
      ${selDep ? '<button class="gbtn" data-g="unlink" title="Remove the selected link (Delete)">Remove link</button>' : ''}
      <button class="gbtn" data-g="today" title="Scroll to today">Today</button><button class="gbtn pri" data-g="export" title="Save as PNG, SVG or PDF, or copy">Export…</button></div>`;
  }
  /** Draw the view. The toolbar is kept when it has not changed, so a click on it is not lost to a redraw. */
  function paint(head, body) {
    let top = $('.gtopw', box), main = $('.gmain', box);
    if (!top || !main) { box.innerHTML = '<div class="gtopw"></div><div class="gmain"></div>'; top = $('.gtopw', box); main = $('.gmain', box); }
    if (top._html !== head) { top.innerHTML = head; top._html = head; }
    main.innerHTML = body;
  }
  function render() {
    drag = null; clearGhost();   // a redraw (for instance after a sync) ends a drag in progress
    const prev = $('.gscroll', box);
    if (prev) { scrollX = prev.scrollLeft; scrollY = prev.scrollTop; }
    const pid = current();
    if (card && (card.pid !== pid || !S.ed.nodes[card.id] || (card.kind === 'marker' && !(S.ed.nodes[card.id].timeline || []).some(s => s.id === card.step)))) closeCard(true);
    if (!pid) { paint('', '<div class="gempty"><b>No project yet.</b><br>Select a task or subcategory and choose <i>Make project</i> (right-click, or in the details).</div>'); last = null; return; }
    const sch = schedule(pid), type = ui('Type', 'gantt');
    if (selDep && !sch.deps.some(d => d.from === selDep.from && d.to === selDep.to)) selDep = null;
    const head = toolbar(pid, sch, type);
    if (!sch.range) { paint(head, '<div class="gempty">This project has no dates yet.<br><button class="gbtn pri" data-g="setup">Set up ' + E(blockDef(pid).name.toLowerCase()) + 's and tasks…</button><br>or set its start and end in the details.</div>'); last = { sch, out: { geom: {} }, pid }; return; }
    const out = CH.render(sch, opts({ project: S.ed.nodes[pid].project, addRows: true, blockName: blockDef(pid).name }));
    last = { sch, out, pid };
    const hint = type === 'gantt' || type === 'swimlane' ? 'Double-click a row to rename it or set its dates · drag a bar to move it, pull an end to resize · drag across an empty row to set dates · drag from a bar’s dot to another bar to link · click a milestone to edit it' : 'Click a row to select it · double-click to rename it or set its dates · click a milestone to edit it.';
    paint(head, `<div class="gscroll">${out.svg}</div><div class="ghint">${hint}</div><div class="gtip" hidden></div>`);
    const sc = $('.gscroll', box);
    sc.scrollTop = scrollY;
    sc.scrollLeft = scrollX != null ? scrollX : (out.geom.x0 != null ? Math.max(0, out.geom.x0 + P.dayOf(out.geom.range, sch.today) * out.geom.ppd - 240) : 0);
    if (card) placeCard();
  }

  // ---------- editing ----------
  function applyDates(id, res, label) {
    OTT.tx(label, (c) => {
      const x = c.touch(id);
      if (M.isProject(x)) {
        const p = Object.assign({}, x.project);
        if (p.start && p.end) { p.start = res.start; p.end = res.end; } else if (p.end) p.end = res.end; else p.start = res.start;
        x.project = p;
      } else if (x.end && x.end > x.deadline) { x.deadline = res.start; x.end = res.end; }
      else x.deadline = res.end;
    });
  }
  function setDates(id, start, end, label) {   // a task that had no dates gets them (a period, or just a deadline when it is one day)
    OTT.tx(label, (c) => { const x = c.touch(id); x.deadline = start; if (end && end > start) x.end = end; else delete x.end; });
  }
  function link(from, to, on) {
    const n = S.ed.nodes[to];
    if (!n || !S.ed.nodes[from]) return;
    if (on && (M.isAncestor(S.ed, from, to) || M.isAncestor(S.ed, to, from))) return OTT.toast('A task cannot wait for something it contains, or for the group it sits in.', 'warn');
    if (on && P.wouldCycle(S.ed, from, to)) return OTT.toast('That would make the tasks wait for each other in a circle.', 'warn');
    const after = P.withLink(n, from, on);
    if (!after) return;
    OTT.tx(on ? 'Link tasks' : 'Remove link', (c) => { const x = c.touch(to); if (after.length) x.after = after; else delete x.after; });
    if (on) {
      const d = last && last.sch.deps; const a = last && last.sch.rows.find(r => r.id === from), b = last && last.sch.rows.find(r => r.id === to);
      if (a && b && a.end && b.start && b.start <= a.end) OTT.toast('“' + OTT.title(n) + '” starts before “' + OTT.title(S.ed.nodes[from]) + '” has ended — the link is shown in red.', 'info', 4500);
    }
  }
  OTT.project = Object.assign(OTT.project || {}, { link });

  // ---------- structure: blocks (work packages, themes…) and the tasks in them ----------
  // A project's first level are its blocks, whatever the project calls them; tasks sit inside. Stored as project.blocks.
  const BLOCKS = {
    wp: { name: 'Work package', short: 'WP', title: k => 'WP' + k, task: (k, i) => 'T' + k + '.' + i },
    theme: { name: 'Theme', short: 'Theme', title: k => 'Theme ' + k, task: (k, i) => 'Task ' + k + '.' + i },
    phase: { name: 'Phase', short: 'Phase', title: k => 'Phase ' + k, task: (k, i) => 'Task ' + k + '.' + i },
    aim: { name: 'Aim', short: 'Aim', title: k => 'Aim ' + k, task: (k, i) => 'Task ' + k + '.' + i },
    objective: { name: 'Objective', short: 'Objective', title: k => 'Objective ' + k, task: (k, i) => 'Task ' + k + '.' + i },
  };
  const blockKey = (pid) => { const b = ((S.ed.nodes[pid] || {}).project || {}).blocks; return BLOCKS[b] ? b : 'wp'; };
  const blockDef = (pid) => BLOCKS[blockKey(pid)];
  const shownKid = (id) => { const n = S.ed.nodes[id]; return n && n.kind !== 'person' && n.kind !== 'info'; };
  const isGroup = (id) => shownKid(id) && S.ed.nodes[id].kind === 'group';
  const blocksOf = (pid) => S.ed.nodes[pid].children.filter(isGroup);   // loose tasks directly in the project are not blocks
  /** The block (first-level child of project `pid`) that holds `id`, or null (the project itself, or outside it). */
  function blockOf(id, pid) {
    let n = S.ed.nodes[id];
    while (n && n.parent && n.parent !== pid) n = S.ed.nodes[n.parent];
    return n && n.parent === pid && n.kind === 'group' ? n.id : null;
  }
  /** The number a block goes by: the one in its title ("WP3 Fabrication" → 3), else its place in the project. */
  function blockNo(bid, pid) {
    const m = /(\d+)/.exec((S.ed.nodes[bid] || {}).title || '');
    return m ? +m[1] : blocksOf(pid).indexOf(bid) + 1;
  }
  /** Titles for `count` new tasks in `parent`: the block's pattern (T3.4…) numbered after the highest one there. */
  function taskTitles(parent, pid, count) {
    const b = blockOf(parent, pid), k = b ? blockNo(b, pid) : 0, def = blockDef(pid), sub = parent !== pid && parent !== b;
    const mk = (i) => (sub ? 'Subtask ' + i : k ? def.task(k, i) : 'Task ' + i), pre = mk(''), sibs = S.ed.nodes[parent].children.filter(shownKid);
    let top = 0, seen = 0;
    for (const c of sibs) { const t = S.ed.nodes[c].title || ''; if (t.startsWith(pre)) { const m = /^(\d+)/.exec(t.slice(pre.length)); if (m) { top = Math.max(top, +m[1]); seen++; } } }
    const base = seen ? top : sibs.length;
    return Array.from({ length: count }, (_, j) => mk(base + j + 1));
  }
  /** Where a new block goes in a project's children: right after its last block (else at the end of what is there before loose tasks). */
  const afterBlocks = (par) => { let i = -1; par.children.forEach((c, j) => { if (isGroup(c)) i = j; }); return i >= 0 ? i + 1 : 0; };
  /** Calendar months later (or earlier): 31 Jan + 1 month = 28/29 Feb, in local dates. */
  function addMonths(iso, k) {
    const [y, m, d] = iso.split('-').map(Number), t = y * 12 + (m - 1) + k, ty = Math.floor(t / 12), tm = t % 12;
    const last = new Date(ty, tm + 1, 0).getDate();
    return ty + '-' + String(tm + 1).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
  }
  const inProject = (id, pid) => !!id && !!S.ed.nodes[id] && (id === pid || M.isAncestor(S.ed, pid, id));
  const clampTo = (iso, lo, hi) => (lo && iso < lo ? lo : hi && iso > hi ? hi : iso);

  /** after: a block to add it after; null: after all blocks; left out: after the selected block. */
  function addBlock(afterId) {
    if (!settle()) return;   // an open card is saved first (or stays when something in it is wrong)
    const pid = current(); if (!pid) return;
    const def = blockDef(pid), list = blocksOf(pid);
    const nums = list.map(b => +((/(\d+)/.exec(S.ed.nodes[b].title || '') || [])[1] || 0));
    const k = Math.max(list.length, ...nums) + 1, after = afterId === undefined ? blockOf(S.sel, pid) : afterId;
    let newId;
    OTT.tx('Add ' + def.name.toLowerCase(), (c) => {
      const par = c.touch(pid);
      const n = M.newNode({ parent: pid, kind: 'group', title: def.title(k) });
      c.add(n);
      const i = after ? par.children.indexOf(after) + 1 : afterBlocks(par);
      par.children.splice(i, 0, n.id);
      par.collapsed = false;
      newId = n.id;
    });
    collapsed.delete(pid);
    C.select(newId);
    openCard({ kind: 'row', id: newId, fresh: true });
  }
  /** A new task: in the selected block (after the selected task), else in the last block, else in the project itself.
   *  It gets 30 days from the end of the task before it (or the block / project start), kept inside the project. */
  function addTask(into) {
    if (!settle()) return;   // an open card is saved first (or stays when something in it is wrong)
    const pid = current(); if (!pid) return;
    const sel = into || S.sel, list = blocksOf(pid);
    let parent, after = null;
    if (inProject(sel, pid) && sel !== pid) {
      const b = blockOf(sel, pid);
      if (sel === b) parent = b; else { parent = S.ed.nodes[sel].parent; after = sel; }   // a loose task in the project: the new one goes next to it
    } else parent = list.length ? list[list.length - 1] : pid;
    const par = S.ed.nodes[parent], p = S.ed.nodes[pid].project || {};
    const sibs = par.children.filter(shownKid), at = after ? sibs.indexOf(after) : sibs.length - 1;
    let start = null;
    for (let i = at; i >= 0 && !start; i--) { const o = P.ownDates(S.ed.nodes[sibs[i]]); if (o) start = M.addDays(o.end, 1); }
    if (!start) { const r = last && last.sch.rows.find(x => x.id === parent); start = (r && r.start) || p.start || M.todayStr(); }
    const pS = M.isDate(p.start) ? p.start : null, pE = M.isDate(p.end) ? p.end : null;
    start = clampTo(start, pS, pE);
    let end = M.addDays(start, 29);
    if (pE && end > pE) end = pE;
    const title = taskTitles(parent, pid, 1)[0];
    let newId;
    OTT.tx('Add task', (c) => {
      const pp = c.touch(parent);
      const n = M.newNode({ parent, title });
      n.deadline = start; if (end > start) n.end = end;
      c.add(n);
      pp.children.splice(after ? pp.children.indexOf(after) + 1 : pp.children.length, 0, n.id);
      pp.collapsed = false;
      newId = n.id;
    });
    collapsed.delete(parent);
    C.select(newId);
    openCard({ kind: 'row', id: newId, fresh: true });
  }
  /** The next reference: milestones M1, M2… across the project; deliverables D<block>.<n> (D1, D2… outside blocks). */
  function nextRef(type, rowId) {
    const pid = current(), sch = last ? last.sch : schedule(pid), b = blockOf(rowId, pid), k = b && type === 'deliverable' ? blockNo(b, pid) : 0;
    const pre = type === 'milestone' ? 'M' : k ? 'D' + k + '.' : 'D';
    let count = 0, top = 0;
    for (const r of sch.rows) for (const m of r.markers) {
      if (m.type !== type || (type === 'deliverable' && (blockOf(r.id, pid) || null) !== (k ? b : null))) continue;   // deliverables are counted per block (or outside blocks)
      count++;
      const mm = m.ref && m.ref.startsWith(pre) ? /^(\d+)$/.exec(m.ref.slice(pre.length)) : null;
      if (mm) top = Math.max(top, +mm[1]);
    }
    return pre + ((top || count) + 1);
  }
  /** Add a milestone or deliverable to a row (by default at its end, or today inside the project) and open it. */
  function addMarker(type, rowId, date) {
    if (!settle()) return;   // an open card is saved first (or stays when something in it is wrong)
    const pid = current(); if (!pid) return;
    const id = inProject(rowId, pid) ? rowId : pid;
    const r = last && last.sch.rows.find(x => x.id === id), p = S.ed.nodes[pid].project || {};
    if (!date) date = id !== pid && r && r.end ? r.end : clampTo(M.todayStr(), M.isDate(p.start) ? p.start : null, M.isDate(p.end) ? p.end : null);
    const before = new Set(((S.ed.nodes[id] || {}).timeline || []).map(s => s.id));
    C.addSteps(id, [{ title: type === 'milestone' ? 'Milestone' : 'Deliverable', date, type, ref: nextRef(type, id) }]);
    const st = ((S.ed.nodes[id] || {}).timeline || []).find(s => !before.has(s.id));
    if (st) openCard({ kind: 'marker', id, step: st.id, fresh: true });
  }

  /** k consecutive pieces of a period, as even as whole days allow (at least one day each). */
  function split(from, to, k) {
    const total = P.dayOf({ start: from }, to) + 1, out = [];
    for (let i = 0; i < k; i++) {
      const a = Math.floor(total * i / k), b = Math.max(a, Math.floor(total * (i + 1) / k) - 1);
      out.push({ start: M.addDays(from, a), end: M.addDays(from, b) });
    }
    return out;
  }
  const projPeriod = (pid) => { const p = S.ed.nodes[pid].project || {}; return { s: M.isDate(p.start) ? p.start : null, e: M.isDate(p.end) ? p.end : null }; };
  /** A task node in a tx: dates { start, end } (a period, or a deadline when it is one day) or none. */
  function mkTask(c, parent, title, d, steps) {
    const n = M.newNode({ parent, title });
    if (d) { n.deadline = d.start; if (d.end > d.start) n.end = d.end; }
    if (steps && steps.length) n.timeline = steps;
    c.add(n);
    c.touch(parent).children.push(n.id);
    return n;
  }
  const mkStep = (type, ref, date, title) => ({ id: M.uid(), title: title || (type === 'milestone' ? 'Milestone' : 'Deliverable'), date, done: false, type, ref });
  /** Add `count` tasks at the end of a block: they share what is left of its period (after its last task, up to its own
   *  end or the project end), or get 30 days each when nothing is left. */
  function addTasks(bid, count) {
    if (!settle()) return;   // an open card is saved first (or stays when something in it is wrong)
    const pid = current(), b = S.ed.nodes[bid];
    if (!pid || !b || !(count >= 1)) return;
    count = Math.min(50, Math.floor(count));
    const sibs = b.children.filter(shownKid), own = P.ownDates(b), pp = projPeriod(pid);
    let from = null;
    for (let i = sibs.length - 1; i >= 0 && !from; i--) { const o = P.ownDates(S.ed.nodes[sibs[i]]); if (o) from = M.addDays(o.end, 1); }
    if (!from) from = own && !own.point ? own.start : own ? clampTo(M.todayStr(), pp.s, own.end) : pp.s || M.todayStr();   // under a deadline-only task: from today up to that deadline
    const to = (own && own.end > from ? own.end : null) || (pp.e && pp.e > from ? pp.e : null);
    const parts = count === 1 ? [{ start: from, end: to && to < M.addDays(from, 29) ? to : M.addDays(from, 29) }]   // one at a time: 30 days (inside what is left)
      : to && P.dayOf({ start: from }, to) + 1 >= count * 7 ? split(from, to, count) : Array.from({ length: count }, (_, i) => ({ start: M.addDays(from, 30 * i), end: M.addDays(from, 30 * i + 29) })).map(d => (pp.e && d.end > pp.e ? { start: d.start > pp.e ? pp.e : d.start, end: pp.e } : d));   // never past the project end
    const titles = taskTitles(bid, pid, count), ids = [];
    OTT.tx(count === 1 ? 'Add task' : 'Add ' + count + ' tasks', (c) => {
      c.touch(bid).collapsed = false;
      parts.forEach((d, j) => ids.push(mkTask(c, bid, titles[j], d).id));
    });
    collapsed.delete(bid);
    C.select(ids[0]);
    if (count === 1) openCard({ kind: 'row', id: ids[0], fresh: true });
    else OTT.toast('Added ' + count + ' tasks to “' + OTT.title(b) + '” — double-click one to rename it or change its dates.', 'info', 4500);
  }
  /** A small "how many?" question. */
  function askCount(title, hint, def, cb) {
    const dlg = OTT.dialogs.open(`<header><h2>${E(title)}</h2><button class="dx" data-close>${ICON('x')}</button></header>
      <div class="dbody"><div class="irow"><label>How many</label><input type="number" id="gcnt" min="1" max="50" value="${def}" style="width:80px"></div><p class="hint">${E(hint)}</p></div>
      <footer><button data-close>Cancel</button><button class="primary" id="gcok">Add</button></footer>`, 'small');
    const inp = $('#gcnt', dlg), go = () => { const v = Math.floor(+inp.value); if (!(v >= 1 && v <= 50)) return OTT.toast('Between 1 and 50.', 'warn'); OTT.dialogs.close(); cb(v); };
    $('#gcok', dlg).onclick = go;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } });   // Enter must not also reach the app (it would add a task)
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function askTasks(bid) {
    const sub = !!S.ed.nodes[bid].parent && blockOf(bid, current()) !== bid && bid !== current();
    askCount((sub ? 'Add subtasks to “' : 'Add tasks to “') + OTT.title(S.ed.nodes[bid]) + '”', 'They share the rest of its period one after another (or get a month each), numbered after the tasks it has. Rename them afterwards.', 3, (k) => addTasks(bid, k));
  }
  /** Set up a project in one go: how many blocks, how many tasks in each, how they lie in time. One undo step. */
  function setupDialog() {
    if (!settle()) return;   // an open card is saved first (or stays when something in it is wrong)
    const pid = current(); if (!pid) return;
    const pp = projPeriod(pid), have = blocksOf(pid).length;
    const per = pp.s && pp.e ? `<p class="hint">Project period: ${E(OTT.fmtRange(pp.s, pp.e))}.</p>` : `<div class="irow"><label>Length</label><input type="number" id="gsm" min="1" max="120" value="24" style="width:80px"> months <span id="gsper"></span></div>`;
    const dlg = OTT.dialogs.open(`<header><h2>Set up “${E(OTT.title(S.ed.nodes[pid]))}”</h2><p>Blocks and the tasks in them in one go — rename them afterwards${have ? '. They come after the ' + have + ' already there' : ''}.</p><button class="dx" data-close>${ICON('x')}</button></header>
      <div class="dbody">
        <div class="irow"><label>Called</label><select id="gsk">${Object.keys(BLOCKS).map(k => `<option value="${k}" ${k === blockKey(pid) ? 'selected' : ''}>${BLOCKS[k].name}s</option>`).join('')}</select></div>
        <div class="irow"><label>How many</label><input type="number" id="gsn" min="1" max="30" value="${have ? 1 : 4}" style="width:70px"><label style="margin-left:14px">Tasks in each</label><input type="number" id="gst" min="0" max="30" value="3" style="width:70px"></div>
        <div class="irow" style="align-items:flex-start"><label>Time</label><div class="gfmt" style="flex-direction:column">
          <label class="ctg"><input type="radio" name="gsl" value="par" checked> Side by side — each runs the whole project, its tasks one after another</label>
          <label class="ctg"><input type="radio" name="gsl" value="seq"> One after another — like phases</label>
          <label class="ctg"><input type="radio" name="gsl" value="none"> No dates yet — draw them in the chart</label></div></div>
        <div class="irow"><label>At the end</label><label class="ctg"><input type="checkbox" id="gsd"> a deliverable</label><label class="ctg"><input type="checkbox" id="gsms"> a milestone</label></div>
        ${per}
      </div><footer><button data-close>Cancel</button><button class="primary" id="gsok">Create</button></footer>`, 'small');
    const per2 = () => { const el = $('#gsper', dlg), k = Math.floor(+$('#gsm', dlg).value); if (!el) return; if (!(k >= 1 && k <= 120)) { el.textContent = ''; return; } const f = pp.s || (pp.e ? M.addDays(addMonths(pp.e, -k), 1) : M.todayStr()), t = pp.e || M.addDays(addMonths(f, k), -1); el.textContent = '(' + OTT.fmtRange(f, t) + ', becomes the project ' + (pp.s ? 'end' : pp.e ? 'start' : 'period') + ')'; };
    if ($('#gsm', dlg)) { $('#gsm', dlg).addEventListener('input', per2); per2(); }
    $('#gsok', dlg).onclick = () => {
      const n = Math.floor(+$('#gsn', dlg).value), t = Math.floor(+$('#gst', dlg).value), months = $('#gsm', dlg) ? Math.floor(+$('#gsm', dlg).value) : 0;
      if (!(n >= 1 && n <= 30) || !(t >= 0 && t <= 30)) return OTT.toast('Between 1 and 30 blocks, and 0 to 30 tasks in each.', 'warn');
      if ($('#gsm', dlg) && !(months >= 1 && months <= 120)) return OTT.toast('A length of 1 to 120 months.', 'warn');
      const o = { key: $('#gsk', dlg).value, n, t, layout: ($('input[name="gsl"]:checked', dlg) || {}).value || 'par', dl: $('#gsd', dlg).checked, ms: $('#gsms', dlg).checked, months };
      OTT.dialogs.close();
      setup(pid, o);
    };
  }
  function setup(pid, o) {
    const pp = projPeriod(pid);
    let from = pp.s, to = pp.e;
    if (!from || !to) {
      from = from || (to ? null : M.todayStr());
      if (!from) from = M.addDays(addMonths(to, -o.months), 1);
      if (!to) to = M.addDays(addMonths(from, o.months), -1);
    }
    const def = BLOCKS[o.key] || BLOCKS.wp, list = blocksOf(pid);
    const nums = list.map(b => +((/(\d+)/.exec(S.ed.nodes[b].title || '') || [])[1] || 0));
    const k0 = Math.max(list.length, ...nums);
    let msNo = +(nextRef('milestone', pid).slice(1)) || 1;
    const spans = o.layout === 'seq' ? split(from, to, o.n) : Array.from({ length: o.n }, () => ({ start: from, end: to }));
    OTT.tx('Set up ' + o.n + ' ' + def.name.toLowerCase() + (o.n === 1 ? '' : 's'), (c) => {
      const x = c.touch(pid), p = Object.assign({}, x.project);
      if (!p.start) p.start = from;
      if (!p.end) p.end = to;
      if (o.key === 'wp') delete p.blocks; else p.blocks = o.key;
      x.project = p; x.collapsed = false;
      let at = afterBlocks(x);
      for (let i = 0; i < o.n; i++) {
        const k = k0 + i + 1, span = spans[i], dated = o.layout !== 'none';
        const b = M.newNode({ parent: pid, kind: 'group', title: def.title(k) });
        c.add(b);
        x.children.splice(at++, 0, b.id);
        const end = span.end, steps = [];
        if (dated && o.dl) steps.push(mkStep('deliverable', 'D' + k + '.1', end));
        if (dated && o.ms) steps.push(mkStep('milestone', 'M' + (msNo++), end));
        if (!o.t) { if (dated) { b.deadline = span.start; if (span.end > span.start) b.end = span.end; } if (steps.length) b.timeline = steps; continue; }
        const parts = dated ? split(span.start, span.end, o.t) : [];
        for (let j = 0; j < o.t; j++) mkTask(c, b.id, def.task(k, j + 1), dated ? parts[j] : null, j === o.t - 1 ? steps : null);
      }
    });
    collapsed.delete(pid);
    C.select(pid);
    OTT.toast(o.n + ' ' + def.name.toLowerCase() + (o.n === 1 ? '' : 's') + (o.t ? ' with ' + o.t + ' task' + (o.t === 1 ? '' : 's') + ' each' : '') + ' — double-click any row to rename it (Ctrl+Z undoes all of it).', 'info', 5000);
  }
  /** Right-click on a row or a milestone of the chart: what can be done there. */
  function rowMenu(e) {
    const pid = current(); if (!pid || !last) return;
    const mk = e.target.closest('[data-step]'), it = e.target.closest('[data-id]'), add = e.target.closest('.gadd');
    if (add) return;
    if (!it || !inProject(it.dataset.id, pid)) return;
    e.preventDefault();
    if (card) saveCard();
    const id = it.dataset.id, def = blockDef(pid), isP = id === pid, isB = !isP && blockOf(id, pid) === id, items = [];
    const a = (label, key, fn, dis) => items.push({ label, key, fn, dis });
    C.select(id, { scroll: false });
    if (mk) {
      a('Edit…', 'click', () => openCard({ kind: 'marker', id, step: mk.dataset.step }));
      a('Remove', '', () => C.removeStep(id, mk.dataset.step));
      return OTT.showMenu(e.clientX, e.clientY, items);
    }
    if (isP) {
      a('Set up ' + def.name.toLowerCase() + 's…', '', setupDialog);
      a('Add ' + def.name.toLowerCase(), '', () => addBlock(null));
    }
    if (isB) {
      a('Add task', 'Tab', () => addTasks(id, 1));   // Tab: inside the selected row, as everywhere in the app
      a('Add tasks… (how many?)', '', () => askTasks(id));
    }
    if (isP) a('Add task (not in a ' + def.name.toLowerCase() + ')', '', () => addTasks(id, 1));
    if (!isP && !isB) {
      a('Add task after this', '', () => addTask(id));
      a('Add subtask', 'Tab', () => addTasks(id, 1));
      a('Add subtasks… (how many?)', '', () => askTasks(id));
    }
    a('Add milestone', '', () => addMarker('milestone', id));
    a('Add deliverable', '', () => addMarker('deliverable', id));
    items.push(null);
    a(isP || isB ? 'Rename, dates…' : 'Rename, dates…', 'Enter', () => openCard({ kind: 'row', id }));
    if (isB) a('Add ' + def.name.toLowerCase() + ' after this', '', () => addBlock(id));
    if (!isP) a('Delete', 'Del', () => C.remove(id));
    items.push(null);
    a('All commands…', '', () => OTT.contextMenu(e.clientX, e.clientY, id));
    OTT.showMenu(e.clientX, e.clientY, items);
  }
  box.addEventListener('contextmenu', rowMenu);

  // ---------- the edit card: name and dates of a row, or a milestone / deliverable ----------
  let card = null;                         // { kind: 'row'|'marker', id, step?, el }
  const dfield = (f, iso, ph) => `<span class="dfield"><input class="dtext" data-ge="${f}" value="${iso ? OTT.dmy(iso) : ''}" data-iso="${iso || ''}" data-shown="${iso ? OTT.dmy(iso) : ''}" placeholder="${ph || 'DD/MM/YY'}" spellcheck="false"><button class="dpick" type="button" tabindex="-1" title="Pick from calendar">${ICON('cal')}</button><input type="date" class="dhidden" tabindex="-1" value="${iso || ''}"></span>`;
  /** A typed date ("12/3/27", "1 Dec", "+14" from `base`): ISO, '' when empty, or null when it is not a date. */
  function readDate(el, base) {
    const v = el.value.trim();
    if (!v) return '';
    if (el.dataset.iso && v === el.dataset.shown) return el.dataset.iso;   // untouched: the date as stored (DD/MM/YY would turn 1999 into 2099)
    const r = M.parseStep(v, { deadline: base || M.todayStr(), today: base || M.todayStr() });
    return r.date && !r.title ? r.date : null;
  }
  function rowKindName(id, pid) {
    if (id === pid) return 'Project';
    return blockOf(id, pid) === id ? blockDef(pid).name : 'Task';
  }
  function openCard(spec) {
    if (card && !saveCard()) return;   // the open card is saved first (or stays, when something in it is wrong)
    const pid = current(), n = S.ed.nodes[spec.id];
    if (!pid || !n) return;
    const el = document.createElement('div');
    el.className = 'gedit';
    el.tabIndex = -1;
    let h;
    if (spec.kind === 'marker') {
      const st = (n.timeline || []).find(s => s.id === spec.step);
      if (!st) return;
      const ty = st.type === 'deliverable' ? 'deliverable' : 'milestone';
      h = `<div class="gehead"><b>${ty === 'milestone' ? 'Milestone' : 'Deliverable'}</b><span class="hint">of ${E(OTT.title(n))}</span><button class="dx" data-ge="close" title="Close (Esc)">${ICON('x')}</button></div>
        <div class="gef"><label>Name</label><input data-ge="title" value="${E(st.title || '')}" placeholder="What is reached or handed in" spellcheck="true"></div>
        <div class="gef"><label>Ref.</label><input data-ge="ref" class="geref" value="${E(st.ref || '')}" placeholder="M1, D2.1"><select data-ge="type"><option value="milestone" ${ty === 'milestone' ? 'selected' : ''}>Milestone</option><option value="deliverable" ${ty === 'deliverable' ? 'selected' : ''}>Deliverable</option></select></div>
        <div class="gef"><label>Date</label>${dfield('date', st.date)}<label class="ctg"><input type="checkbox" data-ge="done" ${st.done ? 'checked' : ''}> Done</label></div>
        <div class="geacts"><button class="gbtn" data-ge="del" title="Remove this ${ty}">Remove</button><span class="grow"></span><button class="gbtn" data-ge="close">Cancel</button><button class="gbtn pri" data-ge="save">Save</button></div>`;
    } else {
      const isP = spec.id === pid, isProj = M.isProject(n), isBlock = !isP && blockOf(spec.id, pid) === spec.id;
      const own = P.ownDates(n), s = isProj ? n.project.start || '' : own && !own.point ? own.start : '', e = isProj ? n.project.end || '' : own ? own.end : '';
      const def = blockDef(pid), kname = rowKindName(spec.id, pid);
      const blockSel = isP ? `<div class="gef"><label>Blocks</label><select data-ge="blocks" title="What the first level of this project is called">${Object.keys(BLOCKS).map(k => `<option value="${k}" ${k === blockKey(pid) ? 'selected' : ''}>${BLOCKS[k].name}s</option>`).join('')}</select></div>` : '';
      const hint = isProj ? 'The project’s own start and end.' : n.kind === 'group' ? 'Leave the dates empty to span its tasks.' : 'Only an end: a deadline. Both: a period. Type “+30” in End for 30 days after the start.';
      const adds = (isP || isBlock ? `<button class="gbtn" data-ge="addtask" title="Add a task inside">+ Task</button>` : `<button class="gbtn" data-ge="addsub" title="Add a subtask (Tab)">+ Subtask</button>`) + (isP ? `<button class="gbtn" data-ge="addblock">+ ${E(def.short)}</button>` : '')
        + `<button class="gbtn" data-ge="addms" title="Add a milestone here">◆ Milestone</button><button class="gbtn" data-ge="adddl" title="Add a deliverable here">▣ Deliverable</button>`;
      h = `<div class="gehead"><b>${E(kname)}</b><button class="dx" data-ge="close" title="Close (Esc)">${ICON('x')}</button></div>
        <div class="gef"><label>Name</label><input data-ge="title" value="${E(n.title || '')}" placeholder="${E(kname)} name" spellcheck="true"></div>
        <div class="gef"><label>Start</label>${dfield('start', s, n.kind === 'group' && !isProj ? 'from tasks' : 'DD/MM/YY')}<span class="dto">to</span>${dfield('end', e, n.kind === 'group' && !isProj ? 'from tasks' : 'end')}</div>
        ${blockSel}<div class="hint">${hint}</div>
        <div class="geacts">${adds}</div>
        <div class="geacts">${isP ? '' : `<button class="gbtn" data-ge="del" title="Delete (Ctrl+Z to undo)">Delete</button>`}<span class="grow"></span><button class="gbtn" data-ge="close">Cancel</button><button class="gbtn pri" data-ge="save">Save</button></div>`;
    }
    el.innerHTML = h;
    card = Object.assign({}, spec, { el, pid });
    box.appendChild(el);
    placeCard();
    const t = $('[data-ge="title"]', el);
    t.focus();
    if (spec.fresh && spec.kind === 'marker') t.select(); else { const L = t.value.length; t.setSelectionRange(L, L); }
  }
  /** Put the card next to what it edits (the bar, the label or the marker), inside the view. */
  function placeCard() {
    if (!card) return;
    const el = card.el, bx = box.getBoundingClientRect();
    const sel = card.kind === 'marker' ? `.gm[data-step="${CSS.escape(card.step)}"], .gl[data-step="${CSS.escape(card.step)}"]` : `.gb[data-id="${CSS.escape(card.id)}"], .gl[data-id="${CSS.escape(card.id)}"]:not([data-step])`;
    const a = $(sel, box), sc = $('.gscroll', box);
    let r = a ? a.getBoundingClientRect() : null;
    const scr = sc ? sc.getBoundingClientRect() : bx;
    if (!r || r.bottom < scr.top || r.top > scr.bottom) r = { left: scr.left + 40, right: scr.left + 40, top: scr.top + 20, bottom: scr.top + 20 };
    const w = el.offsetWidth || 360, hh = el.offsetHeight || 220;
    let x = Math.max(scr.left, Math.min(r.left, scr.right)) - bx.left, y = r.bottom - bx.top + 6;
    if (y + hh > bx.height - 4) y = Math.max(4, r.top - bx.top - hh - 6);
    x = Math.max(8, Math.min(x, bx.width - w - 8));
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
  function closeCard(quiet) {
    if (!card) return;
    const el = card.el; card = null;
    el.remove();
    if (!quiet) box.focus({ preventScroll: true });
  }
  /** Save the card. Returns false (and says why, unless o.quiet) when something typed is not right; the card then stays open.
   *  Only what was changed is written, so a save never undoes a drag made meanwhile. o.defer: write it once the click that
   *  closed the card has landed (a redraw before that would swallow the click). */
  function saveCard(o) {
    o = o || {};
    if (!card) return true;
    const el = card.el, n = S.ed.nodes[card.id], pid = card.pid, id = card.id;
    if (!n) { closeCard(true); return true; }
    const val = (k) => $(`[data-ge="${k}"]`, el);
    const bad = (msg, k) => { if (!o.quiet) { OTT.toast(msg, 'warn', 4000); val(k).focus(); } return false; };
    const title = val('title').value.trim();
    let commit = null;
    if (card.kind === 'marker') {
      const st = (n.timeline || []).find(x => x.id === card.step);
      if (!st) { closeCard(true); return true; }
      const date = readDate(val('date'));
      if (!date) return bad(date === '' ? 'A ' + val('type').value + ' needs a date.' : 'That is not a date — use DD/MM/YY (or 1 Dec, +7, fri…)', 'date');
      const now = { title, ref: val('ref').value.trim(), type: val('type').value, date, done: val('done').checked }, patch = {};
      const was = { title: st.title || '', ref: st.ref || '', type: st.type, date: st.date, done: !!st.done };
      for (const k of Object.keys(now)) if (now[k] !== was[k]) patch[k] = now[k];
      if (patch.done && st.todos && st.todos.length) patch.todos = st.todos.map(t => Object.assign({}, t, { done: true }));
      const sid = card.step;
      if (Object.keys(patch).length) commit = () => { const cur = ((S.ed.nodes[id] || {}).timeline || []).some(x => x.id === sid); if (cur) C.setStep(id, sid, patch, 'Edit ' + now.type + (title ? ' “' + title + '”' : '')); };
    } else {
      const s0 = readDate(val('start'));
      if (s0 === null) return bad('The start is not a date — use DD/MM/YY (or 1 Dec, +7, fri…)', 'start');
      const e0 = readDate(val('end'), s0 || undefined);
      if (e0 === null) return bad('The end is not a date — use DD/MM/YY, or +30 for 30 days after the start', 'end');
      if (s0 && e0 && e0 < s0) return bad('The end must not be before the start.', 'end');
      const isProj = M.isProject(n), bsel = val('blocks'), blocks = bsel && id === pid ? bsel.value : null;
      const own = P.ownDates(n) || {};
      const wasS = isProj ? n.project.start || '' : own.point ? '' : own.start || '', wasE = isProj ? n.project.end || '' : own.end || '';
      const ch = { title: !!title && title !== n.title, dates: (s0 || '') !== wasS || (e0 || '') !== wasE, blocks: !!blocks && blocks !== blockKey(pid) };
      if (ch.title || ch.dates || ch.blocks) commit = () => {
        if (!S.ed.nodes[id]) return;
        OTT.tx('Edit “' + (title || n.title) + '”', (c) => {
          const x = c.touch(id);
          if (ch.title) x.title = title;
          if (isProj && (ch.dates || ch.blocks)) {
            const p = Object.assign({}, x.project);
            if (ch.dates) { if (s0) p.start = s0; else delete p.start; if (e0) p.end = e0; else delete p.end; }
            if (ch.blocks) { if (blocks === 'wp') delete p.blocks; else p.blocks = blocks; }
            x.project = p;
          } else if (ch.dates) {
            if (s0 && e0 && e0 > s0) { x.deadline = s0; x.end = e0; }
            else if (s0 || e0) { x.deadline = e0 || s0; delete x.end; }
            else { delete x.deadline; delete x.end; }
          }
        });
      };
    }
    closeCard(!!o.defer || !!o.quiet);
    if (!commit) return true;
    if (o.later) { setTimeout(commit, 0); return true; }
    if (!o.defer) { commit(); return true; }
    pending = commit;   // written by the click this press makes (before its action), or just after the release
    const later = () => { document.removeEventListener('pointerup', later, true); document.removeEventListener('pointercancel', later, true); setTimeout(flush, 0); };
    document.addEventListener('pointerup', later, true); document.addEventListener('pointercancel', later, true);
    return true;
  }
  let pending = null;
  /** Write a card edit that waits for its click; never in the middle of a drag (then once the drag is over). */
  function flush() {
    if (!pending) return;
    if (drag) return setTimeout(flush, 200);
    const f = pending; pending = null; f();
  }
  /** Before an action: write what waits, save an open card. False when the open card has something wrong in it. */
  function settle() { flush(); return !card || saveCard(); }
  function removeFromCard() {
    if (!card) return;
    const c = card;
    closeCard();
    if (c.kind === 'marker') C.removeStep(c.id, c.step); else C.remove(c.id);
  }
  box.addEventListener('keydown', (e) => {
    if (!card || !card.el.contains(e.target)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCard(); return; }
    if (e.key === 'Tab') {   // focus goes round inside the card
      const f = [...card.el.querySelectorAll('input:not([tabindex="-1"]), select, button:not([tabindex="-1"])')].filter(x => x.offsetParent);
      const i = f.indexOf(e.target), nx = f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length];
      e.preventDefault(); e.stopPropagation(); if (nx) nx.focus(); return;
    }
    if (e.key === 'Enter' && !e.target.closest('button') && e.target.tagName !== 'SELECT') { e.preventDefault(); e.stopPropagation(); saveCard(); return; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();   // typing in the card never reaches the chart's keys; Ctrl+S and the like still reach the app
  });
  // a click outside the card saves it (as leaving a field does in the details)
  document.addEventListener('pointerdown', (e) => {
    if (!card || card.el.contains(e.target)) return;
    if (e.detail > 1 && e.target.closest('#gantt .gadd')) return;   // the second press of a double-click on "+ Add task": keep the new card
    if (S.view !== 'gantt' || !card.el.isConnected) return closeCard(true);
    if (!saveCard({ defer: true })) { e.preventDefault(); e.stopPropagation(); }   // a wrong date: the card stays (only in this view)
  }, true);
  function cardClick(e) {
    const b = e.target.closest('[data-ge], .dpick');
    if (!b) return;
    if (b.classList.contains('dpick')) { const h = b.nextElementSibling; try { h.showPicker(); } catch (_) { h.focus(); } return; }
    const k = b.dataset.ge, c = card;
    if (b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
    if (k === 'close') return closeCard();
    if (k === 'save') return saveCard();
    if (k === 'del') return removeFromCard();
    if (!saveCard()) return;
    if (k === 'addtask') addTask(c.id);
    else if (k === 'addsub') addTasks(c.id, 1);
    else if (k === 'addblock') addBlock();
    else if (k === 'addms') addMarker('milestone', c.id);
    else if (k === 'adddl') addMarker('deliverable', c.id);
  }
  box.addEventListener('change', (e) => {
    if (!card || !card.el.contains(e.target) || !e.target.classList.contains('dhidden')) return;
    const x = e.target.parentNode.querySelector('.dtext');
    if (e.target.value) x.value = OTT.dmy(e.target.value);
  });

  // ---------- pointer: drag, draw, link ----------
  let drag = null, justDragged = false;
  const svgEl = () => $('.gscroll svg', box);
  const tip = (txt, x, y) => { const t = $('.gtip', box); if (!t) return; t.hidden = !txt; if (txt) { t.textContent = txt; const r = box.getBoundingClientRect(); t.style.left = Math.min(r.width - 160, Math.max(0, x - r.left + 12)) + 'px'; t.style.top = (y - r.top + 14) + 'px'; } };
  const fmtRange = (r) => r.start === r.end ? OTT.fmtDate(r.end) : OTT.fmtRange(r.start, r.end);
  const ghost = (x, y, w, h, cls) => {
    const svg = svgEl(); let g = svg.querySelector('.gghost');
    if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); g.setAttribute('class', 'gghost'); svg.appendChild(g); }
    g.setAttribute('x', x); g.setAttribute('y', y); g.setAttribute('width', Math.max(2, w)); g.setAttribute('height', h); g.setAttribute('class', 'gghost ' + (cls || ''));
  };
  const clearGhost = () => { const g = svgEl() && svgEl().querySelector('.gghost, .glink'); document.querySelectorAll('#gantt .gghost, #gantt .glink').forEach(e => e.remove()); tip(''); };
  const dayAtX = (clientX) => { const g = last.out.geom, r = svgEl().getBoundingClientRect(); return Math.floor((clientX - r.left - g.x0) / g.ppd); };

  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !last || !last.out.geom.ppd) return;
    const g = last.out.geom, svg = svgEl();
    if (!svg || !svg.contains(e.target)) return;
    const port = e.target.closest('[data-port]');
    if (port) {
      const bar = port.closest('.gb'), x = +bar.dataset.x + +bar.dataset.w + 7, y = +bar.dataset.y + +bar.dataset.h / 2;
      drag = { kind: 'link', id: bar.dataset.id, x, y, moved: true };
      const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('class', 'glink'); ln.setAttribute('x1', x); ln.setAttribute('y1', y); ln.setAttribute('x2', x); ln.setAttribute('y2', y); svg.appendChild(ln);
      box.setPointerCapture(e.pointerId); e.preventDefault(); return;
    }
    const mk = e.target.closest('.gm[data-edit]');
    if (mk) { drag = { kind: 'marker', id: mk.dataset.id, step: mk.dataset.step, date: mk.dataset.date, x0: e.clientX, ppd: g.ppd, delta: 0, el: mk, moved: false }; e.preventDefault(); return; }
    const bar = e.target.closest('.gb[data-edit]');
    if (bar) {
      drag = { kind: 'bar', id: bar.dataset.id, mode: e.target.dataset.grip || 'move', x0: e.clientX, ppd: g.ppd, bx: +bar.dataset.x, bw: +bar.dataset.w, by: +bar.dataset.y, bh: +bar.dataset.h, delta: 0, moved: false, el: bar };
      e.preventDefault(); return;
    }
    const row = e.target.closest('.grow[data-undated="1"]');
    if (row) {
      const rr = row.getBoundingClientRect();
      drag = { kind: 'draw', id: row.dataset.id, d0: dayAtX(e.clientX), d1: dayAtX(e.clientX), y: +row.getAttribute('y'), h: +row.getAttribute('height'), moved: false, x0: e.clientX };
      e.preventDefault();
    }
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag || !last) return;
    const g = last.out.geom;
    if (drag.kind === 'link') {
      const r = svgEl().getBoundingClientRect(), ln = svgEl().querySelector('.glink');
      if (ln) { ln.setAttribute('x2', e.clientX - r.left); ln.setAttribute('y2', e.clientY - r.top); }
      const t = document.elementFromPoint(e.clientX, e.clientY), tr = t && t.closest && t.closest('.gb[data-id], .gm[data-id], .gl[data-id], .grow[data-id], .gcell[data-id]');
      document.querySelectorAll('#gantt .gtarget').forEach(x => x.classList.remove('gtarget'));
      if (tr && tr.dataset.id !== drag.id) tr.classList.add('gtarget');
      return;
    }
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 4) return;
    if (!drag.moved) { try { box.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ } }   // capture only once it is a drag, so a plain click still reaches the bar
    drag.moved = true;
    if (drag.kind === 'bar') {
      const delta = Math.round(dx / drag.ppd), res = P.drag(S.ed.nodes[drag.id], drag.mode, delta);
      if (res) drag.delta = delta;
      const r2 = P.drag(S.ed.nodes[drag.id], drag.mode, drag.delta), d = drag.delta * drag.ppd;
      const x = drag.mode === 'right' ? drag.bx : drag.bx + d, w = drag.mode === 'move' ? drag.bw : drag.mode === 'left' ? drag.bw - d : drag.bw + d;
      ghost(x, drag.by, w, drag.bh, 'bar');
      tip(r2 ? fmtRange(r2) : '', e.clientX, e.clientY);
    } else if (drag.kind === 'marker') {
      drag.delta = Math.round(dx / drag.ppd);
      drag.el.setAttribute('transform', `translate(${drag.delta * drag.ppd},0)`);
      tip(OTT.fmtDate(M.addDays(drag.date, drag.delta)), e.clientX, e.clientY);
    } else if (drag.kind === 'draw') {
      drag.d1 = dayAtX(e.clientX);
      const a = Math.min(drag.d0, drag.d1), b = Math.max(drag.d0, drag.d1);
      ghost(g.x0 + a * g.ppd, drag.y + 6, (b - a + 1) * g.ppd, drag.h - 12, 'draw');
      tip(OTT.fmtRange(P.dateAt(g.range, a), P.dateAt(g.range, b)), e.clientX, e.clientY);
    }
  });
  document.addEventListener('keydown', (e) => { if (drag && S.view === 'gantt' && e.key === 'Escape') { e.stopPropagation(); endDrag(e, true); } }, true);
  document.addEventListener('pointerup', (e) => { if (drag && !box.contains(e.target)) endDrag(e, true); });   // released outside the chart before it became a drag
  const endDrag = (e, cancel) => {
    if (!drag) return;
    const d = drag; drag = null;
    document.querySelectorAll('#gantt .gtarget').forEach(x => x.classList.remove('gtarget'));
    if (d.kind === 'link') {
      const t = document.elementFromPoint(e.clientX, e.clientY), tr = t && t.closest && t.closest('.gb[data-id], .gm[data-id], .gl[data-id], .grow[data-id], .gcell[data-id]');
      clearGhost();
      if (!cancel && tr && tr.dataset.id !== d.id) link(d.id, tr.dataset.id, true); else OTT.render();
      return;
    }
    if (!d.moved) return;
    justDragged = true; setTimeout(() => { justDragged = false; }, 0);
    clearGhost();
    if (cancel) return OTT.render();
    if (d.kind === 'bar') {
      const res = d.delta ? P.drag(S.ed.nodes[d.id], d.mode, d.delta) : null;
      if (res) applyDates(d.id, res, d.mode === 'move' ? 'Move dates' : d.mode === 'left' ? 'Change start' : 'Change end'); else OTT.render();
    } else if (d.kind === 'marker') {
      if (d.delta) C.setStep(d.id, d.step, { date: M.addDays(d.date, d.delta) }, 'Move milestone'); else OTT.render();
    } else if (d.kind === 'draw') {
      const g = last.out.geom, a = Math.min(d.d0, d.d1), b = Math.max(d.d0, d.d1);
      setDates(d.id, P.dateAt(g.range, a), P.dateAt(g.range, b), 'Set dates');
    }
  };
  box.addEventListener('pointerup', (e) => endDrag(e, false));
  box.addEventListener('pointercancel', (e) => endDrag(e, true));

  // ---------- clicks ----------
  box.addEventListener('click', (e) => {
    flush();   // a card closed by this click is written before what the click does
    if (card && card.el.contains(e.target)) return cardClick(e);
    if (justDragged) return;
    const g = e.target.closest('[data-g]');
    if (g && g.tagName !== 'SELECT' && g.tagName !== 'INPUT') {
      const k = g.dataset.g, v = g.dataset.k;
      if (k === 'type') { setUi('Type', v); scrollX = null; scrollY = 0; selDep = null; }
      else if (k === 'zoom') { setUi('Zoom', v); scrollX = null; }
      else if (k === 'today') scrollX = null;
      else if (k === 'unlink') { if (selDep) { const s = selDep; selDep = null; link(s.from, s.to, false); } return; }
      else if (k === 'export') return exportDialog();
      else if (k === 'addblock') return addBlock();
      else if (k === 'setup') return setupDialog();
      else if (k === 'addtask') return addTask();
      else if (k === 'addms' || k === 'adddl') return addMarker(k === 'addms' ? 'milestone' : 'deliverable', S.sel);
      else if (k === 'edit') return editSelected();
      return render();
    }
    const lane = e.target.closest('.gadd');   // "+ Add task" / "+ Add work package" lines
    if (lane) { if (e.detail > 1) return; return lane.dataset.add === 'task' ? addTasks(lane.dataset.parent, 1) : addBlock(null); }
    const fold = e.target.closest('[data-fold]');
    if (fold) { const id = fold.dataset.fold; if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id); return render(); }
    const dep = e.target.closest('.gdep');
    if (dep) { selDep = { from: dep.dataset.from, to: dep.dataset.to }; box.focus({ preventScroll: true }); return render(); }
    const t = e.target.closest('[data-id]');
    if (selDep) { selDep = null; if (!t) return render(); }
    if (!t) return;
    C.select(t.dataset.id);
    const mk = e.target.closest('[data-step]');   // a milestone or deliverable: open it (a drag moves it instead)
    if (mk) openCard({ kind: 'marker', id: mk.dataset.id, step: mk.dataset.step });
  });
  /** Open the card of the selected row (when it is on the chart). */
  function editSelected() {
    const pid = current();
    if (!last || !inProject(S.sel, pid) || !last.sch.rows.some(r => r.id === S.sel)) return OTT.toast('Select a row of the chart first (click it).', 'info');
    openCard({ kind: 'row', id: S.sel });
  }
  box.addEventListener('dblclick', (e) => {
    if (!last || (card && card.el.contains(e.target))) return;
    if (e.target.closest('[data-step], .gdep, [data-fold], [data-port]')) return;
    const item = e.target.closest('.gb[data-id], .gl[data-id], .gcell[data-id]');
    if (item) { C.select(item.dataset.id); return openCard({ kind: 'row', id: item.dataset.id }); }   // a bar or a label: name and dates
    const row = e.target.closest('.grow[data-id]');
    if (!row || last.out.geom.type !== 'gantt') return;
    const g = last.out.geom, date = P.dateAt(g.range, dayAtX(e.clientX));   // empty space in a row: a milestone there (Shift: a deliverable)
    C.select(row.dataset.id);
    addMarker(e.shiftKey ? 'deliverable' : 'milestone', row.dataset.id, date);
  });
  box.addEventListener('change', (e) => {
    const t = e.target, k = t.dataset.g;
    if (card && card.el.contains(t)) return;
    if (k === 'project') { setUi('Project', t.value); scrollX = null; t.blur(); C.select(t.value); }
    else if (k === 'style') { setUi('Style', t.value); t.blur(); render(); }
    else if (k === 'deps') { setUi('Deps', t.checked); render(); }
    else if (k === 'compact') { setUi('Compact', t.checked); render(); }
    else if (k === 'monthno') { setUi('MonthNo', t.checked ? 'project' : 'calendar'); render(); }
  });
  box.addEventListener('keydown', (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || (card && card.el.contains(e.target))) return;
    if (e.target.closest('.gtop, .gempty') && ['Enter', ' ', 'Tab'].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.stopPropagation(); return; }   // a toolbar button: Enter/Space press it, Tab moves on (never the app's add-task keys)
    const shown = last && last.sch.rows.some(r => r.id === S.sel);
    if (!shown && !selDep && ['Delete', 'Backspace', 'Enter', 'Tab', 'Insert', 'F2', ' '].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); return; }   // the selected item is not on this chart: do not delete or add things the user cannot see
    if (!selDep && shown && !e.ctrlKey && !e.metaKey && !e.altKey) {   // the chart's own keys for the selected row
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); e.stopPropagation(); return editSelected(); }
      if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Insert') { e.preventDefault(); e.stopPropagation(); return addTasks(S.sel, 1); }   // inside the selected row (a task in a block, a subtask under a task), as in the map
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selDep && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); e.stopPropagation(); const s = selDep; selDep = null; link(s.from, s.to, false); return; }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {   // here Alt+arrows move dates; never let them fall through to indent / outdent
      e.preventDefault(); e.stopPropagation();
      const n = S.ed.nodes[S.sel], k = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 7 : 1);
      const inShown = n && last && last.sch.rows.some(r => r.id === S.sel && !r.rolled);
      const res = inShown && (!n.kind || M.isProject(n)) ? P.drag(n, 'move', k) : null;
      if (res) applyDates(S.sel, res, 'Move dates');
    }
  }, true);

  // ---------- export ----------
  const safeName = () => (OTT.title(S.ed.nodes[current()]) + ' - ' + (CH.TYPES.find(t => t.id === ui('Type', 'gantt')) || {}).name).replace(/[\\/:*?"<>|]/g, '-');
  function exportSvg(o) {
    const pid = current(), sch = schedule(pid), type = ui('Type', 'gantt');
    const fitW = (type === 'gantt' || type === 'swimlane') ? o.width : 0;
    return CH.render(sch, opts({ interactive: false, frame: o.frame, fitWidth: fitW, zoom: 'month', sel: null, selDep: null, collapsed, project: S.ed.nodes[pid].project }));
  }
  function toCanvas(out, scale) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas'), k = Math.min(scale, 12000 / Math.max(out.width, out.height));
        cv.width = Math.round(out.width * k); cv.height = Math.round(out.height * k);
        const cx = cv.getContext('2d'); cx.scale(k, k); cx.drawImage(img, 0, 0, out.width, out.height);
        res(cv);
      };
      img.onerror = () => rej(new Error('The picture could not be made'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out.svg);
    });
  }
  function exportDialog() {
    if (!last || !last.sch.range) return OTT.toast('Nothing to export yet — the project has no dates.', 'warn');
    const type = ui('Type', 'gantt'), fits = type === 'gantt' || type === 'swimlane';
    const dlg = OTT.dialogs.open(`<header><h2>Export chart</h2><p>${E((CH.TYPES.find(t => t.id === type) || {}).name)} · ${E(CH.STYLES[ui('Style', 'dtu')].name)} style</p><button class="dx" data-close>${ICON('x')}</button></header>
      <div class="dbody">
        <div class="irow"><label>Format</label><div class="gfmt">
          <label class="ctg"><input type="radio" name="gfmt" value="png" checked> PNG image</label>
          <label class="ctg"><input type="radio" name="gfmt" value="svg"> SVG (editable)</label>
          <label class="ctg"><input type="radio" name="gfmt" value="pdf"> PDF page</label>
          <label class="ctg"><input type="radio" name="gfmt" value="copy"> Copy image</label></div></div>
        ${fits ? `<div class="irow"><label>Width</label><select id="gw"><option value="1400">Slide (1400 px)</option><option value="2000" selected>Wide (2000 px)</option><option value="3000">Poster (3000 px)</option></select></div>` : ''}
        <div class="irow" id="gpaper" hidden><label>Paper</label><label class="ctg"><input type="radio" name="gpap" value="A4" checked> A4</label><label class="ctg"><input type="radio" name="gpap" value="A3"> A3</label></div>
        <div class="irow"><label></label><label class="ctg"><input type="checkbox" id="gframe" checked> Add title, dates and legend</label></div>
        <p class="hint">Exactly what you see, in the chosen style, fitted to the width. Rows you folded stay folded. PDF opens when done.</p>
      </div><footer><button data-close>Cancel</button><button class="primary" id="gok">Export</button></footer>`, 'small');
    const fmtOf = () => ($('input[name="gfmt"]:checked', dlg) || {}).value;
    dlg.addEventListener('change', () => { $('#gpaper', dlg).hidden = fmtOf() !== 'pdf'; });
    $('#gok', dlg).onclick = async () => {
      const f = fmtOf(), o = { frame: $('#gframe', dlg).checked, width: fits ? +$('#gw', dlg).value : 0 };
      const paper = ($('input[name="gpap"]:checked', dlg) || {}).value || 'A4', name = safeName();
      OTT.dialogs.close();
      try { await doExport(f, o, paper, name); } catch (err) { OTT.toast('Export failed: ' + err.message, 'error', 5000); }
    };
  }
  async function doExport(f, o, paper, name) {
    const out = exportSvg(o);
    if (!out) return OTT.toast('Nothing to export yet — the project has no dates.', 'warn');
    if (f === 'svg') {
      const r = await ott.saveFileAs(name + '.svg', '<?xml version="1.0" encoding="UTF-8"?>\n' + out.svg);
      return OTT.toast(r && r.ok ? 'Saved ' + r.file : r && r.canceled ? 'Not saved' : 'Could not save: ' + ((r && r.error) || '?'), r && r.ok ? '' : 'warn', 4500);
    }
    if (f === 'pdf') {
      const html = `<!doctype html><meta charset="utf-8"><style>@page{size:${paper} landscape;margin:8mm}html,body{margin:0}svg{width:100%;height:auto;display:block}</style>${out.svg}`;
      const r = await ott.calendarPdf(html, { size: paper, name: name + ' ' + paper + '.pdf' });
      return OTT.toast(r && r.ok ? 'PDF saved and opened' : 'PDF failed: ' + ((r && r.error) || '?'), r && r.ok ? '' : 'error', 5000);
    }
    const cv = await toCanvas(out, 2);
    if (f === 'copy') {
      const r = await ott.clipImage(cv.toDataURL('image/png'));
      return OTT.toast(r && r.ok ? 'Chart copied — paste it into a slide or mail' : 'Could not copy: ' + ((r && r.error) || '?'), r && r.ok ? '' : 'warn', 4000);
    }
    const r = await ott.saveFileAs(name + '.png', cv.toDataURL('image/png').split(',')[1], { base64: true });
    OTT.toast(r && r.ok ? 'Saved ' + r.file : r && r.canceled ? 'Not saved' : 'Could not save: ' + ((r && r.error) || '?'), r && r.ok ? '' : 'warn', 4500);
  }

  function navigate(key) {
    const ids = [...new Set($$('.gl[data-id]', box).map(c => c.dataset.id))];
    if (!ids.length) return;
    const i = ids.indexOf(S.sel);
    if (key === 'ArrowDown') C.select(ids[Math.min(ids.length - 1, i + 1)]);
    else if (key === 'ArrowUp') C.select(ids[Math.max(0, i - 1)]);
  }
  const scrollTo = () => {};
  /** Called when another view shows: an open card is saved when it can be, else dropped. */
  const hideCard = () => { if (card && !saveCard({ quiet: true, later: true })) closeCard(true); };   // called while the app renders: write afterwards
  OTT.views.gantt = { render, navigate, scrollTo, exportSvg, doExport, hideCard };
})();
