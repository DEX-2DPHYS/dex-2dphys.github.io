/* MindPlanner — link to the phone app (a web page on the DEX site, see phone/).
   The phone app logs in to Dropbox with access to its own app folder only (Dropbox\Apps\DTU Planner: the Dropbox app keeps its registered name after the rename).
   - The desktop keeps a copy of the open edition there (tree/), which the phone reads and draws itself.
   - The phone never writes the tree. It leaves requests (progress, ticked steps, suggested nodes) and
     captures (note, photo, voice memo) as one file each in requests/. The desktop lists them for review;
     approved ones become normal undoable edits, and every handled request moves to requests/done/. */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const M = require('../shared/model.js');
const { atomicWrite } = require('./store.js');

const REQ_TYPE = 'dtuplanner-request';
const KINDS = ['stage', 'step', 'node', 'capture'];
const CAPTURES = ['note', 'photo', 'voice'];
const DONE_KEEP_DAYS = 30;
const MEDIA_MAX = 40 * 1024 * 1024;
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.heic': 'image/heic', '.webp': 'image/webp', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };

/** Dropbox creates the app folder as Dropbox\Apps\<app name> when the phone logs in for the first time. */
function detectPhoneDir(dropboxRoot, appName) {
  if (!dropboxRoot) return null;
  const apps = path.join(dropboxRoot, 'Apps');
  try {
    const want = String(appName || 'DTU Planner').toLowerCase();
    const dirs = fs.readdirSync(apps, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
    const hit = dirs.find(d => d.toLowerCase() === want) || dirs.find(d => d.toLowerCase().startsWith(want));
    return hit ? path.join(apps, hit) : null;
  } catch (_) { return null; }
}

const str = (v, max) => (v == null ? '' : String(v)).slice(0, max || 500);
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v) => typeof v === 'string' && /^[\w.-]{1,80}$/.test(v);

/** Clean a request read from the phone folder; returns null when it is not one of ours. */
function sanitize(raw, fileName) {
  if (!raw || raw.type !== REQ_TYPE || !KINDS.includes(raw.kind)) return null;
  const r = {
    type: REQ_TYPE, v: 1, id: isId(raw.id) ? raw.id : path.basename(fileName, '.json'), kind: raw.kind,
    created: str(raw.created, 40), device: str(raw.device, 80), edition: str(raw.edition, 40),
  };
  if (raw.kind === 'stage') {
    if (!isId(raw.node)) return null;
    r.node = raw.node; r.stage = Math.max(0, Math.min(M.STAGE_MAX, Math.round(+raw.stage || 0)));
    r.base = { stage: raw.base && Number.isFinite(+raw.base.stage) ? +raw.base.stage : null, title: str(raw.base && raw.base.title, 300) };
  } else if (raw.kind === 'step') {
    if (!isId(raw.node) || !isId(raw.step)) return null;
    r.node = raw.node; r.step = raw.step; r.done = !!raw.done;
    r.base = { done: !!(raw.base && raw.base.done), title: str(raw.base && raw.base.title, 300), task: str(raw.base && raw.base.task, 300) };
  } else if (raw.kind === 'node') {
    r.title = str(raw.title, 300).trim();
    if (!r.title) return null;
    r.parent = isId(raw.parent) ? raw.parent : null;
    r.parentReq = isId(raw.parentReq) ? raw.parentReq : null;
    if (!r.parent && !r.parentReq) return null;
    r.deadline = isDate(raw.deadline) ? raw.deadline : null;
    r.notes = str(raw.notes, 20000);
    r.basePath = Array.isArray(raw.basePath) ? raw.basePath.slice(0, 12).map(x => str(x, 200)) : [];
  } else if (raw.kind === 'capture') {
    if (!CAPTURES.includes(raw.capture)) return null;
    r.capture = raw.capture;
    r.text = str(raw.text, 20000);
    r.file = typeof raw.file === 'string' && /^[\w.-]{1,120}$/.test(raw.file) ? raw.file : null;
    r.mime = str(raw.mime, 60);
    r.duration = Number.isFinite(+raw.duration) ? +raw.duration : null;
    r.about = isId(raw.about) ? raw.about : null;
    r.aboutTitle = str(raw.aboutTitle, 300);
    if (r.capture !== 'note' && !r.file) return null;
    if (r.capture === 'note' && !r.text.trim()) return null;
  }
  return r;
}

class PhoneSync {
  /** getDir(): the phone folder in use (configured or detected) or null. */
  constructor(store, log, getDir) {
    this.store = store; this.log = log || (() => {}); this.getDir = getDir;
    this.hashes = new Map();
    this.watchers = []; this.watchedDir = null; this.sig = null;
    this.ignored = new Set();   // bad files are logged once
  }
  dir() { const d = this.getDir(); return d && fs.existsSync(d) ? d : null; }
  reqDir() { const d = this.dir(); return d && path.join(d, 'requests'); }

  // ---------- the tree for the phone ----------
  /** Copy the edition (open on this PC), settings and people to <phone>/tree/. Only changed files are written. */
  writeMirror(edId, meta) {
    const d = this.dir();
    if (!d) return { off: true };
    const st = this.store;
    const list = st.listEditions();
    if (!list.length) return { ok: false };
    const id = edId && list.some(e => e.id === edId) ? edId : list[0].id;
    const edText = fs.readFileSync(st.edFile(id), 'utf8');
    const ed = JSON.parse(edText);
    const files = {
      'edition.json': edText,
      'settings.json': JSON.stringify(st.readSettings()),
      'people.json': JSON.stringify(st.readPeople()),
    };
    const content = crypto.createHash('sha1').update(files['edition.json'] + files['settings.json'] + files['people.json']).digest('hex');
    files['info.json'] = JSON.stringify({
      app: meta && meta.app, version: meta && meta.version, edition: id, title: ed.title || id,
      editionModified: ed.modified || null, content, machine: st.machine,
      editions: list.map(e => ({ id: e.id, title: e.title })),
    });
    let written = 0;
    for (const [name, text] of Object.entries(files)) {
      const f = path.join(d, 'tree', name);
      const h = crypto.createHash('sha1').update(text).digest('hex');
      if (this.hashes.get(f) === h && fs.existsSync(f)) continue;
      let disk = null;
      try { disk = fs.readFileSync(f, 'utf8'); } catch (_) {}
      if (disk !== text) {
        if (name === 'info.json' && disk) { try { if (JSON.parse(disk).content === content) { this.hashes.set(f, h); continue; } } catch (_) {} }
        atomicWrite(f, text); written++;
      }
      this.hashes.set(f, h);
    }
    return { ok: true, edition: id, written };
  }

  // ---------- requests from the phone ----------
  list() {
    const rd = this.reqDir();
    if (!rd || !fs.existsSync(rd)) return [];
    const out = [];
    for (const f of fs.readdirSync(rd)) {
      if (!f.endsWith('.json')) continue;
      const file = path.join(rd, f);
      let r = null;
      try { r = sanitize(JSON.parse(fs.readFileSync(file, 'utf8')), f); } catch (e) { if (!this.ignored.has(f)) { this.ignored.add(f); this.log('phone request unreadable', f, e.message); } continue; }
      if (!r) { if (!this.ignored.has(f)) { this.ignored.add(f); this.log('phone request ignored', f); } continue; }
      r._file = f;
      if (r.kind === 'node' && r.parentReq) {
        // suggested under another suggestion: was that one approved (→ its new node) or turned down already?
        try {
          const pr = JSON.parse(fs.readFileSync(path.join(rd, 'done', r.parentReq + '.json'), 'utf8')).result || {};
          if (pr.status === 'approved' && isId(pr.nodeId)) r.parentResolved = pr.nodeId;
          else if (pr.status) r.parentRejected = true;
        } catch (_) { /* parent still waiting */ }
      }
      if (r.file) {
        const mf = path.join(rd, r.file);
        r._media = fs.existsSync(mf) ? { size: fs.statSync(mf).size } : null;
        if (!r._media) continue;   // its photo / recording has not arrived yet (Dropbox still syncing)
      }
      out.push(r);
    }
    out.sort((a, b) => String(a.created).localeCompare(String(b.created)));
    return out;
  }
  find(id) { return this.list().find(r => r.id === id) || null; }

  counts() {
    const l = this.list();
    return { total: l.length, captures: l.filter(r => r.kind === 'capture').length, changes: l.filter(r => r.kind !== 'capture').length };
  }

  /** The photo / recording of a request as a data: URL (for the review list). */
  media(id) {
    const r = this.find(id);
    if (!r || !r.file) return null;
    const f = path.join(this.reqDir(), r.file);
    const size = fs.statSync(f).size;
    if (size > MEDIA_MAX) return { tooBig: true, size };
    const mime = r.mime && /^(image|audio)\/[\w.+-]+$/.test(r.mime) ? r.mime : (MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
    return { mime, size, url: 'data:' + mime + ';base64,' + fs.readFileSync(f).toString('base64') };
  }

  /** Copy a request's photo / recording into the tree folder (files/…) and return the attachment record. */
  importMedia(id, ctx, niceName) {
    const r = this.find(id);
    if (!r || !r.file) return { error: 'The file of this note is missing.' };
    const src = path.join(this.reqDir(), r.file);
    const ext = path.extname(r.file) || '';
    const name = String(niceName || path.basename(r.file, ext)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 80) + ext;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtup-phone-'));
    const tmp = path.join(tmpDir, name);
    try {
      fs.copyFileSync(src, tmp);
      const recs = this.store.attach([tmp], true, ctx);
      return recs[0] || { error: 'Could not copy the file.' };
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  }

  /** Move a handled request (and its file) to requests/done/, with the outcome written into it. */
  finish(id, result) {
    const rd = this.reqDir();
    const r = this.find(id);
    if (!r) return { error: 'Request not found (handled on another PC?)' };
    const dd = path.join(rd, 'done');
    fs.mkdirSync(dd, { recursive: true });
    const raw = JSON.parse(fs.readFileSync(path.join(rd, r._file), 'utf8'));
    raw.result = Object.assign({ at: M.nowIso(), machine: this.store.machine }, result || {});
    const free = (name) => { let p = path.join(dd, name); const ext = path.extname(name), base = path.basename(name, ext); for (let i = 2; fs.existsSync(p); i++) p = path.join(dd, base + '-' + i + ext); return p; };
    if (r.file && fs.existsSync(path.join(rd, r.file))) {
      const target = free(r.file);
      fs.renameSync(path.join(rd, r.file), target);
      raw.file = path.basename(target);
    }
    atomicWrite(free(r._file), JSON.stringify(raw, null, 1));
    fs.unlinkSync(path.join(rd, r._file));
    this.log('phone request', id, raw.result.status);
    return { ok: true };
  }

  /** Handled requests older than DONE_KEEP_DAYS are removed (dismissed notes included). */
  cleanDone() {
    const rd = this.reqDir();
    if (!rd) return;
    const dd = path.join(rd, 'done');
    if (!fs.existsSync(dd)) return;
    const limit = Date.now() - DONE_KEEP_DAYS * 86400000;
    for (const f of fs.readdirSync(dd)) {
      try { const p = path.join(dd, f); if (fs.statSync(p).mtimeMs < limit) fs.unlinkSync(p); } catch (_) {}
    }
  }

  /** Call onChange(counts) when requests arrive or disappear (fs.watch + a slow poll as a safety net). */
  watch(onChange) {
    const check = () => {
      const rd = this.reqDir();
      if (rd !== this.watchedDir) {
        for (const w of this.watchers) try { w.close(); } catch (_) {}
        const appeared = rd && !this.watchedDir;
        this.watchers = []; this.watchedDir = rd;
        if (appeared && this.onDir) this.onDir();   // the phone has just made its folder: give it the tree now
        if (rd) {
          try { fs.mkdirSync(rd, { recursive: true }); this.watchers.push(fs.watch(rd, () => soon())); } catch (e) { this.log('phone watch failed', e.message); }
        }
      }
      let sig = '';
      try { sig = rd && fs.existsSync(rd) ? fs.readdirSync(rd).sort().join('|') : ''; } catch (_) {}
      if (sig !== this.sig) { this.sig = sig; onChange(this.counts()); }
    };
    let t = null;
    const soon = () => { clearTimeout(t); t = setTimeout(check, 1500); };
    check();
    setInterval(check, 60 * 1000);
    return check;
  }
}

module.exports = { PhoneSync, detectPhoneDir, sanitize, REQ_TYPE };
