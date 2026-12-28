/* MindPlanner — calendar file (.ics) for Outlook, the iPhone calendar, Google etc.
   Deadlines, periods and open timeline steps of the newest edition become all-day events.
   Outlook / the iPhone subscribe to the file through a Dropbox link (see Settings › Calendar file). */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const M = require('../shared/model.js');
const { atomicWrite, safeName } = require('./store.js');

/** settings.ics: { on, skip: [category keys left out], done: include finished, steps: include timeline steps, link } */
function icsOptions(settings) {
  const o = (settings && settings.ics) || {};
  return { on: o.on !== false, skip: Array.isArray(o.skip) ? o.skip : [], done: !!o.done, steps: o.steps !== false, link: o.link || '' };
}

function icsPath(store) { return store.p('calendar', safeName(M.getFileName()) + '.ics'); }   // file name kept after renames: Outlook/iPhone subscribe to it

// ---------- RFC 5545 text helpers ----------
const esc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const ymd = (s) => s.replace(/-/g, '');
const utc = (iso) => { const d = iso ? new Date(iso) : new Date(); return (isNaN(d) ? new Date() : d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); };
/** Fold to 75 octets per line (UTF-8 aware), continuation lines start with one space. */
function fold(line) {
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

/** Build the calendar text for an edition. Returns { text, events }. */
function buildIcs(ed, settings, opts) {
  opts = opts || icsOptions(settings);
  const name = M.getAppName();
  const der = M.derive(ed, settings);
  const catName = {};
  for (const c of settings.categories || []) catName[c.key] = c.name;
  const skip = new Set(opts.skip);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DTU//' + name + '//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + esc(name), 'NAME:' + esc(name), 'X-WR-TIMEZONE:Europe/Copenhagen',
    'X-WR-CALDESC:' + esc('Deadlines, periods and timeline steps from ' + name + ' (' + (ed.title || ed.id) + ')'),
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  let events = 0;
  const ev = (uid, start, endExcl, summary, desc, cat, modified) => {
    lines.push('BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + utc(modified), 'DTSTART;VALUE=DATE:' + ymd(start), 'DTEND;VALUE=DATE:' + ymd(endExcl),
      'SUMMARY:' + esc(summary), 'TRANSP:TRANSPARENT');
    if (desc) lines.push('DESCRIPTION:' + esc(desc));
    if (cat) lines.push('CATEGORIES:' + esc(cat));
    lines.push('END:VEVENT');
    events++;
  };
  const ids = Object.keys(ed.nodes).sort();   // stable order: the file only changes when the content does
  for (const id of ids) {
    const n = ed.nodes[id], d = der.get(id);
    if (!d || n.kind === 'root' || n.kind === 'info') continue;
    if (d.cat && skip.has(d.cat)) continue;
    const path = M.pathTitles(ed, id);
    const where = path.slice(0, -1).join(' › ');
    const cat = catName[d.cat] || '';
    const title = n.title || '(untitled)';
    if (n.deadline && /^\d{4}-\d{2}-\d{2}$/.test(n.deadline) && (opts.done || !d.done)) {
      const progress = d.leaf ? M.STAGES[n.stage] : (d.progress != null ? Math.round(d.progress * 100) + '% done' : '');
      if (d.end) {
        ev(id + '@dtuplanner', n.deadline, M.addDays(d.end, 1), (d.done ? '✓ ' : '') + title,
          [where, progress].filter(Boolean).join('\n'), cat, n.modified);
      } else {
        ev(id + '@dtuplanner', n.deadline, M.addDays(n.deadline, 1), (d.done ? '✓ ' : '') + title + ' (deadline)',
          [where, progress].filter(Boolean).join('\n'), cat, n.modified);
      }
    }
    if (d.isProject && d.pEnd && (opts.done || !d.done)) {   // the project's span (its dates are not in deadline/end)
      const progress = d.progress != null ? Math.round(d.progress * 100) + '% done' : '';
      ev(id + '@dtuplanner', d.pStart || d.pEnd, M.addDays(d.pEnd, 1), (d.done ? '✓ ' : '') + title + ' (project)',
        [where, progress, n.project.funder ? 'Funder: ' + n.project.funder : ''].filter(Boolean).join('\n'), cat, n.modified);
    }
    if (n.timeline && n.timeline.length && (!d.done || d.isProject)) {   // a finished project still shows its open milestones
      for (const s of n.timeline) {
        if (s.done || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '') || !(opts.steps || s.type)) continue;   // milestones / deliverables always go in
        const todos = (s.todos || []).filter(t => !t.done).map(t => '- ' + t.text);
        const mark = s.type === 'milestone' ? '◆ ' : s.type === 'deliverable' ? '▣ ' : '';
        ev(id + '-' + s.id + '@dtuplanner', s.date, M.addDays(s.date, 1), mark + (s.ref ? s.ref + ' ' : '') + M.stepTitle(s) + ' — ' + title,
          ['Step towards: ' + path.join(' › ')].concat(todos).join('\n'), cat, n.modified);
      }
    }
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(fold).join('\r\n') + '\r\n', events };
}

let lastHash = null;
/** Write <data>/calendar/<App>.ics from the edition open on this PC (else the newest) when it changed. Returns { ok, file, events, written }. */
function writeIcs(store, log, edId) {
  const settings = store.readSettings();
  const opts = icsOptions(settings);
  const file = icsPath(store);
  if (!opts.on) return { ok: true, off: true, file };
  const list = store.listEditions();
  if (!list.length) return { ok: false, error: 'no edition' };
  const id = edId && list.some(e => e.id === edId) ? edId : list[0].id;
  try {
    const ed = JSON.parse(fs.readFileSync(store.edFile(id), 'utf8'));
    M.validate(ed);
    const { text, events } = buildIcs(ed, settings, opts);
    const h = crypto.createHash('sha1').update(text).digest('hex');
    let written = false;
    if (h !== lastHash || !fs.existsSync(file)) {
      let disk = null;
      try { disk = fs.readFileSync(file, 'utf8'); } catch (_) {}
      if (disk !== text) { atomicWrite(file, text); written = true; }
      lastHash = h;
    }
    return { ok: true, file, events, written };
  } catch (e) {
    log && log('ics failed', e.stack || e.message);
    return { ok: false, error: e.message };
  }
}

/** A Dropbox share link → a direct download link (for subscribing) and its webcal:// form (iPhone, Mac). */
function subscribeLinks(link) {
  const s = String(link || '').trim();
  if (!/^https:\/\/(www\.)?dropbox\.com\//i.test(s)) return null;
  const u = new URL(s);
  u.searchParams.delete('dl'); u.searchParams.delete('raw');
  u.searchParams.set('dl', '1');
  const https = u.toString();
  return { https, webcal: https.replace(/^https:/i, 'webcal:') };
}

module.exports = { buildIcs, writeIcs, icsPath, icsOptions, subscribeLinks };
