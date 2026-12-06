/* DTU Planner — project schedule (pure functions, no DOM). Turns the subtree of a project into the rows and bars of a
   Gantt chart; renderer/gantt.js only draws what this returns. Needs shared/model.js (OTTModel) and its derive() result. */
(function (root) {
  'use strict';
  const M = (typeof module !== 'undefined' && module.exports) ? require('./model.js') : root.OTTModel;

  /** The dates a node carries itself: { start, end } (point = only an end), or null. A nested project uses its project block. */
  function ownDates(n) {
    if (M.isProject(n)) {
      const s = M.isDate(n.project.start) ? n.project.start : null, e = M.isDate(n.project.end) ? n.project.end : null;
      return s || e ? { start: s || e, end: e || s, point: !s || !e } : null;
    }
    if (!M.isDate(n.deadline)) return null;
    if (M.isDate(n.end) && n.end > n.deadline) return { start: n.deadline, end: n.end, point: false };
    return { start: n.deadline, end: n.deadline, point: true };   // a deadline only: a diamond-sized bar at the date
  }

  /**
   * Rows of the Gantt chart for project `id`, top to bottom (depth-first, children in map order).
   * row: { id, parent, depth, title, kind: 'project'|'group'|'task', start, end, point, rolled, undated, done, progress,
   *        slipped, late, markers: [{ date, type, ref, title, done, late, stepId }], hasChildren }
   *  - own dates win; a subcategory without dates spans its descendants (`rolled`); nothing dated at all → `undated`
   *  - `late`: the row ends after the project end; `slipped`: ended unfinished (done rows never are)
   * Also returns { range: {start, end}, project: {...row of the project}, today }.
   */
  function schedule(ed, der, id, today) {
    today = today || M.todayStr();
    const N = ed.nodes, root = N[id];
    if (!root || !M.isProject(root)) return null;
    const pd = der.get(id) || {};
    const rows = [];
    const build = (nid, depth, parent) => {
      const n = N[nid], d = der.get(nid) || {};
      const own = ownDates(n);
      const row = {
        id: nid, parent, depth, title: n.title || '(untitled)',
        kind: nid === id ? 'project' : M.isProject(n) ? 'project' : n.kind === 'group' ? 'group' : 'task',
        start: own ? own.start : null, end: own ? own.end : null, point: own ? own.point : false,
        rolled: false, undated: false, done: !!d.done, progress: d.progress == null ? null : d.progress,
        slipped: false, late: false, markers: [], hasChildren: false, cat: d.cat || null, after: Array.isArray(n.after) ? n.after.filter(x => N[x]) : [],
      };
      for (const s of M.sortSteps(n.timeline || [])) {
        if ((s.type !== 'milestone' && s.type !== 'deliverable') || !M.isDate(s.date)) continue;
        row.markers.push({ date: s.date, type: s.type, ref: s.ref || '', title: M.stepTitle(s), done: !!s.done, late: !s.done && s.date < today, stepId: s.id });
      }
      rows.push(row);
      for (const c of n.children) {
        const cn = N[c];
        if (!cn || cn.kind === 'person' || cn.kind === 'info') continue;
        row.hasChildren = true;
        build(c, depth + 1, nid);
      }
      return row;
    };
    const top = build(id, 0, null);
    // dates of a subcategory without its own come from what is below it
    const byParent = new Map();
    for (const r of rows) { if (!byParent.has(r.parent)) byParent.set(r.parent, []); byParent.get(r.parent).push(r); }
    const roll = (r) => {
      const kids = byParent.get(r.id) || [];
      let lo = null, hi = null;
      for (const k of kids) {
        roll(k);
        for (const t of [k.start, k.end]) if (t) { if (!lo || t < lo) lo = t; if (!hi || t > hi) hi = t; }
      }
      if (!r.start && lo) { r.start = lo; r.end = hi; r.point = lo === hi; r.rolled = true; }
      if (!r.start) r.undated = r.kind !== 'project';
    };
    roll(top);
    const pEnd = M.projectEnd(root);
    for (const r of rows) {
      if (r !== top && pEnd && r.end && r.end > pEnd) r.late = true;
      r.slipped = !!(r.end && r.end < today && !r.done && !r.undated && r.kind !== 'group');
    }
    top.slipped = !!pd.slipped;
    // visible time range: the project plus anything outside it, with markers
    let lo = top.start, hi = top.end;
    for (const r of rows) {
      for (const t of [r.start, r.end].concat(r.markers.map(m => m.date))) if (t) { if (!lo || t < lo) lo = t; if (!hi || t > hi) hi = t; }
    }
    // dependencies (finish → start): a link is in conflict when the follower starts on or before the day the predecessor ends
    const byId = new Map(rows.map(r => [r.id, r]));
    const deps = [];
    for (const r of rows) for (const a of r.after) {
      const p = byId.get(a);
      if (!p) continue;
      deps.push({ from: a, to: r.id, conflict: !!(p.start && r.start && r.start <= p.end), unknown: !(p.start && r.start) });
    }
    return { rows, project: top, deps, range: lo && hi ? { start: lo, end: hi } : null, today };
  }

  /**
   * New dates after dragging a bar by `delta` days. mode: 'move' | 'left' | 'right'. Returns { start, end } (for a point
   * only `end`, the date itself) or null when the drag is not allowed (no own dates, a one-date node resized, the end
   * would not stay after the start of a task period).
   */
  function drag(n, mode, delta) {
    const own = ownDates(n);
    if (!own || !Number.isInteger(delta)) return null;
    const task = !M.isProject(n);
    if (own.point) return mode === 'move' ? { start: M.addDays(own.start, delta), end: M.addDays(own.end, delta) } : null;
    let s = own.start, e = own.end;
    if (mode === 'move') { s = M.addDays(s, delta); e = M.addDays(e, delta); }
    else if (mode === 'left') s = M.addDays(s, delta);
    else if (mode === 'right') e = M.addDays(e, delta);
    else return null;
    if (task ? e <= s : e < s) return null;   // a task period needs at least two days; a project may be one day
    return { start: s, end: e };
  }

  /** Would "to starts after from" close a loop? (from already follows to, directly or through other links.) */
  function wouldCycle(ed, from, to) {
    if (from === to) return true;
    const seen = new Set(), stack = [from];
    while (stack.length) {
      const id = stack.pop();
      if (id === to) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const a of (ed.nodes[id] && ed.nodes[id].after) || []) stack.push(a);
    }
    return false;
  }
  /** The `after` list of node `n` with `predId` added or removed (a new array, or null when nothing changes). */
  function withLink(n, predId, on) {
    const cur = Array.isArray(n.after) ? n.after : [];
    if (on === cur.includes(predId)) return null;
    return on ? cur.concat(predId) : cur.filter(x => x !== predId);
  }

  /** Position helpers for drawing: days from the range start, and a date from a day offset. */
  const dayOf = (range, date) => M.daysUntil(date, range.start);
  const dateAt = (range, day) => M.addDays(range.start, day);

  const api = { schedule, ownDates, drag, wouldCycle, withLink, dayOf, dateAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OTTProject = api;
})(typeof self !== 'undefined' ? self : this);
