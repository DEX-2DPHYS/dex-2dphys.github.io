/* DTU Planner — project charts as SVG text. Pure functions: a schedule (shared/project.js) + options in, one SVG string out.
   The Gantt view shows the string and adds dragging on top; the export (SVG / PNG / PDF / clipboard) uses the very same string,
   so what you see is what you export. No DOM, no CSS variables: every colour is written into the SVG.
   Types: gantt · swimlane · milestones · grid (month grid) · list.  Styles: dtu · ocean · pastel · mono · dark. */
(function (root) {
  'use strict';
  const M = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : root.OTTModel;
  const P = (typeof module !== 'undefined' && module.exports) ? require('./project.js') : root.OTTProject;
  // control characters (pasted from Office, for instance) are not allowed in XML: an SVG holding one cannot be loaded as an image
  const esc = (s) => M.escapeHtml(String(s == null ? '' : s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, ' '));
  const FONT = 'Segoe UI, Helvetica, Arial, sans-serif';

  const TYPES = [
    { id: 'gantt', name: 'Gantt', hint: 'Classic bars on a timeline, with links' },
    { id: 'swimlane', name: 'Swimlanes', hint: 'One lane per work package, compact blocks' },
    { id: 'milestones', name: 'Milestones', hint: 'One line with milestones and deliverables' },
    { id: 'grid', name: 'Month grid', hint: 'Months as columns, as in a proposal' },
    { id: 'list', name: 'Task list', hint: 'Dates, progress and status, no bars' },
  ];
  const ZOOMS = { week: { ppd: 12, name: 'Weeks' }, month: { ppd: 4, name: 'Months' }, year: { ppd: 1.3, name: 'Years' } };

  const STYLES = {
    dtu: { name: 'DTU', bg: '#ffffff', fg: '#1d2228', muted: '#6b7480', grid: '#e6e8ec', strong: '#b9bfc7', alt: '#f6f7f9', head: '#990000', headFg: '#ffffff', accent: '#990000', bar: '#990000', bars: 'category', radius: 3, barH: 0.56, shade: 0.28, ms: '#990000', dl: '#2f6d9a', bad: '#d32f2f', today: '#d32f2f', arrow: '#5a626c', lanes: ['#990000', '#2f6d9a', '#e83f48', '#79238e', '#008835', '#f68d2e'], summary: 'bracket' },
    ocean: { name: 'Ocean', bg: '#ffffff', fg: '#16324a', muted: '#6a8296', grid: '#e4edf3', strong: '#b8cddb', alt: '#f4f8fb', head: '#0f4c75', headFg: '#ffffff', accent: '#1b8fd1', bar: '#1b8fd1', bars: 'lanes', radius: 8, barH: 0.6, shade: 0.22, ms: '#0f4c75', dl: '#f29b1f', bad: '#e0483f', today: '#e0483f', arrow: '#4a6a85', lanes: ['#1b8fd1', '#13a89e', '#5b6ee1', '#f29b1f', '#7c4dbb', '#37a35c'], summary: 'bar' },
    pastel: { name: 'Pastel', bg: '#fffdf9', fg: '#3b3a48', muted: '#8d8a9b', grid: '#f0ecf2', strong: '#d8d2e0', alt: '#faf7fc', head: '#ece6f5', headFg: '#3b3a48', accent: '#9b7fd4', bar: '#9b7fd4', bars: 'lanes', radius: 10, barH: 0.62, shade: 0.5, ms: '#d96a8c', dl: '#4fa3a5', bad: '#e0556a', today: '#e0556a', arrow: '#8d8a9b', lanes: ['#a18ad8', '#f2a1b8', '#7fc4c6', '#f6c177', '#93c58a', '#8fb2e8'], summary: 'bar', noGrid: true },
    mono: { name: 'Black & white', bg: '#ffffff', fg: '#000000', muted: '#555555', grid: '#dddddd', strong: '#888888', alt: '#f3f3f3', head: '#000000', headFg: '#ffffff', accent: '#000000', bar: '#333333', bars: 'single', radius: 0, barH: 0.5, shade: 0.12, ms: '#000000', dl: '#000000', bad: '#000000', today: '#000000', arrow: '#000000', lanes: ['#333333'], summary: 'bracket', pattern: true },
    dark: { name: 'Dark', bg: '#161b22', fg: '#e6edf3', muted: '#8b96a3', grid: '#262d36', strong: '#3d4650', alt: '#1b222a', head: '#232b35', headFg: '#e6edf3', accent: '#58a6ff', bar: '#58a6ff', bars: 'category', radius: 4, barH: 0.56, shade: 0.3, ms: '#f0c040', dl: '#3fb9a8', bad: '#ff6b6b', today: '#ff6b6b', arrow: '#9aa5b1', lanes: ['#58a6ff', '#3fb9a8', '#f0c040', '#bc8cff', '#ff9e64', '#7ee787'], summary: 'bar' },
  };

  // ---------- small helpers ----------
  const tw = (s, fs, bold) => String(s).length * fs * (bold ? 0.6 : 0.54);                       // text width estimate (no DOM)
  const fit = (s, w, fs, bold) => { s = String(s); if (tw(s, fs, bold) <= w) return s; const n = Math.floor(w / (fs * (bold ? 0.6 : 0.54))) - 1; return n <= 1 ? '' : s.slice(0, n) + '…'; };
  const f1 = (x) => Math.round(x * 10) / 10;
  const fmt = (iso, long) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short', year: '2-digit' }); };
  const monthName = (y, m) => new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
  const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const lastDay = (y, m) => new Date(y, m, 0).getDate();
  const text = (x, y, s, fs, fill, o) => { o = o || {}; return `<text x="${f1(x)}" y="${f1(y)}" font-size="${fs}" fill="${fill}"${o.bold ? ' font-weight="600"' : ''}${o.anchor ? ' text-anchor="' + o.anchor + '"' : ''}${o.opacity ? ' opacity="' + o.opacity + '"' : ''}${o.cls ? ' class="' + o.cls + '"' : ''}>${esc(s)}</text>`; };
  const rect = (x, y, w, h, fill, o) => { o = o || {}; return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(Math.max(0, w))}" height="${f1(h)}"${o.rx ? ' rx="' + o.rx + '"' : ''} fill="${fill}"${o.stroke ? ' stroke="' + o.stroke + '" stroke-width="' + (o.sw || 1) + '"' : ''}${o.dash ? ' stroke-dasharray="' + o.dash + '"' : ''}${o.opacity != null ? ' opacity="' + o.opacity + '"' : ''}${o.extra || ''}/>`; };
  const line = (x1, y1, x2, y2, stroke, o) => { o = o || {}; return `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${stroke}" stroke-width="${o.sw || 1}"${o.dash ? ' stroke-dasharray="' + o.dash + '"' : ''}${o.opacity != null ? ' opacity="' + o.opacity + '"' : ''}/>`; };
  const diamond = (cx, cy, r, fill, stroke) => `<path d="M${f1(cx)},${f1(cy - r)} L${f1(cx + r)},${f1(cy)} L${f1(cx)},${f1(cy + r)} L${f1(cx - r)},${f1(cy)} Z" fill="${fill}"${stroke ? ' stroke="' + stroke + '" stroke-width="1"' : ''}/>`;
  const deliv = (cx, cy, r, color, bg) => `<rect x="${f1(cx - r)}" y="${f1(cy - r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" rx="2" fill="${bg}" stroke="${color}" stroke-width="2"/><rect x="${f1(cx - r / 2)}" y="${f1(cy - r / 2)}" width="${f1(r)}" height="${f1(r)}" fill="${color}"/>`;
  const marker = (m, cx, cy, r, st) => m.type === 'milestone' ? diamond(cx, cy, r, m.late ? st.bad : st.ms, st.bg) : deliv(cx, cy, r * 0.8, m.late ? st.bad : st.dl, st.bg);

  /** Which lane (work package) a row belongs to: index of its depth-1 ancestor, project = 0. */
  function laneIndex(sch) {
    const idx = new Map(), byId = new Map(sch.rows.map(r => [r.id, r]));
    let k = 0;
    for (const r of sch.rows) { if (r.depth === 0) idx.set(r.id, 0); else if (r.depth === 1) idx.set(r.id, ++k); else idx.set(r.id, idx.get(r.parent) || 0); }
    return { of: (r) => idx.get(r.id) || 0, byId };
  }
  const colorOf = (r, st, o, lanes) => st.bars === 'category' && o.catColor ? (o.catColor(r.cat) || st.bar) : st.bars === 'lanes' ? st.lanes[(lanes.of(r)) % st.lanes.length] : st.bar;
  const visible = (rows, collapsed) => {
    const byId = new Map(rows.map(r => [r.id, r]));
    const hid = (r) => { for (let p = r.parent; p; p = (byId.get(p) || {}).parent) if (collapsed && collapsed.has(p)) return true; return false; };
    return rows.filter(r => !hid(r));
  };

  /** Calendar months covered by the range (snapped to whole months). */
  function monthsOf(range) {
    const [y0, m0] = range.start.split('-').map(Number), [y1, m1] = range.end.split('-').map(Number);
    const out = [];
    for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m++) {
      if (m > 12) { m = 1; y++; }
      if (y > y1 || (y === y1 && m > m1)) break;
      out.push({ y, m, start: iso(y, m, 1), end: iso(y, m, lastDay(y, m)), days: lastDay(y, m) });
    }
    return out;
  }
  function snap(range) {
    const [y0, m0] = range.start.split('-').map(Number), [y1, m1] = range.end.split('-').map(Number);
    return { start: iso(y0, m0, 1), end: iso(y1, m1, lastDay(y1, m1)) };
  }

  /** Header band with years and months (and week numbers when zoomed in). Returns { svg, h }. */
  function timeAxis(range, ppd, x0, y0, st, zoom, totalW) {
    const ms = monthsOf(range), weeks = zoom === 'week', yh = 18, mh = 20, wh = weeks ? 14 : 0, h = yh + mh + wh;
    let s = rect(0, y0, totalW, h, st.head);
    const dayOf = (d) => P.dayOf(range, d);
    let ys = null;
    ms.forEach((mo, i) => {
      const x = x0 + dayOf(mo.start) * ppd, w = mo.days * ppd;
      if (!ys || ys.y !== mo.y) { if (ys) s += yearCell(ys); ys = { y: mo.y, x, w: 0 }; }
      ys.w += w;
      s += line(x, y0 + yh, x, y0 + h, st.headFg, { opacity: 0.25 });
      if (w >= 26) s += text(x + w / 2, y0 + yh + 14, w < 40 ? monthName(mo.y, mo.m)[0] : monthName(mo.y, mo.m), 11, st.headFg, { anchor: 'middle' });
      if (weeks) for (let d = 1; d <= mo.days; d += 7) { const wx = x + (d - 1) * ppd; s += text(wx + 2, y0 + yh + mh + 11, String(d), 9, st.headFg, { opacity: 0.8 }); }
    });
    if (ys) s += yearCell(ys);
    function yearCell(c) { return line(c.x, y0, c.x, y0 + yh, st.headFg, { opacity: 0.4 }) + (c.w > 30 ? text(c.x + 6, y0 + 13, String(c.y), 12, st.headFg, { bold: true }) : ''); }
    return { svg: s, h };
  }
  /** Month lines (and year lines) behind the rows. */
  function gridLines(range, ppd, x0, y0, y1, st) {
    if (st.noGrid) return '';
    let s = '';
    for (const mo of monthsOf(range)) s += line(x0 + P.dayOf(range, mo.start) * ppd, y0, x0 + P.dayOf(range, mo.start) * ppd, y1, mo.m === 1 ? st.strong : st.grid);
    return s;
  }
  const todayLine = (range, ppd, x0, y0, y1, today, st) => {
    const d = P.dayOf(range, today);
    if (d < 0 || d > P.dayOf(range, range.end) + 1) return '';
    const x = x0 + d * ppd;
    return line(x, y0, x, y1, st.today, { sw: 1.5, dash: st.pattern ? '5 3' : '' }) + `<path d="M${f1(x - 4)},${y0} h8 l-4,6 Z" fill="${st.today}"/>`;
  };

  /** Elbow arrow from the end of bar a to the start of bar b. */
  function arrow(a, b, rowH, st, dep, o) {
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, c = dep.conflict ? st.bad : st.arrow;
    const pts = [[x1, y1], [x1 + 6, y1]];
    if (x2 - 6 >= x1 + 6) pts.push([x1 + 6, y2]);
    else { const ym = y2 > y1 ? y2 - rowH / 2 : y2 + rowH / 2; pts.push([x1 + 6, ym], [x2 - 6, ym], [x2 - 6, y2]); }
    pts.push([x2 - 1, y2]);
    const d = 'M' + pts.map(p => f1(p[0]) + ',' + f1(p[1])).join(' L');
    const sel = o.selDep && o.selDep.from === dep.from && o.selDep.to === dep.to;
    return `<g class="gdep${dep.conflict ? ' bad' : ''}${sel ? ' sel' : ''}" data-from="${esc(dep.from)}" data-to="${esc(dep.to)}">`
      + (o.interactive ? `<path d="${d}" fill="none" stroke="transparent" stroke-width="9" class="hit"/>` : '')
      + `<path d="${d}" fill="none" stroke="${c}" stroke-width="${sel ? 2.4 : 1.3}"${dep.conflict ? ' stroke-dasharray="4 2"' : ''}/>`
      + `<path d="M${f1(x2)},${f1(y2)} l-6,-3.5 v7 Z" fill="${c}"/>`
      + `<title>${esc(dep.conflict ? 'Starts before the task it follows has ended' : 'Starts after the task it follows')}</title></g>`;
  }

  function statusOf(r, today) {
    if (r.undated) return { text: 'No dates', kind: 'none' };
    if (r.done) return { text: 'Done', kind: 'done' };
    if (r.slipped) return { text: 'Overdue', kind: 'bad' };
    if (r.start > today) return { text: 'Planned', kind: 'plan' };
    if (r.end < today) return { text: 'Ended', kind: 'plan' };
    return { text: 'Running', kind: 'run' };
  }

  // ---------- bars (shared by gantt and swimlane) ----------
  /** One bar or point as an SVG group. g = {x, y, w, h}; edit adds drag grips and a link port. */
  function bar(r, g, color, st, o, uid) {
    const cls = ['gb', r.kind, r.done ? 'done' : '', r.slipped ? 'slipped' : '', r.late ? 'late' : '', r.rolled ? 'rolled' : '', r.point ? 'point' : ''].filter(Boolean).join(' ');
    const editable = o.interactive && !r.rolled && r.start && r.kind !== 'group';
    const tip = r.title + ' — ' + (r.point ? fmt(r.end) : fmt(r.start) + ' → ' + fmt(r.end)) + (r.rolled ? ' (from its tasks)' : '') + (r.slipped ? ' — ended, not done' : '') + (r.late ? ' — ends after the project' : '');
    let s = `<g class="${cls}" data-id="${esc(r.id)}"${editable ? ` data-edit="1" data-x="${f1(g.x)}" data-w="${f1(g.w)}" data-y="${f1(g.y)}" data-h="${f1(g.h)}"` : ''}><title>${esc(tip)}</title>`;
    const stroke = r.slipped ? st.bad : color;
    if (r.point) {
      const cx = g.x + g.w / 2, cy = g.y + g.h / 2, q = g.h * 0.36;
      s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(q)}" fill="${stroke}" stroke="${st.bg}" stroke-width="1.5"/>`;
    } else if ((r.kind === 'project' || r.kind === 'group') && st.summary === 'bracket') {
      const y = g.y + g.h * 0.3, hh = g.h * 0.4;
      s += rect(g.x, y, g.w, hh, stroke, { opacity: r.done ? 0.5 : 1 });
      s += `<path d="M${f1(g.x)},${f1(y)} v${f1(hh + 5)} l5,-5 Z M${f1(g.x + g.w)},${f1(y)} v${f1(hh + 5)} l-5,-5 Z" fill="${stroke}"/>`;
    } else {
      const op = r.done ? 0.55 : 1, rx = Math.min(st.radius, g.h / 2);
      const patt = st.pattern ? (r.rolled ? 'url(#hatch)' : r.slipped ? 'url(#cross)' : null) : null;
      s += `<clipPath id="c${uid}"><rect x="${f1(g.x)}" y="${f1(g.y)}" width="${f1(g.w)}" height="${f1(g.h)}" rx="${rx}"/></clipPath>`;
      s += rect(g.x, g.y, g.w, g.h, color, { rx, opacity: st.shade * (st.pattern ? 1 : 1) * op });
      if (r.progress != null && r.progress > 0) s += `<g clip-path="url(#c${uid})">` + rect(g.x, g.y, g.w * Math.min(1, r.progress), g.h, color, { opacity: 0.9 * op }) + '</g>';
      if (patt) s += rect(g.x, g.y, g.w, g.h, patt, { rx });
      s += rect(g.x, g.y, g.w, g.h, 'none', { rx, stroke, sw: r.late ? 1.5 : 1.2, dash: r.late ? '4 2' : '', opacity: op });
    }
    if (editable && !r.point) s += `<rect class="gh" data-grip="left" x="${f1(g.x - 2)}" y="${f1(g.y)}" width="7" height="${f1(g.h)}" fill="transparent"/><rect class="gh" data-grip="right" x="${f1(g.x + g.w - 5)}" y="${f1(g.y)}" width="7" height="${f1(g.h)}" fill="transparent"/>`;
    if (editable && o.interactive) s += `<circle class="gport" data-port="1" cx="${f1(g.x + g.w + 7)}" cy="${f1(g.y + g.h / 2)}" r="4.5" fill="${st.bg}" stroke="${st.arrow}" stroke-width="1.5"/>`;
    return s + '</g>';
  }
  const markerG = (m, rid, cx, cy, r, st, o, extra) => {
    const tip = (m.ref ? m.ref + ' · ' : '') + m.title + ' — ' + fmt(m.date) + (m.done ? ' (done)' : m.late ? ' (missed)' : '');
    return `<g class="gm ${m.type}${m.done ? ' done' : ''}${m.late ? ' late' : ''}" data-id="${esc(rid)}" data-step="${esc(m.stepId)}" data-date="${esc(m.date)}"${o.interactive ? ' data-edit="1"' : ''} opacity="${m.done ? 0.5 : 1}"><title>${esc(tip)}</title>${marker(m, cx, cy, r, st)}${extra || ''}</g>`;
  };

  /** Pixels per day: from the zoom, or squeezed to a given total width (o.fitWidth, used by the export). */
  const scale = (o, LW, days) => o.fitWidth ? Math.max(0.3, (o.fitWidth - LW - 40) / days) : Math.max(0.3, Math.min((ZOOMS[o.zoom] || ZOOMS.month).ppd, 30000 / days));   // on screen never wider than ~30 000 px

  // ---------- chart types ----------
  function gantt(sch, o, st) {
    const rowH = o.compact ? 22 : 28, lanes = laneIndex(sch);
    const range = snap(sch.range), rows = visible(sch.rows, o.collapsed), n = rows.length;
    const LW = Math.round(Math.min(360, Math.max(190, Math.max(...rows.map(r => 22 + r.depth * 14 + tw(r.title, 12.5, r.kind !== 'task'))) + 14)));
    const days = P.dayOf(range, range.end) + 1, ppd = scale(o, LW, days);
    const over = o.labels === 'none' ? 0 : Math.max(0, ...rows.filter(r => r.start && !r.undated).map(r => LW + (P.dayOf(range, r.end) + 1) * ppd + (o.interactive ? 16 : 6) + Math.min(220, tw(r.title, 11)) - (LW + days * ppd)));   // labels sit right of their bar
    const W = Math.ceil(LW + days * ppd + Math.max(40, over + 12));
    // on screen (o.addRows) each open block ends with a "+ Add task" line and the chart with "+ Add <block>", like adding a track in a DAW
    const lines = [];
    let cur = null;
    for (const r of rows) {
      if (o.addRows && r.depth <= 1 && cur) { lines.push({ add: 'task', parent: cur.id, depth: 2 }); cur = null; }
      lines.push({ r });
      if (o.addRows && r.depth === 1 && r.kind !== 'task' && !(o.collapsed && o.collapsed.has(r.id))) cur = r;
    }
    if (cur) lines.push({ add: 'task', parent: cur.id, depth: 2 });
    if (o.addRows && !(o.collapsed && o.collapsed.has(sch.project.id))) lines.push({ add: 'task', parent: sch.project.id, depth: 1 }, { add: 'block', depth: 1 });   // a project can be plain tasks too
    const ax = timeAxis(range, ppd, LW, 0, st, o.zoom, W), y0 = ax.h, H = y0 + lines.length * rowH;
    let s = ax.svg + rect(0, 0, LW, ax.h, st.head) + text(10, ax.h - 8, fit(sch.project.title, LW - 20, 12.5, true), 12.5, st.headFg, { bold: true });
    // row backgrounds, labels
    lines.forEach((L, i) => {
      const y = y0 + i * rowH, r = L.r;
      if (!r) {
        const label = L.add === 'task' ? '+ Add task' : '+ Add ' + String(o.blockName || 'work package').toLowerCase();
        s += `<g class="gadd" data-add="${L.add}"${L.parent ? ` data-parent="${esc(L.parent)}"` : ''}><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>`
          + text(22 + L.depth * 14, y + rowH / 2 + 4, fit(label, LW - 30 - L.depth * 14, 12, false), 12, st.muted) + '</g>';
        return;
      }
      if (r.id === o.sel) s += rect(0, y, W, rowH, st.accent, { opacity: 0.13 });
      else if (i % 2) s += rect(0, y, W, rowH, st.alt);
      const bold = r.kind !== 'task', fold = r.hasChildren ? (o.collapsed && o.collapsed.has(r.id) ? '▸' : '▾') : '';
      s += `<g class="gl" data-id="${esc(r.id)}"><rect x="0" y="${y}" width="${LW}" height="${rowH}" fill="transparent"/>`
        + (fold ? `<text x="${8 + r.depth * 14}" y="${y + rowH / 2 + 4}" font-size="11" fill="${st.muted}" data-fold="${esc(r.id)}" class="gfold">${fold}</text>` : '')
        + text(22 + r.depth * 14, y + rowH / 2 + 4.2, fit(r.title, LW - 30 - r.depth * 14, 12.5, bold), 12.5, r.done ? st.muted : st.fg, { bold })
        + `</g>`;
    });
    s += line(LW, y0, LW, H, st.strong) + gridLines(range, ppd, LW, y0, H, st);
    // bars
    const G = {};
    let uid = 0, bars = '', marks = '', labels = '', hits = '';
    lines.forEach((L, i) => {
      const r = L.r;
      if (!r) return;
      const y = y0 + i * rowH, bh = Math.round(rowH * st.barH * (r.kind === 'group' || r.kind === 'project' ? 1 : 1)), by = y + (rowH - bh) / 2;
      if (r.start) {
        const x = LW + P.dayOf(range, r.start) * ppd, w = r.point ? 12 : Math.max(5, (P.dayOf(range, r.end) - P.dayOf(range, r.start) + 1) * ppd);
        const g = r.point ? { x: x - 6, y: by, w: 12, h: bh } : { x, y: by, w, h: bh };
        G[r.id] = g;
        bars += bar(r, g, colorOf(r, st, o, lanes), st, o, ++uid);
        if (o.labels !== 'none' && !r.undated) { const lx = g.x + g.w + (o.interactive ? 16 : 6); labels += text(lx, y + rowH / 2 + 4, fit(r.title, 220, 11, false), 11, r.done ? st.muted : st.fg, { opacity: 0.9 }); }
      }
      if (o.interactive) hits += `<rect class="grow" data-id="${esc(r.id)}"${!r.start && r.kind === 'task' ? ' data-undated="1"' : ''} x="${LW}" y="${y}" width="${W - LW}" height="${rowH}" fill="transparent"/>`;
      for (const m of r.markers) {
        const cx = LW + (P.dayOf(range, m.date) + 0.5) * ppd;
        marks += markerG(m, r.id, cx, y + rowH / 2, 6.5, st, o, m.ref && o.labels !== 'none' ? text(cx + 9, y + rowH / 2 + 3.5, m.ref, 9.5, m.late ? st.bad : st.muted) : '');
      }
    });
    let deps = '';
    if (o.deps !== false) for (const d of sch.deps) if (G[d.from] && G[d.to]) deps += arrow(G[d.from], G[d.to], rowH, st, d, o);
    s += hits + deps + bars + labels + marks + todayLine(range, ppd, LW, y0 - 4, H, sch.today, st);
    return { svg: s, w: W, h: H, geom: { type: 'gantt', range, ppd, x0: LW, rowH } };
  }

  function swimlane(sch, o, st) {
    const range = snap(sch.range), lanes = laneIndex(sch), LW = 150;
    const days = P.dayOf(range, range.end) + 1, ppd = scale(o, LW, days), W = Math.ceil(LW + days * ppd + 200), BH = 22, GAP = 4;
    const ax = timeAxis(range, ppd, LW, 0, st, o.zoom, W);
    const byLane = new Map();
    for (const r of sch.rows) { const li = lanes.of(r); if (!byLane.has(li)) byLane.set(li, []); byLane.get(li).push(r); }
    let y = ax.h, s = '', bars = '', marks = '', uid = 0;
    const G = {}, order = [...byLane.keys()].sort((a, b) => a - b);
    const laneSvg = [];
    for (const li of order) {
      const rows = byLane.get(li), head = rows[0], items = rows.filter(r => r.start && !r.rolled && r.kind !== 'group' && r.depth > 0 || (r.depth === 0 && r.start && li === 0)).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
      const ms = [].concat(...rows.map(r => r.markers.map(m => ({ m, rid: r.id }))));
      const subEnd = [];
      const place = items.map(r => {
        const x = LW + P.dayOf(range, r.start) * ppd, w = r.point ? 12 : Math.max(8, (P.dayOf(range, r.end) - P.dayOf(range, r.start) + 1) * ppd);
        let k = 0; while (subEnd[k] != null && subEnd[k] + 3 > x - (r.point ? 6 : 0)) k++;
        subEnd[k] = x + w + (r.point ? 0 : 0) + (o.interactive ? 12 : 0);
        return { r, x: r.point ? x - 6 : x, w: r.point ? 12 : w, k };
      });
      const sub = Math.max(1, subEnd.length), strip = ms.length ? 20 : 0, laneH = 8 + strip + sub * (BH + GAP) + 6;
      laneSvg.push({ li, head, place, ms, strip, y, laneH });
      y += laneH;
    }
    const H = y;
    laneSvg.forEach((L, i) => {
      const col = L.li === 0 ? st.accent : (st.bars === 'category' && o.catColor ? o.catColor(L.head.cat) || st.bar : st.bars === 'lanes' ? st.lanes[L.li % st.lanes.length] : st.bar);
      if (L.head.id === o.sel) s += rect(0, L.y, W, L.laneH, st.accent, { opacity: 0.13 }); else if (i % 2) s += rect(0, L.y, W, L.laneH, st.alt);
      s += `<g class="gl" data-id="${esc(L.head.id)}"><rect x="0" y="${L.y}" width="${LW}" height="${L.laneH}" fill="${col}" opacity="0.14"/>${rect(0, L.y, 5, L.laneH, col)}`
        + text(14, L.y + 18, fit(L.head.title, LW - 22, 12.5, true), 12.5, st.fg, { bold: true })
        + (L.head.progress != null ? text(14, L.y + 34, Math.round(L.head.progress * 100) + '% done', 10.5, st.muted) : '') + '</g>';
      s += line(0, L.y + L.laneH, W, L.laneH + L.y, st.grid);
    });
    s += gridLines(range, ppd, LW, ax.h, H, st) + line(LW, ax.h, LW, H, st.strong);
    for (const L of laneSvg) {
      const base = L.y + 8 + L.strip;
      for (const p of L.place) {
        const r = p.r, g = { x: p.x, y: base + p.k * (BH + GAP), w: p.w, h: BH };
        G[r.id] = g;
        const col = L.li === 0 ? st.accent : colorOf(r, st, o, lanes);
        bars += bar(r, g, col, st, o, ++uid);
        if (r.kind === 'project') { /* the lane title says it */ }
        else if (!r.point && p.w > 36) bars += text(g.x + 6, g.y + BH / 2 + 4, fit(r.title, g.w - 10, 11), 11, r.done ? st.muted : st.fg, { opacity: 0.95 });
        else bars += text(g.x + g.w + (o.interactive ? 16 : 5), g.y + BH / 2 + 4, fit(r.title, 160, 11), 11, st.fg);
      }
      for (const { m, rid } of L.ms) { const cx = LW + (P.dayOf(range, m.date) + 0.5) * ppd; marks += markerG(m, rid, cx, L.y + 8 + 8, 6.5, st, o, m.ref ? text(cx + 9, L.y + 8 + 11.5, m.ref, 9.5, m.late ? st.bad : st.muted) : ''); }
    }
    let deps = '';
    if (o.deps !== false) for (const d of sch.deps) if (G[d.from] && G[d.to]) deps += arrow(G[d.from], G[d.to], BH + GAP, st, d, o);
    s = ax.svg + rect(0, 0, LW, ax.h, st.head) + text(10, ax.h - 8, fit(sch.project.title, LW - 20, 12.5, true), 12.5, st.headFg, { bold: true }) + s + deps + bars + marks + todayLine(range, ppd, LW, ax.h - 4, H, sch.today, st);
    return { svg: s, w: W, h: H, geom: { type: 'swimlane', range, ppd, x0: LW } };
  }

  function milestones(sch, o, st) {
    const range = snap(sch.range), W = 1200, PAD = 100, days = P.dayOf(range, range.end) + 1, ppd = (W - 2 * PAD) / days;
    const items = [];
    for (const r of sch.rows) for (const m of r.markers) items.push({ date: m.date, m, rid: r.id, row: r.title });
    if (sch.project.start) items.push({ date: sch.project.start, flag: 'Start', rid: sch.project.id });
    const pe = sch.project.point ? null : sch.project.end;
    if (pe && pe !== sch.project.start) items.push({ date: pe, flag: 'End', rid: sch.project.id });
    items.sort((a, b) => a.date.localeCompare(b.date));
    const xOf = (d) => PAD + P.dayOf(range, d) * ppd, last = { up: [], down: [] };
    const out = items.map((it, i) => {
      const side = i % 2 ? 'down' : 'up', x = xOf(it.date), l1 = it.flag ? it.flag : (it.m.ref ? it.m.ref + ' · ' : '') + it.m.title, l2 = fmt(it.date) + (it.m && !it.flag ? ' · ' + it.row : ''), w = Math.min(190, Math.max(tw(l1, 11.5, true), tw(l2, 10)) + 4);
      const L = last[side]; let lv = 0; while (L[lv] != null && L[lv] + 10 > x - w / 2) lv++;
      L[lv] = x + w / 2;
      return { it, side, x, l1, l2, w, lv };
    });
    const up = Math.max(0, ...out.filter(o2 => o2.side === 'up').map(o2 => o2.lv)) + 1, down = Math.max(0, ...out.filter(o2 => o2.side === 'down').map(o2 => o2.lv)) + 1;
    const LH = 46, axisY = 20 + up * LH + 18, H = axisY + 18 + down * LH + 10;
    let s = '';
    s += line(PAD - 10, axisY, W - PAD + 10, axisY, st.strong, { sw: 3 });
    for (const mo of monthsOf(range)) { const x = xOf(mo.start); s += line(x, axisY - 4, x, axisY + 4, st.strong) + (mo.days * ppd > 22 ? text(x + mo.days * ppd / 2, axisY + 15, mo.m === 1 || mo.start === range.start ? monthName(mo.y, mo.m) + ' ' + String(mo.y).slice(2) : monthName(mo.y, mo.m), 9.5, st.muted, { anchor: 'middle' }) : ''); }
    for (const c of out) {
      const dir = c.side === 'up' ? -1 : 1, stem = 14 + c.lv * LH, y1 = axisY + dir * stem, ly = c.side === 'up' ? y1 - 18 : y1 + 14;
      s += line(c.x, axisY, c.x, y1, st.strong);
      if (c.it.flag) { s += circle(c.x, axisY, 5, st.accent) + `<g class="gm" data-id="${esc(c.it.rid)}">${text(c.x, ly, c.l1, 11.5, st.fg, { bold: true, anchor: 'middle' })}${text(c.x, ly + 12, fmt(c.it.date), 10, st.muted, { anchor: 'middle' })}</g>`; continue; }
      s += markerG(c.it.m, c.it.rid, c.x, axisY, 7.5, st, o, '') + `<g data-id="${esc(c.it.rid)}">` + text(c.x, ly, fit(c.l1, 190, 11.5, true), 11.5, c.it.m.late ? st.bad : st.fg, { bold: true, anchor: 'middle' }) + text(c.x, ly + 12, fit(c.l2, 190, 10), 10, st.muted, { anchor: 'middle' }) + '</g>';
    }
    const t = P.dayOf(range, sch.today);
    if (t >= 0 && t <= days) s += line(xOf(sch.today), axisY - 14, xOf(sch.today), axisY + 14, st.today, { sw: 2 }) + text(xOf(sch.today), axisY + (down ? 28 : 28), 'Today', 9.5, st.today, { anchor: 'middle', bold: true });
    return { svg: s, w: W, h: H, geom: { type: 'milestones', range, ppd } };
  }
  const circle = (cx, cy, r, fill) => `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="${fill}"/>`;

  function grid(sch, o, st) {
    const range = snap(sch.range), ms = monthsOf(range), lanes = laneIndex(sch), rows = visible(sch.rows, o.collapsed);
    const LW = Math.round(Math.min(340, Math.max(190, Math.max(...rows.map(r => 22 + r.depth * 14 + tw(r.title, 12.5, r.kind !== 'task'))) + 14)));
    const CW = ms.length > 40 ? 18 : ms.length > 26 ? 24 : 30, W = LW + ms.length * CW + 10, rowH = o.compact ? 22 : 26;
    const proj = o.monthNumbers === 'project', first = ms[0];
    const hh = 40;
    let s = rect(0, 0, W, hh, st.head) + text(10, hh - 8, fit(sch.project.title, LW - 20, 12.5, true), 12.5, st.headFg, { bold: true });
    let yrs = null;
    const yearCell = (c) => text(c.x + 6, 14, String(c.y), 12, st.headFg, { bold: true }) + line(c.x, 0, c.x, 18, st.headFg, { opacity: 0.4 });
    ms.forEach((mo, i) => {
      const x = LW + i * CW;
      if (!yrs || yrs.y !== mo.y) { if (yrs) s += yearCell(yrs); yrs = { y: mo.y, x }; }
      s += line(x, 18, x, hh, st.headFg, { opacity: 0.25 }) + text(x + CW / 2, hh - 6, proj ? String(i + 1) : monthName(mo.y, mo.m)[0], 10.5, st.headFg, { anchor: 'middle' });
    });
    if (yrs) s += yearCell(yrs);
    if (proj) s += text(LW - 8, hh - 6, 'Month', 9.5, st.headFg, { anchor: 'end', opacity: 0.85 });
    const H = hh + rows.length * rowH, G = {};
    const monthOf = (d) => ms.findIndex(mo => d >= mo.start && d <= mo.end);
    let uid = 0;
    rows.forEach((r, i) => {
      const y = hh + i * rowH, bold = r.kind !== 'task';
      if (r.id === o.sel) s += rect(0, y, W, rowH, st.accent, { opacity: 0.13 }); else if (i % 2) s += rect(0, y, W, rowH, st.alt);
      s += `<g class="gl" data-id="${esc(r.id)}"><rect x="0" y="${y}" width="${LW}" height="${rowH}" fill="transparent"/>`
        + (r.hasChildren ? `<text x="${8 + r.depth * 14}" y="${y + rowH / 2 + 4}" font-size="11" fill="${st.muted}" data-fold="${esc(r.id)}" class="gfold">${o.collapsed && o.collapsed.has(r.id) ? '▸' : '▾'}</text>` : '')
        + text(22 + r.depth * 14, y + rowH / 2 + 4.2, fit(r.title, LW - 30 - r.depth * 14, 12.5, bold), 12.5, r.done ? st.muted : st.fg, { bold }) + '</g>';
    });
    ms.forEach((mo, i) => { const x = LW + i * CW; s += line(x, hh, x, H, mo.m === 1 ? st.strong : st.grid); });
    s += line(LW, hh, LW, H, st.strong) + line(LW + ms.length * CW, hh, LW + ms.length * CW, H, st.grid);
    rows.forEach((r, i) => {
      const y = hh + i * rowH;
      if (r.start) {
        const col = colorOf(r, st, o, lanes);
        ms.forEach((mo, k) => {
          if (r.end < mo.start || r.start > mo.end) return;
          const x = LW + k * CW;
          s += `<g data-id="${esc(r.id)}" class="gcell">${rect(x + 1, y + 3, CW - 2, rowH - 6, col, { opacity: r.done ? 0.35 : r.rolled ? 0.45 : 0.85, rx: Math.min(st.radius, 4) })}${st.pattern && r.rolled ? rect(x + 1, y + 3, CW - 2, rowH - 6, 'url(#hatch)') : ''}${r.slipped ? rect(x + 1, y + 3, CW - 2, rowH - 6, 'none', { stroke: st.bad, sw: 1.5 }) : ''}</g>`;
        });
      }
      for (const m of r.markers) { const k = monthOf(m.date); if (k >= 0) s += markerG(m, r.id, LW + k * CW + CW / 2, y + rowH / 2, 6, st, { interactive: false }, ''); }
    });
    s += line(0, hh, W, hh, st.strong);
    const tk = monthOf(sch.today);
    if (tk >= 0) s += line(LW + tk * CW + CW / 2, hh, LW + tk * CW + CW / 2, H, st.today, { sw: 1.5, dash: '4 3' });
    return { svg: s, w: W, h: H, geom: { type: 'grid' } };
  }

  function list(sch, o, st) {
    const rowH = o.compact ? 24 : 30, cols = [['Task', 330], ['Start', 84], ['End', 84], ['Length', 66], ['Progress', 120], ['Status', 92], ['After', 200]];
    const xs = []; let x = 0; for (const c of cols) { xs.push(x); x += c[1]; }
    const W = x, hh = 30, lanes = laneIndex(sch), rows = visible(sch.rows, o.collapsed);
    let s = rect(0, 0, W, hh, st.head) + cols.map((c, i) => text(xs[i] + (i ? 8 : 10), 20, c[0], 12, st.headFg, { bold: true })).join('');
    const byId = new Map(sch.rows.map(r => [r.id, r]));
    const lines = [];
    for (const r of rows) { lines.push({ r }); for (const m of r.markers) lines.push({ r, m }); }
    const H = hh + lines.length * rowH;
    lines.forEach((L, i) => {
      const y = hh + i * rowH, r = L.r, cy = y + rowH / 2;
      if (r.id === o.sel && !L.m) s += rect(0, y, W, rowH, st.accent, { opacity: 0.13 }); else if (i % 2) s += rect(0, y, W, rowH, st.alt);
      if (L.m) {
        const m = L.m;
        s += `<g class="gl" data-id="${esc(r.id)}" data-step="${esc(m.stepId)}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>` + marker(m, xs[0] + 24 + r.depth * 14 + 8, cy, 5.5, st)
          + text(xs[0] + 44 + r.depth * 14, cy + 4, fit((m.ref ? m.ref + ' · ' : '') + m.title, cols[0][1] - 54 - r.depth * 14, 12), 12, m.late ? st.bad : st.fg, { opacity: m.done ? 0.55 : 1 })
          + text(xs[2] + 8, cy + 4, fmt(m.date), 12, m.late ? st.bad : st.fg) + text(xs[5] + 8, cy + 4, m.done ? 'Done' : m.late ? 'Missed' : m.type === 'milestone' ? 'Milestone' : 'Deliverable', 11, m.late ? st.bad : st.muted) + '</g>';
        return;
      }
      const bold = r.kind !== 'task', stt = statusOf(r, sch.today), col = colorOf(r, st, o, lanes);
      const chip = { done: [st.muted, 0.2], bad: [st.bad, 0.18], run: [st.accent, 0.2], plan: [st.muted, 0.12], none: [st.muted, 0.08] }[stt.kind];
      const len = r.start && !r.point ? P.dayOf({ start: r.start }, r.end) + 1 : null;
      s += `<g class="gl" data-id="${esc(r.id)}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>`
        + (r.hasChildren ? `<text x="${8 + r.depth * 14}" y="${cy + 4}" font-size="11" fill="${st.muted}" data-fold="${esc(r.id)}" class="gfold">${o.collapsed && o.collapsed.has(r.id) ? '▸' : '▾'}</text>` : '')
        + circle(xs[0] + 30 + r.depth * 14, cy, 3.5, col) + text(xs[0] + 40 + r.depth * 14, cy + 4.2, fit(r.title, cols[0][1] - 50 - r.depth * 14, 12.5, bold), 12.5, r.done ? st.muted : st.fg, { bold })
        + text(xs[1] + 8, cy + 4, r.start ? fmt(r.start) : '', 12, st.fg, { opacity: r.rolled ? 0.7 : 1 }) + text(xs[2] + 8, cy + 4, r.end ? fmt(r.end) : '', 12, r.slipped ? st.bad : st.fg, { opacity: r.rolled ? 0.7 : 1 })
        + text(xs[3] + 8, cy + 4, len ? (len >= 14 ? Math.round(len / 7) + ' wk' : len + ' d') : '', 12, st.muted) + '</g>';
      if (r.progress != null) s += rect(xs[4] + 8, cy - 4, 70, 8, st.grid, { rx: 4 }) + rect(xs[4] + 8, cy - 4, 70 * r.progress, 8, col, { rx: 4 }) + text(xs[4] + 84, cy + 4, Math.round(r.progress * 100) + '%', 11, st.muted);
      s += rect(xs[5] + 6, cy - 9, 74, 18, chip[0], { rx: 9, opacity: chip[1] }) + text(xs[5] + 43, cy + 4, stt.text, 11, stt.kind === 'bad' ? st.bad : st.fg, { anchor: 'middle', bold: true });
      if (r.after.length) s += text(xs[6] + 8, cy + 4, fit(r.after.map(a => (byId.get(a) || {}).title || '').join(', '), cols[6][1] - 14, 11.5), 11.5, sch.deps.some(d => d.to === r.id && d.conflict) ? st.bad : st.muted);
    });
    cols.forEach((c, i) => { if (i) s += line(xs[i], hh, xs[i], H, st.grid); });
    s += line(0, hh, W, hh, st.strong);
    return { svg: s, w: W, h: H, geom: { type: 'list' } };
  }

  // ---------- frame: title, legend, defs ----------
  function legend(o, st, W, y, sch) {
    const items = [];
    let x = 14;
    const add = (shape, label) => { items.push(shape(x)); items.push(text(x + 16, y + 4, label, 11, st.muted)); x += 28 + tw(label, 11); };
    add((x0) => diamond(x0 + 5, y, 6, st.ms, st.bg), 'Milestone');
    add((x0) => deliv(x0 + 5, y, 5, st.dl, st.bg), 'Deliverable');
    if (o.type === 'gantt' || o.type === 'swimlane') {
      add((x0) => rect(x0, y - 5, 12, 10, st.bars === 'category' ? st.bar : st.accent, { opacity: st.shade + 0.2, rx: 2, stroke: st.accent }), 'Task (filled = progress)');
      if (o.deps !== false && sch.deps.length) add((x0) => `<path d="M${x0},${y} h10" stroke="${st.arrow}" stroke-width="1.5"/><path d="M${x0 + 12},${y} l-5,-3 v6 Z" fill="${st.arrow}"/>`, 'Follows');
      add((x0) => line(x0 + 5, y - 6, x0 + 5, y + 6, st.today, { sw: 2 }), 'Today');
    }
    return items.join('');
  }
  function titleBlock(sch, o, st, W) {
    const p = o.project || {}, sub = [p.funder, p.grantNo ? 'Grant ' + p.grantNo : '', sch.project.start && sch.project.end ? fmt(sch.project.start, true) + ' – ' + fmt(sch.project.end, true) : ''].filter(Boolean).join('  ·  ');
    const logo = p.logo && /^data:image\//.test(p.logo) ? `<image href="${esc(p.logo)}" x="${W - 74}" y="10" width="60" height="44" preserveAspectRatio="xMaxYMid meet"/>` : '';
    return { svg: text(14, 30, sch.project.title, 20, st.fg, { bold: true }) + (sub ? text(14, 50, sub, 12, st.muted) : '') + logo, h: 64 };
  }

  const TYPE_FN = { gantt, swimlane, milestones, grid, list };
  /**
   * The SVG of a chart. sch = P.schedule(...). Options: type, style, zoom ('week'|'month'|'year'), collapsed (Set), sel (id),
   * deps (false hides links), labels ('right'|'none'), compact, monthNumbers ('calendar'|'project'), catColor(cat) → colour,
   * interactive (drag grips, link ports), selDep {from,to}, frame (title + legend around it, for export), project (project block, for the title).
   * Returns { svg, width, height, geom } — svg is a complete document, geom describes the scale for the drawing code that adds dragging.
   */
  function render(sch, o) {
    o = Object.assign({ type: 'gantt', style: 'dtu', zoom: 'month' }, o || {});
    const st = STYLES[o.style] || STYLES.dtu;
    if (!sch || !sch.range) return null;
    const body = (TYPE_FN[o.type] || gantt)(sch, o, st);
    let top = 0, bottom = 0, head = '', foot = '';
    const W = Math.max(body.w, o.frame ? 620 : 0);
    if (o.frame) {
      const t = titleBlock(sch, o, st, W); top = t.h; head = t.svg;
      bottom = 34; foot = legend(o, st, W, body.h + top + 20, sch) + text(W - 8, body.h + top + 24, M.getAppName(), 9.5, st.muted, { anchor: 'end', opacity: 0.7 });
    }
    const H = body.h + top + bottom;
    const defs = `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="${st.fg}" stroke-width="1.4" opacity="0.5"/></pattern><pattern id="cross" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0,0 L6,6 M6,0 L0,6" stroke="${st.fg}" stroke-width="1" opacity="0.6"/></pattern></defs>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(W)}" height="${Math.ceil(H)}" viewBox="0 0 ${Math.ceil(W)} ${Math.ceil(H)}" font-family="${esc(FONT)}" class="gchart">${defs}${rect(0, 0, W, H, st.bg)}${head}<g transform="translate(0,${top})">${body.svg}</g>${foot}</svg>`;
    return { svg, width: Math.ceil(W), height: Math.ceil(H), top, geom: body.geom };
  }

  const api = { render, TYPES, STYLES, ZOOMS, statusOf, fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OTTChart = api;
})(typeof self !== 'undefined' ? self : this);
