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
      <span class="gsep"></span><button class="gbtn" data-g="addblock" title="Add a ${E(blockDef(pid).name.toLowerCase())} to the project (what the first level is called: open the project row)">+ ${E(blockDef(pid).short)}</button><button class="gbtn" data-g="addtask" title="Add a task in the selected ${E(blockDef(pid).name.toLowerCase())} (Tab)">+ Task</button><button class="gbtn" data-g="addms" title="Add a milestone to the selected row">◆ Milestone</button><button class="gbtn" data-g="adddl" title="Add a deliverable to the selected row">▣ Deliverable</button><button class="gbtn" data-g="edit" title="Name and dates of the selected row (Enter, or double-click it)">Edit…</button>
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
    if (!sch.range) { paint(head, '<div class="gempty">This project has no dates yet. Set its start and end (double-click the project, or in the details), or add a task.</div>'); last = { sch, out: { geom: {} }, pid }; return; }
    const out = CH.render(sch, opts({ project: S.ed.nodes[pid].project }));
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
  const blocksOf = (pid) => S.ed.nodes[pid].children.filter(shownKid);
  /** The block (first-level child of project `pid`) that holds `id`, or null (the project itself, or outside it). */
  function blockOf(id, pid) {
    let n = S.ed.nodes[id];
    while (n && n.parent && n.parent !== pid) n = S.ed.nodes[n.parent];
    return n && n.parent === pid ? n.id : null;
  }
  /** The number a block goes by: the one in its title ("WP3 Fabrication" → 3), else its place in the project. */
  function blockNo(bid, pid) {
    const m = /(\d+)/.exec((S.ed.nodes[bid] || {}).title || '');
    return m ? +m[1] : blocksOf(pid).indexOf(bid) + 1;
  }
  const inProject = (id, pid) => !!id && !!S.ed.nodes[id] && (id === pid || M.isAncestor(S.ed, pid, id));
  const clampTo = (iso, lo, hi) => (lo && iso < lo ? lo : hi && iso > hi ? hi : iso);

  function addBlock() {
    const pid = current(); if (!pid) return;
    const def = blockDef(pid), list = blocksOf(pid);
    const nums = list.map(b => +((/(\d+)/.exec(S.ed.nodes[b].title || '') || [])[1] || 0));
    const k = Math.max(list.length, ...nums) + 1, after = blockOf(S.sel, pid);
    let newId;
    OTT.tx('Add ' + def.name.toLowerCase(), (c) => {
      const par = c.touch(pid);
      const n = M.newNode({ parent: pid, kind: 'group', title: def.title(k) });
      c.add(n);
      let i = after ? par.children.indexOf(after) + 1 : 0;
      if (!after) while (i < par.children.length && S.ed.nodes[par.children[i]] && S.ed.nodes[par.children[i]].kind === 'group') i++;   // after the other blocks, before loose tasks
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
    const pid = current(); if (!pid) return;
    const sel = into || S.sel, list = blocksOf(pid);
    let parent, after = null;
    if (inProject(sel, pid) && sel !== pid) {
      const b = blockOf(sel, pid);
      if (sel === b) parent = b; else { parent = S.ed.nodes[sel].parent; after = sel; }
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
    const b = blockOf(parent, pid) || null, k = b ? blockNo(b, pid) : 0, i = sibs.length + 1;
    const title = k ? blockDef(pid).task(k, i) : 'Task ' + i;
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
      if (m.type !== type || (k && blockOf(r.id, pid) !== b)) continue;
      count++;
      const mm = m.ref && m.ref.startsWith(pre) ? /^(\d+)$/.exec(m.ref.slice(pre.length)) : null;
      if (mm) top = Math.max(top, +mm[1]);
    }
    return pre + (Math.max(count, top) + 1);
  }
  /** Add a milestone or deliverable to a row (by default at its end, or today inside the project) and open it. */
  function addMarker(type, rowId, date) {
    const pid = current(); if (!pid) return;
    const id = inProject(rowId, pid) ? rowId : pid;
    const r = last && last.sch.rows.find(x => x.id === id), p = S.ed.nodes[pid].project || {};
    if (!date) date = id !== pid && r && r.end ? r.end : clampTo(M.todayStr(), M.isDate(p.start) ? p.start : null, M.isDate(p.end) ? p.end : null);
    const before = new Set(((S.ed.nodes[id] || {}).timeline || []).map(s => s.id));
    C.addSteps(id, [{ title: type === 'milestone' ? 'Milestone' : 'Deliverable', date, type, ref: nextRef(type, id) }]);
    const st = ((S.ed.nodes[id] || {}).timeline || []).find(s => !before.has(s.id));
    if (st) openCard({ kind: 'marker', id, step: st.id, fresh: true });
  }

  // ---------- the edit card: name and dates of a row, or a milestone / deliverable ----------
  let card = null;                         // { kind: 'row'|'marker', id, step?, el }
  const dfield = (f, iso, ph) => `<span class="dfield"><input class="dtext" data-ge="${f}" value="${iso ? OTT.dmy(iso) : ''}" placeholder="${ph || 'DD/MM/YY'}" spellcheck="false"><button class="dpick" type="button" tabindex="-1" title="Pick from calendar">${ICON('cal')}</button><input type="date" class="dhidden" tabindex="-1" value="${iso || ''}"></span>`;
  /** A typed date ("12/3/27", "1 Dec", "+14" from `base`): ISO, '' when empty, or null when it is not a date. */
  function readDate(el, base) {
    const v = el.value.trim();
    if (!v) return '';
    const r = M.parseStep(v, { deadline: base || M.todayStr(), today: base || M.todayStr() });
    return r.date && !r.title ? r.date : null;
  }
  function rowKindName(id, pid) {
    if (id === pid) return 'Project';
    return blockOf(id, pid) === id ? blockDef(pid).name : 'Task';
  }
  function openCard(spec) {
    closeCard(true);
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
      const isP = spec.id === pid, isBlock = !isP && blockOf(spec.id, pid) === spec.id;
      const own = P.ownDates(n), s = own && !own.point ? own.start : '', e = own ? own.end : '';
      const def = blockDef(pid), kname = rowKindName(spec.id, pid);
      const blockSel = isP ? `<div class="gef"><label>Blocks</label><select data-ge="blocks" title="What the first level of this project is called">${Object.keys(BLOCKS).map(k => `<option value="${k}" ${k === blockKey(pid) ? 'selected' : ''}>${BLOCKS[k].name}s</option>`).join('')}</select></div>` : '';
      const hint = isP ? 'The project’s own start and end.' : n.kind === 'group' ? 'Leave the dates empty to span its tasks.' : 'Only an end: a deadline. Both: a period. Type “+30” in End for 30 days after the start.';
      const adds = (isP || isBlock ? `<button class="gbtn" data-ge="addtask" title="Add a task inside">+ Task</button>` : '') + (isP ? `<button class="gbtn" data-ge="addblock">+ ${E(def.short)}</button>` : '')
        + `<button class="gbtn" data-ge="addms" title="Add a milestone here">◆ Milestone</button><button class="gbtn" data-ge="adddl" title="Add a deliverable here">▣ Deliverable</button>`;
      h = `<div class="gehead"><b>${E(kname)}</b><button class="dx" data-ge="close" title="Close (Esc)">${ICON('x')}</button></div>
        <div class="gef"><label>Name</label><input data-ge="title" value="${E(n.title || '')}" placeholder="${E(kname)} name" spellcheck="true"></div>
        <div class="gef"><label>Start</label>${dfield('start', s, n.kind === 'group' && !isP ? 'from tasks' : 'DD/MM/YY')}<span class="dto">to</span>${dfield('end', e, n.kind === 'group' && !isP ? 'from tasks' : 'end')}</div>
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
  /** Save the card. Returns false (and says why) when something typed is not right; the card then stays open. */
  function saveCard() {
    if (!card) return true;
    const el = card.el, n = S.ed.nodes[card.id], pid = card.pid;
    if (!n) { closeCard(); return true; }
    const val = (k) => { const x = $(`[data-ge="${k}"]`, el); return x ? x : null; };
    const title = val('title').value.trim();
    if (card.kind === 'marker') {
      const st = (n.timeline || []).find(s => s.id === card.step);
      if (!st) { closeCard(); return true; }
      const date = readDate(val('date'));
      if (!date) { OTT.toast(date === '' ? 'A ' + val('type').value + ' needs a date.' : 'That is not a date — use DD/MM/YY (or 1 Dec, +7, fri…)', 'warn', 4000); val('date').focus(); return false; }
      const patch = { title, ref: val('ref').value.trim(), type: val('type').value, date, done: val('done').checked };
      if (patch.done && !st.done && st.todos && st.todos.length) patch.todos = st.todos.map(t => Object.assign({}, t, { done: true }));
      const same = patch.title === (st.title || '') && patch.ref === (st.ref || '') && patch.type === st.type && patch.date === st.date && patch.done === !!st.done;
      const sid = card.step, id = card.id;
      closeCard();
      if (!same) C.setStep(id, sid, patch, 'Edit ' + patch.type + (title ? ' “' + title + '”' : ''));
      return true;
    }
    let s = readDate(val('start')), e;
    if (s === null) { OTT.toast('The start is not a date — use DD/MM/YY (or 1 Dec, +7, fri…)', 'warn', 4000); val('start').focus(); return false; }
    e = readDate(val('end'), s || undefined);
    if (e === null) { OTT.toast('The end is not a date — use DD/MM/YY, or +30 for 30 days after the start', 'warn', 4000); val('end').focus(); return false; }
    if (s && e && e < s) { OTT.toast('The end must not be before the start.', 'warn'); val('end').focus(); return false; }
    if (!title && !n.title) { OTT.toast('Give it a name.', 'warn'); val('title').focus(); return false; }
    const isP = card.id === pid, bsel = val('blocks'), blocks = bsel ? bsel.value : null, id = card.id;
    const own = P.ownDates(n) || {};
    const changed = (title && title !== n.title)
      || (isP ? ((s || '') !== (n.project.start || '') || (e || '') !== (n.project.end || '') || (blocks && blocks !== blockKey(pid)))
        : (s || '') !== (own.point ? '' : own.start || '') || (e || '') !== (own.end || ''));
    closeCard();
    if (!changed) return true;
    OTT.tx('Edit “' + (title || n.title) + '”', (c) => {
      const x = c.touch(id);
      if (title) x.title = title;
      if (isP) {
        const p = Object.assign({}, x.project);
        if (s) p.start = s; else delete p.start;
        if (e) p.end = e; else delete p.end;
        if (blocks) { if (blocks === 'wp') delete p.blocks; else p.blocks = blocks; }
        x.project = p;
      } else if (s && e && e > s) { x.deadline = s; x.end = e; }
      else if (s || e) { x.deadline = e || s; delete x.end; }
      else { delete x.deadline; delete x.end; }
    });
    return true;
  }
  function removeFromCard() {
    if (!card) return;
    const c = card;
    closeCard();
    if (c.kind === 'marker') C.removeStep(c.id, c.step); else C.remove(c.id);
  }
  box.addEventListener('keydown', (e) => {
    if (!card || !card.el.contains(e.target)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCard(); return; }
    if (e.key === 'Enter' && !e.target.closest('button') && e.target.tagName !== 'SELECT') { e.preventDefault(); e.stopPropagation(); saveCard(); return; }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();   // typing in the card never reaches the chart's keys; Ctrl+S and the like still reach the app
  });
  // a click outside the card saves it (as leaving a field does in the details)
  document.addEventListener('pointerdown', (e) => {
    if (!card || card.el.contains(e.target)) return;
    if (!saveCard()) { e.preventDefault(); e.stopPropagation(); }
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
      else if (k === 'addtask') return addTask();
      else if (k === 'addms' || k === 'adddl') return addMarker(k === 'addms' ? 'milestone' : 'deliverable', S.sel);
      else if (k === 'edit') return editSelected();
      return render();
    }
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
    const shown = last && last.sch.rows.some(r => r.id === S.sel);
    if (!shown && !selDep && ['Delete', 'Backspace', 'Enter', 'Tab', 'Insert', 'F2', ' '].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); return; }   // the selected item is not on this chart: do not delete or add things the user cannot see
    if (!selDep && shown && !e.ctrlKey && !e.metaKey && !e.altKey) {   // the chart's own keys for the selected row
      if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); e.stopPropagation(); return editSelected(); }
      if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Insert') { e.preventDefault(); e.stopPropagation(); return addTask(); }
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
  OTT.views.gantt = { render, navigate, scrollTo, exportSvg, doExport };
})();
