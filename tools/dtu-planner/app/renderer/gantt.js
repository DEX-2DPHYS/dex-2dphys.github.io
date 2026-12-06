/* DTU Planner — Gantt view of one project. Rows and bars come from shared/project.js (schedule); this file draws them
   and handles selecting. Dates are never invented here: a row shows the dates its node carries (or its tasks' span). */
(function () {
  'use strict';
  const S = OTT.S, C = OTT.cmd;
  const P = OTTProject;
  const box = $('#gantt');
  const LABEL_W = 270, ROW_H = 30, HEAD_H = 46;
  const ZOOMS = [{ k: 'week', ppd: 12, name: 'Weeks' }, { k: 'month', ppd: 4, name: 'Months' }, { k: 'year', ppd: 1.3, name: 'Years' }];
  let scrollX = null;            // horizontal scroll of the chart (kept while the view is redrawn)
  const collapsed = new Set();   // rows folded in this session

  OTT.registerView({ id: 'gantt', icon: 'gantt', label: 'Gantt', title: 'Gantt chart of one project', el: '#gantt', typeToEdit: false });

  const projects = () => [...Object.values(S.ed.nodes)].filter(n => M.isProject(n));
  /** The project shown: the one picked, else the one around the selection, else the first. */
  function current() {
    const all = projects();
    if (!all.length) return null;
    const picked = S.ui.ganttProject && S.ed.nodes[S.ui.ganttProject] && M.isProject(S.ed.nodes[S.ui.ganttProject]) ? S.ui.ganttProject : null;
    if (picked) return picked;
    const d = S.der.get(S.sel) || {};
    return d.isProject ? S.sel : d.inProject || all[0].id;
  }
  const zoom = () => ZOOMS.find(z => z.k === S.ui.ganttZoom) || ZOOMS[1];

  function monthHeader(range, ppd) {
    let s = '';
    const [y0, m0] = range.start.split('-').map(Number);
    for (let y = y0, m = m0; ; m++) {
      if (m > 12) { m = 1; y++; }
      const a = y + '-' + String(m).padStart(2, '0') + '-01';
      if (a > range.end) break;
      const left = Math.max(0, P.dayOf(range, a)) * ppd;
      const next = m === 12 ? (y + 1) + '-01-01' : y + '-' + String(m + 1).padStart(2, '0') + '-01';
      const w = (Math.min(P.dayOf(range, next), P.dayOf(range, range.end) + 1) - Math.max(0, P.dayOf(range, a))) * ppd;
      const name = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
      s += `<div class="gm ${m === 1 ? 'yr' : ''}" style="left:${left}px;width:${w}px">${w > 26 ? E(name) : ''}${m === 1 || (a === range.start.slice(0, 8) + '01' && left === 0) ? '<b>' + y + '</b>' : ''}</div>`;
    }
    return s;
  }

  function barHtml(r, range, ppd, color) {
    if (!r.start) return '';
    const x = P.dayOf(range, r.start) * ppd;
    const cls = ['gbar', r.kind, r.done ? 'done' : '', r.slipped ? 'slipped' : '', r.late ? 'late' : '', r.rolled ? 'rolled' : '', r.point ? 'point' : ''].filter(Boolean).join(' ');
    const tip = E(r.title + ' — ' + (r.point ? OTT.fmtDate(r.end) : OTT.fmtRange(r.start, r.end)) + (r.rolled ? ' (from its tasks)' : '') + (r.slipped ? ' — ended, not done' : '') + (r.late ? ' — ends after the project' : ''));
    if (r.point) return `<div class="${cls} edit" data-id="${r.id}" data-x="${x - 6}" style="left:${x - 6}px;--c:${color}" title="${tip}"><i></i></div>`;
    const w = Math.max(6, (P.dayOf(range, r.end) - P.dayOf(range, r.start) + 1) * ppd);
    const fill = r.progress != null ? `<span class="gfill" style="width:${Math.round(r.progress * 100)}%"></span>` : '';
    const grips = r.rolled ? '' : '<b class="gh l" data-grip="left"></b><b class="gh r" data-grip="right"></b>';   // a rolled-up bar has no dates of its own to drag
    return `<div class="${cls} ${r.rolled ? '' : 'edit'}" data-id="${r.id}" data-x="${x}" style="left:${x}px;width:${w}px;--c:${color}" title="${tip}">${fill}${grips}</div>`;
  }
  function markerHtml(m, rid, range, ppd) {
    const x = P.dayOf(range, m.date) * ppd;
    return `<div class="gmk ${m.type} ${m.done ? 'done' : ''} ${m.late ? 'late' : ''}" data-id="${rid}" style="left:${x - 7}px" title="${E((m.ref ? m.ref + ' · ' : '') + m.title + ' — ' + OTT.fmtDate(m.date))}">${m.type === 'milestone' ? '◆' : '▣'}${m.ref ? '<span>' + E(m.ref) + '</span>' : ''}</div>`;
  }

  function render() {
    const pid = current();
    if (!pid) { box.innerHTML = '<div class="gempty"><b>No project yet.</b><br>Select a task or subcategory and choose <i>Make project</i> (right-click, or in the details).</div>'; return; }
    const sch = P.schedule(S.ed, S.der, pid, M.todayStr());
    const z = zoom();
    const opts = projects().map(n => `<option value="${n.id}" ${n.id === pid ? 'selected' : ''}>${E(OTT.title(n))}</option>`).join('');
    const bar = `<div class="gtop"><select data-g="project" title="Project shown">${opts}</select>${ZOOMS.map(x => `<button class="chip ${x === z ? 'on' : ''}" data-g="zoom" data-k="${x.k}">${x.name}</button>`).join('')}<span class="hint">${E(M.projectLabel(S.der.get(pid)) || '')}</span><span class="grow"></span><button class="mini txt" data-g="today" title="Scroll to today">Today</button></div>`;
    if (!sch.range) { box.innerHTML = bar + '<div class="gempty">This project has no dates yet. Set its start and end in the details, or give tasks inside it a date.</div>'; return; }
    const range = { start: M.addDays(sch.range.start, -7), end: M.addDays(sch.range.end, 14) };
    const days = P.dayOf(range, range.end) + 1, W = Math.ceil(days * z.ppd);
    // rows hidden because an ancestor is folded
    const hidden = (r) => { for (let p = r.parent; p; ) { if (collapsed.has(p)) return true; const pr = sch.rows.find(x => x.id === p); p = pr ? pr.parent : null; } return false; };
    const vis = sch.rows.filter(r => !hidden(r));
    const dated = vis.filter(r => !r.undated), undated = vis.filter(r => r.undated);
    let labels = '', plot = '';
    dated.forEach((r, i) => {
      const color = OTT.catColor((S.der.get(r.id) || {}).cat);
      const fold = r.hasChildren ? `<button class="gfold" data-g="fold" data-id="${r.id}" title="Fold / unfold">${collapsed.has(r.id) ? '▸' : '▾'}</button>` : '<span class="gfold"></span>';
      labels += `<div class="glab ${r.kind} ${r.id === S.sel ? 'sel' : ''} ${r.done ? 'done' : ''}" data-id="${r.id}" style="height:${ROW_H}px;padding-left:${6 + r.depth * 16}px">${fold}<span class="gt">${E(r.title)}</span>${r.slipped ? '<i class="gtag bad">late</i>' : ''}</div>`;
      plot += `<div class="grow-line ${i % 2 ? 'alt' : ''} ${r.id === S.sel ? 'sel' : ''}" style="top:${i * ROW_H}px;height:${ROW_H}px;width:${W}px" data-id="${r.id}">${barHtml(r, range, z.ppd, color)}${r.markers.map(m => markerHtml(m, r.id, range, z.ppd)).join('')}</div>`;
    });
    const todayX = P.dayOf(range, sch.today) * z.ppd;
    const lines = `<div class="gtoday" style="left:${todayX}px;height:${dated.length * ROW_H}px"></div>`;
    const und = undated.length ? `<div class="gund"><b>No dates yet</b> — ${undated.map(r => `<a data-id="${r.id}" class="${r.id === S.sel ? 'sel' : ''}">${E(r.title)}</a>`).join('')}</div>` : '';
    box.innerHTML = bar + `<div class="gscroll"><div class="gcols" style="width:${LABEL_W + W}px"><div class="glabels" style="width:${LABEL_W}px"><div class="ghead" style="height:${HEAD_H}px">${E(sch.project.title)}</div>${labels}</div><div class="gplot" style="width:${W}px"><div class="ghead" style="height:${HEAD_H}px;width:${W}px">${monthHeader(range, z.ppd)}</div><div class="gbody" style="height:${dated.length * ROW_H}px;width:${W}px">${plot}${lines}</div></div></div></div>${und}`;
    const sc = $('.gscroll', box);
    if (scrollX != null) sc.scrollLeft = scrollX; else sc.scrollLeft = Math.max(0, todayX - 200);
    sc.addEventListener('scroll', () => { scrollX = sc.scrollLeft; });
  }

  // ---------- dragging a bar: move it, or pull one end; the dates change when the mouse is released ----------
  let drag = null, justDragged = false;
  function applyDates(id, res, label) {
    const n = S.ed.nodes[id];
    if (!n) return;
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
  box.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest('.gbar.edit');
    if (!bar || e.button !== 0) return;
    const sc = $('.gscroll', box), z = zoom();
    drag = { id: bar.dataset.id, bar, mode: e.target.dataset.grip || 'move', x0: e.clientX, ppd: z.ppd, left: parseFloat(bar.style.left), width: parseFloat(bar.style.width) || 0, delta: 0, moved: false };
    bar.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    const delta = Math.round(dx / drag.ppd), n = S.ed.nodes[drag.id];
    const res = P.drag(n, drag.mode, delta);
    drag.delta = res ? delta : drag.delta;
    const d = drag.delta * drag.ppd, b = drag.bar;
    if (drag.mode === 'move') b.style.left = (drag.left + d) + 'px';
    else if (drag.mode === 'left') { b.style.left = (drag.left + d) + 'px'; b.style.width = Math.max(6, drag.width - d) + 'px'; }
    else b.style.width = Math.max(6, drag.width + d) + 'px';
    b.classList.add('dragging');
    const r = P.drag(n, drag.mode, drag.delta);
    b.title = r ? (r.start === r.end ? OTT.fmtDate(r.end) : OTT.fmtRange(r.start, r.end)) : '';
  });
  const endDrag = (e, cancel) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) return;
    justDragged = true; setTimeout(() => { justDragged = false; }, 0);
    const res = !cancel && d.delta ? P.drag(S.ed.nodes[d.id], d.mode, d.delta) : null;
    if (res) applyDates(d.id, res, d.mode === 'move' ? 'Move dates' : d.mode === 'left' ? 'Change start' : 'Change end');
    else OTT.render();   // put the bar back
  };
  box.addEventListener('pointerup', (e) => endDrag(e, false));
  box.addEventListener('pointercancel', (e) => endDrag(e, true));
  document.addEventListener('keydown', (e) => { if (drag && e.key === 'Escape') { endDrag(e, true); } });

  box.addEventListener('click', (e) => {
    if (justDragged) return;
    const g = e.target.closest('[data-g]');
    if (g) {
      const k = g.dataset.g;
      if (k === 'zoom') { S.ui.ganttZoom = g.dataset.k; scrollX = null; OTT.saveUiSoon(); render(); }
      else if (k === 'today') { scrollX = null; render(); }
      else if (k === 'fold') { const id = g.dataset.id; if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id); render(); }
      return;
    }
    const t = e.target.closest('[data-id]');
    if (t) C.select(t.dataset.id);
  });
  box.addEventListener('change', (e) => {
    if (e.target.dataset.g === 'project') { S.ui.ganttProject = e.target.value; scrollX = null; OTT.saveUiSoon(); e.target.blur(); C.select(e.target.value); }
  });

  function navigate(key) {
    const ids = $$('.glab', box).map(c => c.dataset.id);
    if (!ids.length) return;
    const i = ids.indexOf(S.sel);
    if (key === 'ArrowDown') C.select(ids[Math.min(ids.length - 1, i + 1)]);
    else if (key === 'ArrowUp') C.select(ids[Math.max(0, i - 1)]);
  }
  const scrollTo = (id) => { const c = box.querySelector(`.glab[data-id="${CSS.escape(id)}"]`); if (c) c.scrollIntoView({ block: 'nearest' }); };
  OTT.views.gantt = { render, navigate, scrollTo };
})();
