/* DTU Planner — project charts view. The picture itself is an SVG string made by shared/chart.js (five chart types, five
   styles); this file puts it on screen, handles editing on top of it and exports it:
     drag a bar to move it, pull an end to resize, drag across an empty row to give a task its dates,
     drag from a bar's dot to another bar to link them (finish → start), double-click a row to add a milestone
     (Shift: deliverable), drag a milestone to move it, Alt+←/→ to nudge the selected task by a day (Shift: a week).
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
      <span class="hint">${E(M.projectLabel(S.der.get(pid)) || '')}</span><span class="grow"></span>
      ${selDep ? '<button class="gbtn" data-g="unlink" title="Remove the selected link (Delete)">Remove link</button>' : ''}
      <button class="gbtn" data-g="today" title="Scroll to today">Today</button><button class="gbtn pri" data-g="export" title="Save as PNG, SVG or PDF, or copy">Export…</button></div>`;
  }
  function render() {
    drag = null; clearGhost();   // a redraw (for instance after a sync) ends a drag in progress
    const prev = $('.gscroll', box);
    if (prev) { scrollX = prev.scrollLeft; scrollY = prev.scrollTop; }
    const pid = current();
    if (!pid) { box.innerHTML = '<div class="gempty"><b>No project yet.</b><br>Select a task or subcategory and choose <i>Make project</i> (right-click, or in the details).</div>'; last = null; return; }
    const sch = schedule(pid), type = ui('Type', 'gantt');
    if (selDep && !sch.deps.some(d => d.from === selDep.from && d.to === selDep.to)) selDep = null;
    const head = toolbar(pid, sch, type);
    if (!sch.range) { box.innerHTML = head + '<div class="gempty">This project has no dates yet. Set its start and end in the details, or give tasks inside it a date.</div>'; last = null; return; }
    const out = CH.render(sch, opts({ project: S.ed.nodes[pid].project }));
    last = { sch, out, pid };
    const hint = type === 'gantt' || type === 'swimlane' ? 'Drag a bar to move it · pull an end to resize · drag across an empty row to set dates · drag from a bar’s dot to another bar to link · double-click to add a milestone (Shift: deliverable)' : 'Click a row to select it.';
    box.innerHTML = head + `<div class="gscroll">${out.svg}</div><div class="ghint">${hint}</div><div class="gtip" hidden></div>`;
    const sc = $('.gscroll', box);
    sc.scrollTop = scrollY;
    sc.scrollLeft = scrollX != null ? scrollX : (out.geom.x0 != null ? Math.max(0, out.geom.x0 + P.dayOf(out.geom.range, sch.today) * out.geom.ppd - 240) : 0);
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
    if (justDragged) return;
    const g = e.target.closest('[data-g]');
    if (g && g.tagName !== 'SELECT' && g.tagName !== 'INPUT') {
      const k = g.dataset.g, v = g.dataset.k;
      if (k === 'type') { setUi('Type', v); scrollX = null; scrollY = 0; selDep = null; }
      else if (k === 'zoom') { setUi('Zoom', v); scrollX = null; }
      else if (k === 'today') scrollX = null;
      else if (k === 'unlink') { if (selDep) { const s = selDep; selDep = null; link(s.from, s.to, false); } return; }
      else if (k === 'export') return exportDialog();
      return render();
    }
    const fold = e.target.closest('[data-fold]');
    if (fold) { const id = fold.dataset.fold; if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id); return render(); }
    const dep = e.target.closest('.gdep');
    if (dep) { selDep = { from: dep.dataset.from, to: dep.dataset.to }; box.focus({ preventScroll: true }); return render(); }
    const t = e.target.closest('[data-id]');
    if (selDep) { selDep = null; if (!t) return render(); }
    if (t) C.select(t.dataset.id);
  });
  box.addEventListener('dblclick', (e) => {
    if (!last || last.out.geom.type !== 'gantt') return;
    if (e.target.closest('.gb, .gm, .gl, .gdep')) return;
    const row = e.target.closest('.grow[data-id]');
    if (!row) return;
    const g = last.out.geom, date = P.dateAt(g.range, dayAtX(e.clientX));
    C.addSteps(row.dataset.id, [{ title: e.shiftKey ? 'Deliverable' : 'Milestone', date, type: e.shiftKey ? 'deliverable' : 'milestone' }]);
  });
  box.addEventListener('change', (e) => {
    const t = e.target, k = t.dataset.g;
    if (k === 'project') { setUi('Project', t.value); scrollX = null; t.blur(); C.select(t.value); }
    else if (k === 'style') { setUi('Style', t.value); t.blur(); render(); }
    else if (k === 'deps') { setUi('Deps', t.checked); render(); }
    else if (k === 'compact') { setUi('Compact', t.checked); render(); }
    else if (k === 'monthno') { setUi('MonthNo', t.checked ? 'project' : 'calendar'); render(); }
  });
  box.addEventListener('keydown', (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const shown = last && last.sch.rows.some(r => r.id === S.sel);
    if (!shown && !selDep && ['Delete', 'Backspace', 'Enter', 'Tab', 'Insert', 'F2', ' '].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); return; }   // the selected item is not on this chart: do not delete or add things the user cannot see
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
    if (!last) return;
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
