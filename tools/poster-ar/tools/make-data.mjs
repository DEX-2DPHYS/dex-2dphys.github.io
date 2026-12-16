// Builds data/metriqs.json: where everything is on the poster (fractions of its width and height, from PowerPoint's own shape
// positions, tools/metriqs-shapes.json made by tools/shapes.ps1) and the answers, parsed from the METRIQS answers page that the
// QR code beside QUESTIONS leads to (https://metriqs.eu/poster-qa.html). Run again when the poster or the answers change:
//
//   node tools/make-data.mjs [answers page: a file or a URL, default the live page]
//
// The answers are copied as written there: a question the page does not answer says so in the headset, it is never made up here.
// An answer the page marks as suggested (<p class="draftnote">) is kept with draft: true; the headset shows those only with ?drafts.
// Each answer's "Read more" line (<p class="refs">) is kept as refs: [link text, ...].
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const SRC = process.argv[2] || 'https://metriqs.eu/poster-qa.html';
const html = /^https?:/.test(SRC) ? await (await fetch(SRC)).text() : fs.readFileSync(SRC, 'utf8');
const shapes = JSON.parse(fs.readFileSync(path.join(here, 'metriqs-shapes.json'), 'utf8').replace(/^﻿/, ''));
const byName = Object.fromEntries(shapes.map((s) => [s.name, s]));

// ---------------------------------------------------------------- answers page -> { id: {n, q, sub, chip, answer[], thoughts[]} }
const ent = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', mdash: '—', ndash: '–', minus: '−' };
const text = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ent[e] ?? m;
}).replace(/\s+/g, ' ').trim();
const paras = (s) => (s.match(/<p>[\s\S]*?<\/p>/g) || []).map(text).filter(Boolean);
const answers = {};
for (const m of html.matchAll(/<article class="qa" id="(q\d+)">([\s\S]*?)<\/article>/g)) {
  const [, id, body] = m;
  const q = body.match(/<div class="q">([\s\S]*?)<\/div>/)[1];
  const qp = q.match(/<p>([\s\S]*?)<\/p>/)[1];
  const sub = (qp.match(/<small>([\s\S]*?)<\/small>/) || [])[1];
  const t = body.match(/<div class="t">([\s\S]*?)<\/div><\/div>/);
  const a = body.match(/<div class="a">([\s\S]*?)<\/div><\/div>/);
  answers[id] = {
    n: +text(q.match(/<span class="n">([\s\S]*?)<\/span>/)[1]),
    q: text(qp.replace(/<small>[\s\S]*?<\/small>/, '')),
    sub: sub ? text(sub) : '',
    chip: (a[1].match(/chip (yes|partly|open)/) || [])[1] || '',
    answer: paras(a[1]),
    thoughts: t ? paras(t[1]) : [],
    refs: ((a[1].match(/<p class="refs">([\s\S]*?)<\/p>/) || [])[1] || '').match(/<a [^>]*>[\s\S]*?<\/a>/g)?.map(text) || [],
    draft: /class="draftnote"/.test(a[1]),
  };
}
console.log('answers on the page:', Object.keys(answers).length);

// ---------------------------------------------------------------- the poster's questions -> the page's answers
// (matched by hand, 2026-12-14; q18-q25 added 2026-12-16; an id the page does not have (yet) counts as unanswered)
const MAP = {
  'TextBox 83': 'q6', 'TextBox 50': 'q1', 'TextBox 69': 'q2', 'TextBox 71': 'q3', 'TextBox 59': 'q4', 'TextBox 85': 'q5',
  'TextBox 123': 'q7', 'TextBox 122': 'q8', 'TextBox 10': 'q21', 'TextBox 132': 'q9', 'TextBox 73': 'q10', 'TextBox 11': 'q18',
  'TextBox 14': 'q20', 'TextBox 114': 'q12', 'TextBox 133': 'q13', 'TextBox 135': 'q14', 'TextBox 137': 'q15', 'TextBox 151': 'q16',
  'TextBox 153': 'q17', 'TextBox 16': 'q19', 'TextBox 18': 'q23', 'TextBox 20': 'q24', 'TextBox 25': 'q25', 'TextBox 184': 'q22',
};
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const box = (s, pad = 0) => ({ x: r4(s.x - pad), y: r4(s.y - pad * 0.7), w: r4(s.w + 2 * pad), h: r4(s.h + 1.4 * pad) });
const questions = Object.entries(MAP).map(([name, id]) => {
  const s = byName[name];
  if (!s) throw new Error('no shape ' + name + ' on the poster');
  if (id && !answers[id]) { console.log('  (no answer ' + id + ' on the page yet: ' + name + ' stays unanswered)'); id = null; }
  const side = s.x < 0.5 ? 'left' : 'right';
  // the coloured bar beside each question belongs to it: widen the box to the column edge
  const b = box(s, 0.004);
  if (side === 'left') { b.w = r4(b.x + b.w - 0.026); b.x = 0.026; } else { b.w = r4(0.975 - b.x); }
  return { shape: name, side, box: b, text: s.text.replace(/[\r\n\v]+/g, ' ').replace(/\s+/g, ' ').trim(), answer: id };
});
questions.sort((a, b) => a.side.localeCompare(b.side) || a.box.y - b.box.y);
const used = new Set(questions.map((q) => q.answer).filter(Boolean));
console.log('poster questions:', questions.length, ' answered:', used.size, ' of them suggested (draft):', [...used].filter((k) => answers[k].draft).length, ' not on the poster:', Object.keys(answers).filter((k) => !used.has(k)).join(' '));

const pic = byName['Picture 12'], fam = byName['Rectangle 154'];
const data = {
  title: 'ERC Synergy METRIQS • Metamaterial Interfaces for Quantum Electronics',
  size_m: [0.841, 1.189],                       // A0 portrait (the slide is 84.1 x 118.9 cm)
  tiles: { cols: 2, rows: 2, px: [4096, 5791], files: ['img/metriqs-00.jpg', 'img/metriqs-01.jpg', 'img/metriqs-10.jpg', 'img/metriqs-11.jpg'] },
  answersUrl: 'https://metriqs.eu/poster-qa.html',
  popouts: [
    // the stack picture spans most of the poster; the stack itself is in its middle third
    { id: 'stack', kind: 'stack', label: 'Pull the stack out', box: { x: 0.215, y: r4(pic.y + 0.03), w: 0.57, h: r4(pic.h - 0.05) }, about: 'q11' },
    { id: 'families', kind: 'combo', label: 'Pull out', box: box(fam), about: null },
  ],
  questions,
  answers,
};
const out = path.join(here, '..', 'data', 'metriqs.json');
fs.writeFileSync(out, JSON.stringify(data, null, 1));
console.log('wrote', out);
