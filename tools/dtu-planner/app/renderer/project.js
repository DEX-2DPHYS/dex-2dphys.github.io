/* DTU Planner — projects. A project is an ordinary subcategory (kind 'group') that carries a `project` block
   {start, end, status, funder, grantNo, home, logo}; its dates live there, never in deadline/end (see shared/model.js).
   This file holds the commands (Make project / Not a project), the project part of the inspector, and the small
   helpers the map and the inspector use. Dates, urgency and reminders are computed in shared/model.js. */
(function () {
  'use strict';
  const S = OTT.S, C = OTT.cmd;
  const STATUS = ['planned', 'active', 'on hold', 'done'];
  const LOGO_MAX_PX = 128, LOGO_MAX_CHARS = 40000;   // the logo is stored inside the edition as a data URI

  const tx = (label, fn) => OTT.tx(label, fn);
  const node = (id) => S.ed.nodes[id];

  /** Only groups below a category, with nothing but groups between (never under a task, never in People). */
  function placeOk(id) {
    for (let n = node(node(id).parent); n; n = node(n.parent)) {
      if (n.kind === 'category') return n.id !== M.PEOPLE_CAT;
      if (n.kind !== 'group') return false;
    }
    return false;
  }
  /** Why a node cannot become a project (or '' when it can). */
  function whyNot(id) {
    const n = node(id);
    if (!n || n.kind === 'root' || n.kind === 'category') return 'Pick a task or subcategory.';
    if (M.isProject(n)) return 'This already is a project.';
    if (n.kind && n.kind !== 'group') return 'Only a task or a subcategory can become a project.';
    if (M.inPeople(S.ed, id)) return 'Nothing in People can be a project.';
    if (!placeOk(id)) return 'A project must sit directly in a category or a subcategory, not inside a task.';
    return '';
  }
  C.canMakeProject = (id) => !whyNot(id);

  C.makeProject = (id) => {
    id = id || S.sel;
    const why = whyNot(id);
    if (why) return OTT.toast(why, 'warn');
    const today = M.todayStr();
    tx('Make project', (c) => {
      const x = c.touch(id);
      x.kind = 'group';
      const p = Object.assign({ status: 'active' }, x.project || {});   // a block kept from an earlier project is reused
      // dates the node carried itself move into the project (they must not stay in deadline/end: a period hands its start to its tasks)
      if (x.deadline && !p.start && !p.end) {
        if (x.end) { p.start = x.deadline; p.end = x.end; } else { p.end = x.deadline; if (x.deadline > today) p.start = today; }
      }
      if (!p.start && !p.end) p.start = today;
      delete x.deadline; delete x.end;
      x.project = p;
    });
    S.sel = id;
    OTT.toast('“' + OTT.title(node(id)) + '” is now a project — set its end date in the details.', 'info', 5000);
  };

  C.removeProject = (id) => {
    id = id || S.sel;
    const n = node(id);
    if (!n || !M.isProject(n)) return;
    tx('Not a project', (c) => {
      const x = c.touch(id);
      delete x.project;
      if (x.timeline) x.timeline = x.timeline.map(s => { if (!s.type && !s.ref) return s; const t = Object.assign({}, s); delete t.type; delete t.ref; return t; });   // milestones become plain steps again (undo brings them back)
    });
    OTT.toast('“' + OTT.title(node(id)) + '” is an ordinary subcategory again (Ctrl+Z brings the project back).', 'info', 5000);
  };

  // ---------- inspector ----------
  function elapsedText(d) {
    const h = M.projectHealth(d);
    if (!h) return '';
    const word = { ok: 'on track', watch: 'a little behind', late: 'behind' }[h.state];
    const prog = h.progress == null ? 'no tasks yet' : Math.round(h.progress * 100) + '% of the work done';
    return `<div class="hint ${h.state === 'ok' ? '' : h.state === 'late' ? 'bad' : 'warn'}"><span class="phealth ${h.state}"></span>${Math.round(h.elapsed * 100)}% of the time gone · ${prog} · <b>${word}</b></div>`;
  }

  /** The project part of the inspector (replaces the Date / Period section). `h` = {dateField, section} from the inspector. */
  function section(n, d, id, h) {
    const p = n.project;
    const col = (k, label, ph, extra) => `<div class="irow"><label>${label}</label><input data-f="p${k}" value="${E(p[k] || '')}" placeholder="${ph || ''}" spellcheck="false">${extra || ''}</div>`;
    let b = `<div class="irow dates">${h.dateField('data-f="pstart"', p.start, 'start')}<span class="dto">to</span>${h.dateField('data-f="pend"', p.end, 'end')}</div>`;
    const lab = M.projectLabel(d);
    if (!p.end) b += `<div class="hint warn">Without an end date the project has no deadline: tasks inside it get no date from it.</div>`;
    else if (lab) b += `<div class="hint ${d.slipped ? 'bad' : ''}">${E(lab)}${d.slipped ? ' — the end date has passed and the project is not done.' : ''}</div>`;
    b += elapsedText(d);
    b += `<div class="irow"><label>Status</label><select data-f="pstatus">${STATUS.map(s => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></div>`;
    b += col('funder', 'Funder', 'e.g. Novo Nordisk Fonden');
    b += col('grantNo', 'Grant no.', '');
    b += col('home', 'Web page', 'https://…', `<button class="mini" data-act="proj-home" title="Open the web page">${ICON('ext')}</button>`);
    b += `<div class="irow"><label>Logo</label>${p.logo ? `<img class="plogo" src="${E(p.logo)}" alt="">` : ''}<button class="mini txt" data-act="proj-logo">${p.logo ? 'Change…' : 'Choose…'}</button>${p.logo ? '<button class="mini txt" data-act="proj-nologo">Remove</button>' : ''}</div>`;
    b += `<div class="irow btns"><button class="lnk" data-act="proj-off" title="Keep it as a subcategory, without the project dates">Not a project</button></div>`;
    b += `<div class="hint">Tasks inside inherit the project end as their deadline. Add milestones and deliverables as <b>steps</b> in the Timeline below (choose the kind per step).</div>`;
    return h.section('Project', b, 'projsec');
  }

  // ---------- dependencies ("starts after …") ----------
  /** Inspector section for a node inside a project: what it waits for, and a picker to add one. Conflicts are shown in red. */
  function afterSection(n, d, id, h) {
    const root = d.isProject ? id : d.inProject;
    if (!root) return '';
    const cur = Array.isArray(n.after) ? n.after.filter(x => node(x)) : [];
    const mine = new Set(M.subtreeIds(S.ed, id));
    for (let a = node(id).parent; a; a = node(a).parent) mine.add(a);   // nor for the group it sits in
    const own = n.deadline || (M.isProject(n) ? n.project.start : null);
    const chips = cur.map(a => {
      const p = node(a), pe = (S.der.get(a) || {}).pEnd || p.end || p.deadline, bad = own && pe && own <= pe;
      return `<span class="achip ${bad ? 'bad' : ''}" title="${bad ? 'Starts on or before the day this ends' : ''}">${E(OTT.title(p))}${pe ? ' <i>ends ' + E(OTT.fmtDate(pe)) + '</i>' : ''}<button class="mini" data-act="unafter" data-pred="${E(a)}" title="Remove this link">×</button></span>`;
    }).join('');
    const cands = M.subtreeIds(S.ed, root).filter(x => x !== root && !mine.has(x) && !cur.includes(x) ).filter(x => { const k = node(x).kind; return (!k || k === 'group') && !M.inPeople(S.ed, x); }).filter(x => !OTTProject.wouldCycle(S.ed, x, id));
    const opt = cands.slice(0, 200).map(x => `<option value="${E(x)}">${E('  '.repeat(Math.max(0, M.pathTitles(S.ed, x).length - M.pathTitles(S.ed, root).length - 1)) + OTT.title(node(x)))}</option>`).join('');
    const body = (chips ? `<div class="achips">${chips}</div>` : '') + (opt ? `<div class="irow"><label>Starts after</label><select data-f="addafter"><option value="">Add…</option>${opt}</select></div>` : (chips ? '' : '<div class="hint">Nothing else to wait for in this project.</div>')) + '<div class="hint">A link means: this cannot start before the other has ended. Shown as arrows in the Gantt view; nothing moves by itself.</div>';
    return h.section('After', body, 'aftersec');
  }

  // ---------- edits ----------
  function setProject(id, label, fn) {
    tx(label, (c) => { const x = c.touch(id); x.project = Object.assign({}, x.project); fn(x.project); });
  }
  function setDate(id, which, iso) {
    const p = (node(id) || {}).project;
    if (!p) return;
    if (iso && which === 'end' && p.start && iso < p.start) return OTT.toast('The end must not be before the start (' + OTT.dmy(p.start) + ').', 'warn');
    if (iso && which === 'start' && p.end && iso > p.end) return OTT.toast('The start must not be after the end (' + OTT.dmy(p.end) + ').', 'warn');
    setProject(id, which === 'start' ? 'Project start' : 'Project end', (q) => { if (iso) q[which] = iso; else delete q[which]; });
  }
  function setField(id, key, value) {
    const v = String(value == null ? '' : value).trim();
    if (key === 'status' && !STATUS.includes(v)) return;
    let val = v;
    if (key === 'home' && v) {
      val = /^https?:\/\//i.test(v) ? v : 'https://' + v;
      let u = null;
      try { u = new URL(val); } catch (_) { /* not an address */ }
      if (!u || !/^https?:$/.test(u.protocol) || !/^[^\s]+\.[^\s.]+$|^localhost$/i.test(u.hostname)) return OTT.toast('That is not a web address (like https://example.org).', 'warn');
    }
    setProject(id, 'Project ' + key, (q) => { if (val) q[key] = val; else delete q[key]; });
  }

  /** Read an image, shrink it to at most 128 px and keep it as a data URI (the app only allows images from itself and data:). */
  function pickLogo(id) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/svg+xml,image/webp,image/gif';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onerror = () => OTT.toast('Could not read that file.', 'error');
      rd.onload = () => {
        const img = new Image();
        img.onerror = () => OTT.toast('That file is not an image the app can show.', 'warn');
        img.onload = () => {
          const k = Math.min(1, LOGO_MAX_PX / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          const cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round((img.naturalWidth || LOGO_MAX_PX) * k)); cv.height = Math.max(1, Math.round((img.naturalHeight || LOGO_MAX_PX) * k));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          let data = cv.toDataURL('image/png');
          if (data.length > LOGO_MAX_CHARS) data = cv.toDataURL('image/jpeg', 0.85);
          if (data.length > LOGO_MAX_CHARS) return OTT.toast('That logo is too detailed to store. Try a simpler or smaller picture.', 'warn');
          setProject(id, 'Project logo', (q) => { q.logo = data; });
        };
        img.src = String(rd.result);
      };
      rd.readAsDataURL(f);
    });
    inp.click();
  }

  /** Clicks on the project buttons (data-act="proj-…"); returns true when handled. */
  function act(a, id, pred) {
    const n = node(id);
    if (!n) return false;
    if (a === 'toproject') { C.makeProject(id); return true; }
    if (a === 'unafter') { OTT.project.link(pred, id, false); return true; }
    if (!n.project) return false;
    if (a === 'proj-off') { C.removeProject(id); return true; }
    if (a === 'proj-logo') { pickLogo(id); return true; }
    if (a === 'proj-nologo') { setProject(id, 'Remove logo', (q) => { delete q.logo; }); return true; }
    if (a === 'proj-home') {
      const u = n.project.home;
      if (u) ott.openAttachment({ kind: 'url', url: u }).then(r => { if (r && r.error) OTT.toast(r.error, 'error'); });
      else OTT.toast('Type the web address first.', 'info');
      return true;
    }
    return false;
  }

  OTT.project = Object.assign(OTT.project || {}, { section, afterSection, act, setDate, setField, whyNot, STATUS });
})();
