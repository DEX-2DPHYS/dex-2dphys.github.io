/* DTU Planner — Sticky notes: the open tasks you should do next, as notes pinned on a cork board.
   Order: late tasks first (most days late first), then criticality + urgency (deadlines lift urgency automatically), then nearest deadline, then criticality.
   Note colour = that same priority (Critical × Urgent scale); pin colour = category. */
(function () {
  'use strict';
  const S = OTT.S, C = OTT.cmd;
  const box = $('#notes');
  const LIMITS = [12, 24, 48, 0];   // 0 = all
  // priority level by criticality + urgency (2..6); 0 = not rated
  const LEVELS = [
    { lv: 6, cls: 'p6', name: 'Critical and urgent' },
    { lv: 5, cls: 'p5', name: 'Very important' },
    { lv: 4, cls: 'p4', name: 'Important' },
    { lv: 3, cls: 'p3', name: 'Some priority' },
    { lv: 2, cls: 'p2', name: 'Low priority' },
    { lv: 0, cls: 'p0', name: 'Not rated' },
  ];
  const RATE = ['', 'low', 'medium', 'high'];

  function limit() { const n = S.ui && S.ui.notesN; return LIMITS.includes(n) ? n : 24; }

  function collect() {
    const out = [];
    for (const [id, d] of S.der) {
      const n = S.ed.nodes[id];
      if (!d.leaf || d.done || n.kind) continue;
      if (d.end && d.ended && !d.slipped) continue;
      if (S.catFilter && !S.catFilter.includes(d.cat)) continue;
      if (S.focus !== 'root' && !M.isAncestor(S.ed, S.focus, id)) continue;
      const rated = d.crit != null || d.urg != null;
      out.push({ id, n, d, lv: rated ? (d.crit || 1) + (d.urg || 1) : 0 });
    }
    const days = (x) => (x.d.days == null ? 1e9 : x.d.days);
    out.sort((a, b) => ((b.d.overdue ? 1 : 0) - (a.d.overdue ? 1 : 0)) || (b.lv - a.lv) || (days(a) - days(b)) || ((b.d.crit || 0) - (a.d.crit || 0)) || OTT.title(a.n).localeCompare(OTT.title(b.n)));
    return out;
  }

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  function dateLine(d) {
    if (!d.deadline) return '<div class="sn-date none">no date</div>';
    const [y, m, dd] = d.deadline.split('-').map(Number);
    const dt = new Date(y, m - 1, dd);
    const sameYear = dt.getFullYear() === new Date().getFullYear();
    const day = dt.toLocaleDateString('en-GB', sameYear ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
    let rel = '';
    if (d.end) rel = d.now ? 'now' : d.days === 0 ? 'today' : d.days === 1 ? 'tomorrow' : d.days < 7 ? 'in ' + d.days + ' days' : '';
    else if (d.overdue) rel = (-d.days) + (d.days === -1 ? ' day' : ' days') + ' late';
    else if (d.days === 0) rel = 'today';
    else if (d.days === 1) rel = 'tomorrow';
    else if (d.days < 7) rel = 'in ' + d.days + ' days';
    const range = d.end ? OTT.fmtRange(d.deadline, d.end) : day;
    return `<div class="sn-date ${d.overdue ? 'late' : d.days != null && d.days <= 3 ? 'near' : ''}${d.deadlineOwn ? '' : ' inh'}" title="${d.deadlineOwn ? 'Deadline' : 'Deadline inherited from above'}">${E(range)}${rel ? `<span>${E(rel)}</span>` : ''}</div>`;
  }

  function note(it, i) {
    const { id, n, d, lv } = it;
    const L = LEVELS.find(x => x.lv === lv) || LEVELS[LEVELS.length - 1];
    const h = hash(id);
    const rot = ((h % 1000) / 1000 * 5 - 2.5).toFixed(2);
    const dx = ((h >>> 10) % 9) - 4, dy = ((h >>> 14) % 9) - 4;
    const path = M.pathTitles(S.ed, id).slice(0, -1);
    const tip = `${L.name}${lv ? ` — critical: ${RATE[d.crit || 1]}, urgency: ${RATE[d.urg || 1]}${!d.urgOwn && d.urg && d.deadline ? ' (from the deadline)' : ''}` : ''}\n${path.join(' › ')}\nDouble-click: show in the map`;
    return `<div class="snote ${L.cls} ${id === S.sel ? 'sel' : ''} ${S.search && S.hits.includes(id) ? 'hit' : ''} ${d.overdue ? 'late' : ''}" data-id="${id}" style="--rot:${rot}deg;--dx:${dx}px;--dy:${dy}px;--pin:${OTT.catColor(d.cat)}" title="${E(tip)}">
      <i class="sn-pin"></i><span class="sn-rank">${i + 1}</span>
      <div class="sn-title">${E(OTT.title(n))}</div>
      ${dateLine(d)}
      <div class="sn-path">${E(path.slice(-2).join(' › '))}</div></div>`;
  }

  function render() {
    const all = collect();
    const lim = limit();
    const items = lim ? all.slice(0, lim) : all;
    const counts = {};
    for (const it of all) counts[it.lv] = (counts[it.lv] || 0) + 1;
    const chips = S.settings.categories.filter(c => !c.archived).map(c => `<button class="chip ${!S.catFilter || S.catFilter.includes(c.key) ? 'on' : ''}" data-cat="${c.key}" style="--c:${c.color}"><i></i>${E(c.name)}</button>`).join('');
    const legend = LEVELS.map(L => `<span class="snleg ${L.cls}" title="${L.lv ? 'Criticality + urgency = ' + L.lv + ' (each rated 1–3)' : 'No criticality or urgency set, and no deadline close'}"><i></i>${E(L.name)} <b>${counts[L.lv] || 0}</b></span>`).join('');
    const seg = LIMITS.map(n => `<button data-lim="${n}" class="${n === lim ? 'on' : ''}">${n ? 'Top ' + n : 'All'}</button>`).join('');
    const scroll = box.querySelector('.snboard') ? box.querySelector('.snboard').scrollTop : 0;
    box.innerHTML = `<div class="sntop">
        <div class="snhead"><div class="chips"><button class="chip all ${!S.catFilter ? 'on' : ''}" data-cat="*">All</button>${chips}</div>
          <div class="seg snlim">${seg}</div></div>
        <div class="snlegend">${legend}</div>
        <div class="mhint">What to do next: open tasks without subtasks${S.focus !== 'root' ? ' in “' + E(OTT.title(S.ed.nodes[S.focus])) + '”' : ''}, late tasks first, then most critical and urgent (a deadline lifts urgency), then by date. ${lim && all.length > lim ? `Showing ${lim} of ${all.length}.` : `${all.length} notes.`} Double-click a note to find it in the map.</div></div>
      <div class="snboard">${items.length ? `<div class="sngrid">${items.map(note).join('')}</div>` : '<div class="snempty">Nothing open here. Enjoy the empty board.</div>'}</div>`;
    const b = box.querySelector('.snboard'); if (b && scroll) b.scrollTop = scroll;
  }

  box.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) {
      const k = chip.dataset.cat;
      if (k === '*') S.catFilter = null;
      else {
        const all = S.settings.categories.filter(c => !c.archived).map(c => c.key);
        let f = S.catFilter ? S.catFilter.slice() : [];
        if (e.ctrlKey || S.catFilter) { f = f.includes(k) ? f.filter(x => x !== k) : f.concat(k); }
        else f = [k];
        S.catFilter = f.length && f.length < all.length ? f : null;
      }
      return OTT.render();
    }
    const lb = e.target.closest('[data-lim]');
    if (lb) { S.ui.notesN = +lb.dataset.lim; OTT.saveUiSoon(); return OTT.render(); }
    const c = e.target.closest('.snote');
    if (c) C.select(c.dataset.id, { scroll: false });
  });
  box.addEventListener('dblclick', (e) => {
    const c = e.target.closest('.snote');
    if (c) { C.reveal(c.dataset.id); OTT.setView('map'); C.select(c.dataset.id); }
  });
  box.addEventListener('contextmenu', (e) => { const c = e.target.closest('.snote'); if (c) { e.preventDefault(); OTT.contextMenu(e.clientX, e.clientY, c.dataset.id); } });

  function scrollTo(id) { const c = box.querySelector(`.snote[data-id="${CSS.escape(id || '')}"]`); if (c) c.scrollIntoView({ block: 'nearest' }); }
  function navigate(key) {
    const notes = $$('.snote', box);
    if (!notes.length) return;
    const ids = notes.map(c => c.dataset.id);
    const i = ids.indexOf(S.sel);
    if (i < 0 || key === 'Home') return C.select(ids[0]);
    if (key === 'ArrowRight') return C.select(ids[Math.min(ids.length - 1, i + 1)]);
    if (key === 'ArrowLeft') return C.select(ids[Math.max(0, i - 1)]);
    // up / down: the note in the row above / below, nearest in x
    const r = notes[i].getBoundingClientRect(), cx = r.left + r.width / 2;
    let best = null, bd = Infinity;
    for (const el of notes) {
      const q = el.getBoundingClientRect();
      const below = q.top > r.top + r.height / 2, above = q.bottom < r.top + r.height / 2;
      if ((key === 'ArrowDown' && !below) || (key === 'ArrowUp' && !above)) continue;
      const dist = Math.abs(q.top - r.top) * 4 + Math.abs(q.left + q.width / 2 - cx);
      if (dist < bd) { bd = dist; best = el; }
    }
    if (best) C.select(best.dataset.id);
  }
  OTT.views.notes = { render, scrollTo, navigate };
})();
