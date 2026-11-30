/* DTU Planner — requests and notes from the phone app: the bar, the toolbar badge and the review window.
   Nothing from the phone changes the tree until it is approved here; approving = a normal undoable edit. */
(function () {
  'use strict';
  const S = OTT.S, C = OTT.cmd, D = OTT.dialogs;
  let counts = { total: 0, captures: 0, changes: 0 };
  let laterAt = -1;             // "Later": hide the bar until more items arrive than there were then
  let dlg = null;               // review window while open
  let items = [];               // requests shown in it
  const made = new Map();       // request id -> node id created from it (this session)
  const plural = (k, w, ws) => k + ' ' + (k === 1 ? w : (ws || w + 's'));

  OTT.phone = { counts: () => counts, review, refresh };

  // ---------- bar + badge ----------
  function summary(c) {
    const parts = [];
    if (c.changes) parts.push(plural(c.changes, 'suggestion'));
    if (c.captures) parts.push(plural(c.captures, 'note'));
    return parts.join(' and ');
  }
  function showBar() {
    const bar = $('#phonebar');
    if (!bar) return;
    const show = counts.total > 0 && counts.total > laterAt && !dlg;
    bar.hidden = !show;
    if (show) $('#phtext').textContent = 'From your phone: ' + summary(counts) + '. ';
    const tb = $('[data-t="phone"]');
    if (tb) { tb.dataset.count = counts.total || ''; tb.classList.toggle('attn', counts.total > 0); }
  }
  OTT.phone.showBar = showBar;
  async function refresh() {
    try { const s = await ott.phoneStatus(); if (s && s.counts) counts = s.counts; } catch (_) {}
    showBar();
  }
  ott.on('phone:requests', (c) => {
    counts = c || counts;
    if (counts.total <= laterAt) laterAt = Math.min(laterAt, counts.total - 1);
    showBar();
    if (dlg) load();
  });
  $('#phgo').addEventListener('click', () => review());
  $('#phlater').addEventListener('click', () => { laterAt = counts.total; showBar(); });
  setTimeout(refresh, 1500);

  // ---------- helpers ----------
  const fmtWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const stamp = (iso) => { const d = new Date(iso); if (isNaN(d)) return M.todayStr(); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
  const pathOf = (id) => S.ed.nodes[id] ? M.pathTitles(S.ed, id).join(' › ') : '';
  const exists = (id) => !!(id && S.ed.nodes[id]);
  function parentOf(r) {
    if (r.parent && exists(r.parent)) return r.parent;
    if (r.parentReq && made.has(r.parentReq) && exists(made.get(r.parentReq))) return made.get(r.parentReq);
    if (r.parentResolved && exists(r.parentResolved)) return r.parentResolved;
    return null;
  }
  const capTitle = (r) => {
    const first = String(r.text || '').trim().split(/\r?\n/)[0].trim();
    if (first) return first.slice(0, 120);
    return (r.capture === 'photo' ? 'Photo' : r.capture === 'voice' ? 'Voice memo' : 'Note') + ' ' + stamp(r.created);
  };
  const capRest = (r) => { const t = String(r.text || '').trim(); const i = t.indexOf('\n'); return i < 0 ? '' : t.slice(i + 1).trim(); };
  const catName = (id) => { const d = OTT.d(id); return OTT.catOf(d.cat).name; };

  // ---------- the review window ----------
  async function review() {
    laterAt = counts.total;
    dlg = D.open(`<header><h2>${ICON('phone')} From your phone</h2><p>Nothing is in the tree until you approve it here. Approving is an ordinary change you can undo (Ctrl+Z).</p><button class="dx" data-close>${ICON('x')}</button></header>
      <div class="dbody phrev"><div id="phlist"><p class="hint">Loading…</p></div></div>
      <footer><span class="hint" id="phfoot"></span><span class="grow"></span><button id="phall">Approve all suggestions</button><button class="primary" data-close>Close</button></footer>`, 'wide phonerev', () => { dlg = null; showBar(); });
    $('#phall', dlg).onclick = approveAll;
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('input', onInput);
    await load();
  }

  async function load() {
    if (!dlg) return;
    items = await ott.phoneList();
    if (!Array.isArray(items)) items = [];
    render();
  }

  function render() {
    if (!dlg) return;
    const box = $('#phlist', dlg);
    const changes = items.filter(r => r.kind !== 'capture'), caps = items.filter(r => r.kind === 'capture');
    // suggestions made under other suggestions are shown below them
    const byParentReq = new Map();
    for (const r of changes) if (r.kind === 'node' && r.parentReq && items.some(x => x.id === r.parentReq)) { if (!byParentReq.has(r.parentReq)) byParentReq.set(r.parentReq, []); byParentReq.get(r.parentReq).push(r); }
    const nested = new Set([...byParentReq.values()].flat().map(r => r.id));
    const tree = (r, depth) => card(r, depth) + (byParentReq.get(r.id) || []).map(c => tree(c, depth + 1)).join('');
    let h = '';
    if (!items.length) h = `<p class="phempty">${ICON('check')} Nothing waiting. New suggestions and notes from the phone show up here.</p>`;
    if (changes.length) h += `<h4>Suggested changes <span>${changes.length}</span></h4>` + changes.filter(r => !nested.has(r.id)).map(r => tree(r, 0)).join('');
    if (caps.length) h += `<h4>Notes, photos and voice memos <span>${caps.length}</span></h4>` + caps.map(r => card(r, 0)).join('');
    box.innerHTML = h;
    $('#phall', dlg).disabled = !changes.some(ready);
    $('#phfoot', dlg).textContent = items.length ? plural(items.length, 'item') + ' waiting' : '';
    for (const r of caps) if (r.file) loadMedia(r);
  }

  function ready(r) {
    if (r.kind === 'stage') return exists(r.node) && OTT.d(r.node).leaf && S.ed.nodes[r.node].stage !== r.stage;
    if (r.kind === 'step') { const s = stepOf(r); return !!s && !!s.done !== r.done; }
    if (r.kind === 'node') return !!parentOf(r) && !!String(r.title || '').trim();
    return false;
  }
  const stepOf = (r) => exists(r.node) ? (S.ed.nodes[r.node].timeline || []).find(s => s.id === r.step) || null : null;

  function card(r, depth) {
    const meta = `<span class="phmeta">${E(fmtWhen(r.created))}${r.edition && S.ed && r.edition !== S.ed.id ? ' · made in edition ' + E(r.edition) : ''}</span>`;
    let body = '', acts = '', warn = '';
    if (r.kind === 'stage') {
      const n = S.ed.nodes[r.node];
      if (!n) warn = 'This task is no longer in the tree.';
      else if (!OTT.d(r.node).leaf) warn = 'This task has subtasks now, so its progress comes from them.';
      else if (n.stage === r.stage) warn = 'Already ' + M.STAGES[r.stage] + ' — nothing to change.';
      else if (r.base.stage != null && r.base.stage !== n.stage) warn = 'Changed on the PC since: the phone saw ' + M.STAGES[r.base.stage] + ', now ' + M.STAGES[n.stage] + '.';
      body = `<div class="phwhat">${ICON('check')} Progress: <b>${E(n ? OTT.title(n) : r.base.title || '(gone)')}</b> ${n ? '<span class="phfrom">' + E(M.STAGES[n.stage]) + '</span> → ' : '→ '}<span class="phto">${E(M.STAGES[r.stage])}</span></div>${n ? `<div class="phpath">${E(pathOf(r.node))}</div>` : ''}`;
      acts = `<button class="primary" data-ph="approve" ${ready(r) ? '' : 'disabled'}>Approve</button><button data-ph="reject">Reject</button>`;
    } else if (r.kind === 'step') {
      const n = S.ed.nodes[r.node], s = stepOf(r);
      if (!n) warn = 'This task is no longer in the tree.';
      else if (!s) warn = 'This timeline step is no longer there.';
      else if (!!s.done === r.done) warn = 'Already ' + (r.done ? 'done' : 'open') + ' — nothing to change.';
      body = `<div class="phwhat">${ICON('steps')} Timeline step <b>${E(s ? M.stepTitle(s) : r.base.title)}</b>${s ? ' (' + E(OTT.fmtDate(s.date)) + ')' : ''} → <span class="phto${r.done ? '' : ' undo'}">${r.done ? 'done' : 'not done'}</span></div><div class="phpath">${E(n ? pathOf(r.node) : r.base.task)}</div>`;
      acts = `<button class="primary" data-ph="approve" ${ready(r) ? '' : 'disabled'}>Approve</button><button data-ph="reject">Reject</button>`;
    } else if (r.kind === 'node') {
      const pid = parentOf(r);
      const waiting = !pid && r.parentReq && items.some(x => x.id === r.parentReq);
      if (!pid) warn = waiting ? 'Approve the suggestion above first, or choose another place.' : r.parentRejected ? 'The suggestion it was under was turned down — choose a place, or reject.' : 'The place it was suggested under is no longer in the tree — choose a place, or reject.';
      const where = pid ? E(pathOf(pid)) : r.basePath && r.basePath.length ? '<s>' + E(r.basePath.join(' › ')) + '</s>' : '—';
      body = `<div class="phwhat">${ICON('plus')} New ${pid && M.childKind(S.ed, pid) === 'person' ? 'person' : pid && M.childKind(S.ed, pid) === 'group' ? 'group' : 'task'}</div>
        <div class="phedit"><input data-f="title" value="${E(r.title)}" placeholder="Title"><label>Deadline <input type="date" data-f="deadline" value="${E(r.deadline || '')}"></label></div>
        ${r.notes ? `<div class="phnotes">${E(r.notes)}</div>` : ''}
        <div class="phpath">Under: ${where} <button class="linkbtn" data-ph="place">${pid ? 'Change…' : 'Choose…'}</button></div><div class="phpick" hidden></div>`;
      acts = `<button class="primary" data-ph="approve" ${ready(r) ? '' : 'disabled'}>Approve</button><button data-ph="reject">Reject</button>`;
    } else {
      const about = r.about && exists(r.about) ? r.about : null;
      const target = r._target && exists(r._target) ? r._target : about;
      const icon = r.capture === 'photo' ? 'camera' : r.capture === 'voice' ? 'mic' : 'note';
      const kindName = r.capture === 'photo' ? 'Photo' : r.capture === 'voice' ? 'Voice memo' + (r.duration ? ' (' + Math.round(r.duration) + ' s)' : '') : 'Note';
      body = `<div class="phwhat">${ICON(icon)} ${kindName}${r.about && !about ? ' <span class="phmeta">(was about “' + E(r.aboutTitle) + '”, no longer in the tree)</span>' : ''}</div>
        ${r.file ? `<div class="phmedia" data-media="${E(r.id)}"><span class="hint">Loading ${r.capture === 'photo' ? 'photo' : 'recording'}…</span></div>` : ''}
        ${r.text ? `<div class="phnotes">${E(r.text)}</div>` : ''}
        <div class="phpath">${target ? 'Task / place: <b>' + E(pathOf(target)) + '</b>' : 'No task chosen'} <button class="linkbtn" data-ph="place">${target ? 'Change…' : 'Choose…'}</button></div><div class="phpick" hidden></div>`;
      const dis = target ? '' : 'disabled';
      acts = `<button class="primary" data-ph="attach" ${dis} title="${r.file ? 'Copy the file into the tree folder and attach it' : 'Add the text to the notes'} of the chosen task">${r.file ? 'Attach to task' : 'Add to its notes'}</button><button data-ph="task" ${dis} title="New task under the chosen place">New task</button><button data-ph="info" ${dis} title="Information note under the chosen place">Info note</button><button data-ph="dismiss">Dismiss</button>`;
    }
    return `<div class="phcard${depth ? ' sub' : ''}" data-id="${E(r.id)}" style="${depth ? 'margin-left:' + (depth * 22) + 'px' : ''}">${body}${warn ? `<div class="phwarn">${ICON('warn')} ${E(warn)}</div>` : ''}<div class="phacts">${meta}<span class="grow"></span>${acts}</div></div>`;
  }

  async function loadMedia(r) {
    const el = dlg && dlg.querySelector(`[data-media="${CSS.escape(r.id)}"]`);
    if (!el) return;
    const m = await ott.phoneMedia(r.id);
    if (!dlg || !el.isConnected) return;
    if (!m || m.error || !m.url) { el.innerHTML = '<span class="hint bad">The file could not be read.</span>'; return; }
    if (m.mime.startsWith('image/')) el.innerHTML = `<img src="${m.url}" alt="" data-ph="zoom" title="Click to enlarge">`;
    else el.innerHTML = `<audio controls preload="metadata" src="${m.url}"></audio>`;
  }

  const itemOf = (el) => { const c = el.closest('.phcard'); return c ? items.find(r => r.id === c.dataset.id) : null; };

  function onInput(e) {
    const r = itemOf(e.target); if (!r) return;
    const f = e.target.dataset.f;
    if (f === 'title') r.title = e.target.value;
    if (f === 'deadline') r.deadline = e.target.value || null;
    if (f === 'q') pickList(e.target.closest('.phpick'), r, e.target.value);
    if (f === 'title') { const b = e.target.closest('.phcard').querySelector('[data-ph="approve"]'); if (b) b.disabled = !ready(r); }
  }

  async function onClick(e) {
    const b = e.target.closest('[data-ph]'); if (!b) return;
    const act = b.dataset.ph;
    if (act === 'zoom') { const z = document.createElement('div'); z.className = 'phzoom'; z.innerHTML = `<img src="${b.src}" alt="">`; z.onclick = () => z.remove(); dlg.appendChild(z); return; }
    const r = itemOf(b); if (!r) return;
    if (act === 'place') { const p = b.closest('.phcard').querySelector('.phpick'); p.hidden = !p.hidden; if (!p.hidden) { p.innerHTML = `<input data-f="q" placeholder="Type to find a task or category…" spellcheck="false"><div class="phres"></div>`; pickList(p, r, ''); p.querySelector('input').focus(); } return; }
    if (act === 'pickto') {
      const id = b.dataset.node;
      if (r.kind === 'node') { r.parent = id; r.parentReq = null; r.parentResolved = null; } else r._target = id;
      render(); return;
    }
    b.disabled = true;
    try {
      if (act === 'approve') await approve(r);
      else if (act === 'reject') await finish(r, { status: 'rejected' });
      else if (act === 'dismiss') await finish(r, { status: 'dismissed' });
      else if (act === 'attach' || act === 'task' || act === 'info') await useCapture(r, act);
    } catch (err) { OTT.toast('Could not apply: ' + err.message, 'error', 6000); b.disabled = false; }
  }

  function pickList(box, r, q) {
    const k = String(q || '').trim().toLowerCase();
    const out = [];
    for (const id of Object.keys(S.ed.nodes)) {
      const n = S.ed.nodes[id];
      if (n.kind === 'root' || n.kind === 'info') continue;
      if (r.kind === 'node' && n.kind !== 'category' && n.kind !== 'group' && OTT.d(id).done) continue;
      const p = M.pathTitles(S.ed, id).join(' › ');
      if (k && !p.toLowerCase().includes(k)) continue;
      out.push([id, p, n.kind === 'category' ? 0 : 1, p.length]);
      if (out.length > 400) break;
    }
    out.sort((a, b) => a[2] - b[2] || a[3] - b[3]);
    $('.phres', box).innerHTML = out.slice(0, 14).map(([id, p]) => `<button data-ph="pickto" data-node="${E(id)}"><span class="dot" style="background:${OTT.catColor(OTT.d(id).cat)}"></span>${E(p)}</button>`).join('') || '<span class="hint">No match</span>';
  }

  async function finish(r, result) {
    const res = await ott.phoneFinish(r.id, result);
    if (res && res.error) OTT.toast(res.error, 'warn', 6000);
    items = items.filter(x => x.id !== r.id);
    counts = { total: items.length, captures: items.filter(x => x.kind === 'capture').length, changes: items.filter(x => x.kind !== 'capture').length };
    laterAt = counts.total;
    render(); showBar();
  }

  /** Apply one suggested change. Returns true when it went into the tree. */
  async function approve(r, quiet) {
    if (!ready(r)) return false;
    if (r.kind === 'stage') {
      OTT.tx('From phone: ' + M.STAGES[r.stage] + ' — ' + OTT.title(S.ed.nodes[r.node]), (c) => { c.touch(r.node).stage = r.stage; });
      await finish(r, { status: 'approved', nodeId: r.node });
    } else if (r.kind === 'step') {
      const s = stepOf(r);
      const patch = { done: r.done };
      if (r.done && s.todos && s.todos.length) patch.todos = s.todos.map(t => Object.assign({}, t, { done: true }));
      C.setStep(r.node, r.step, patch, 'From phone: ' + (r.done ? 'done: ' : 'reopen: ') + M.stepTitle(s));
      await finish(r, { status: 'approved', nodeId: r.node });
    } else if (r.kind === 'node') {
      const pid = parentOf(r);
      const title = String(r.title).trim();
      const kind = M.childKind(S.ed, pid);
      let newId = null;
      OTT.tx('From phone: add “' + title + '”', (c) => {
        if (kind === 'person') {
          OTT.createPerson(title, c, pid);
          newId = c.touch(pid).children[c.touch(pid).children.length - 1];
          const n = c.touch(newId);
          if (r.deadline) n.deadline = r.deadline;
          if (r.notes) n.notes = r.notes;
          return;
        }
        const par = c.touch(pid);
        const n = M.newNode({ parent: pid, title, notes: r.notes || '', deadline: r.deadline || null });
        if (kind) n.kind = kind;
        c.add(n); par.children.push(n.id); par.collapsed = false;
        newId = n.id;
      });
      made.set(r.id, newId);
      await finish(r, { status: 'approved', nodeId: newId, title, deadline: r.deadline || null, parent: pid });
    }
    if (!quiet) OTT.toast('Approved — Ctrl+Z undoes it', 'info', 2500);
    return true;
  }

  async function approveAll() {
    let n = 0;
    // in order: a suggestion made under another one comes after it, so its parent exists by then
    for (const r of items.filter(x => x.kind !== 'capture').slice()) {
      const cur = items.find(x => x.id === r.id);
      if (cur && ready(cur)) { if (await approve(cur, true)) n++; }
    }
    OTT.toast(n ? plural(n, 'suggestion') + ' approved — Ctrl+Z undoes them one by one' : 'Nothing could be approved automatically (see the notes on each item)', n ? 'info' : 'warn', 4000);
  }

  /** A note, photo or voice memo: attach to the chosen task, or make a new task / info note under it. */
  async function useCapture(r, how) {
    const target = (r._target && exists(r._target)) ? r._target : (r.about && exists(r.about) ? r.about : null);
    if (!target) return;
    const tn = S.ed.nodes[target];
    if (how !== 'attach' && tn.kind === 'info') return OTT.toast('An information note cannot hold items — choose its parent instead.', 'warn');
    let rec = null;
    const nice = (r.capture === 'photo' ? 'Photo ' : r.capture === 'voice' ? 'Voice memo ' : 'Note ') + new Date(r.created || Date.now()).toISOString().slice(0, 16).replace('T', ' ').replace(':', '');
    let nodeId = target;
    if (how === 'attach') {
      if (r.file) {
        rec = await ott.phoneImport(r.id, { id: target, title: tn.title, category: catName(target) }, nice);
        if (!rec || rec.error) throw new Error((rec && rec.error) || 'copy failed');
      }
      OTT.tx('From phone: ' + (r.file ? (r.capture === 'photo' ? 'photo' : 'voice memo') : 'note') + ' on “' + OTT.title(tn) + '”', (c) => {
        const x = c.touch(target);
        if (rec) x.attachments = x.attachments.concat([rec]);
        if (String(r.text || '').trim()) x.notes = (x.notes ? x.notes.replace(/\s+$/, '') + '\n\n' : '') + 'Phone, ' + stamp(r.created) + ': ' + String(r.text).trim();
      });
    } else {
      const title = capTitle(r);
      const notes = r.file ? String(r.text || '').trim() : capRest(r);
      const kind = how === 'info' ? 'info' : null;
      let tmpId = M.uid();
      if (r.file) {
        rec = await ott.phoneImport(r.id, { id: tmpId, title, category: catName(target) }, nice);
        if (!rec || rec.error) throw new Error((rec && rec.error) || 'copy failed');
      }
      OTT.tx('From phone: ' + (kind ? 'info note' : 'task') + ' “' + title + '”', (c) => {
        const par = c.touch(target);
        const n = M.newNode({ id: tmpId, parent: target, title, notes });
        if (kind) n.kind = kind;
        if (rec) n.attachments = [rec];
        c.add(n); par.children.push(n.id); par.collapsed = false;
      });
      nodeId = tmpId;
    }
    await finish(r, { status: 'approved', use: how, nodeId });
    OTT.toast('Done — Ctrl+Z undoes it' + (rec ? ' (the copied file stays in the tree folder)' : ''), 'info', 3000);
  }
})();
