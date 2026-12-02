/* The AIssistent bar (left of the page). Off until switched on in File → Settings.
   It sends the selected text (and the section around it) to the language model the person chose, and shows what comes
   back: an answer, suggested edits as old → new, and for a formula a check. It has NO way to write into the document:
   a suggestion becomes a change only when the person presses its button, and then only through editor/aitrack.js as a
   tracked change by the AIssistent (core/aiapply.js). Everything the model says is shown as text, never as markup. */
import { app, api, $, registerCommands, onChange, onLoad, toast } from '../context.js';
import { selectionInfo, buildContext, formulaContext, wordCount } from '../../core/aitext.js';
import { diffOps, locateQuote } from '../../core/aiapply.js';
import { applySuggestion } from '../editor/aitrack.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const st = { open: false, providers: [], keys: {}, busy: false, results: [], ui: null, n: 0 };
const enabled = () => !!(app.settings && app.settings.aiEnabled);
const prov = () => (app.settings.aiProvider && st.providers.find(p => p.id === app.settings.aiProvider)) || st.providers[0];
const modelOf = (p) => (app.settings.aiModels && app.settings.aiModels[p.id]) || p.models[0].id;
const save = (patch) => { app.settings = { ...app.settings, ...patch }; api.settings('set', patch); };

async function loadStatus() {
  const s = await api.ai('status');
  st.providers = s.providers; st.keys = s.keys;
}

/* ---------- availability ---------- */
function refreshAvailability() {
  const on = enabled();
  const btn = document.querySelector('[data-cmd="aissistent"]');
  if (btn) btn.hidden = !on;
  if (!on && st.open) setOpen(false);
}

function setOpen(v) {
  st.open = !!v;
  const bar = $('#aissistent');
  if (bar) bar.hidden = !st.open;
  document.body.classList.toggle('with-aissistent', st.open);
  const btn = document.querySelector('[data-cmd="aissistent"]');
  if (btn) btn.classList.toggle('on', st.open);
  api.viewState({ aissistent: st.open });
  if (st.open) { build(); paintSelection(); }
}

async function toggle() {
  if (!enabled()) { toast('The AIssistent is switched off. Switch it on in File → Settings → AIssistent.'); return; }
  if (!st.providers.length) await loadStatus();
  setOpen(!st.open);
}

/* ---------- the bar ---------- */
function build() {
  const bar = $('#aissistent');
  if (st.ui) { paintProvider(); return; }
  const u = st.ui = {};
  const head = el('div', 'ai-head');
  head.append(el('b', null, 'AIssistent'));
  const close = el('button', 'ai-x', '✕'); close.title = 'Close the bar'; close.onclick = () => setOpen(false);
  head.append(close);
  u.prov = el('select'); u.prov.title = 'Which language model answers';
  u.model = el('select'); u.model.title = 'Which model of that provider';
  u.custom = el('input'); u.custom.placeholder = 'model name'; u.custom.hidden = true;
  const pick = el('div', 'ai-pick'); pick.append(u.prov, u.model, u.custom);
  u.key = el('div', 'ai-keywarn');
  const note = el('p', 'ai-note', 'Suggestions only. The AIssistent never writes in your document: you decide what becomes a tracked change. What you select (and its section) is sent to the provider you chose.');
  u.sel = el('div', 'ai-sel');
  u.scope = el('select'); u.scope.title = 'How much of the manuscript the model gets to read';
  for (const [v, t] of [['selection', 'Selection + its section'], ['section', 'The section at the cursor'], ['document', 'Whole manuscript']]) u.scope.append(new Option(t, v));
  u.scope.value = app.settings.aiScope || 'selection';
  u.scope.onchange = () => save({ aiScope: u.scope.value });
  u.quick = el('div', 'ai-quick');
  for (const [label, text] of [['Improve', 'Improve the selected text: clarity, concision, grammar and precision, keeping my meaning.'], ['Shorten', 'Make the selected text shorter without losing content.'], ['Grammar', 'Correct grammar, spelling and punctuation only.'], ['Explain', 'Explain what the selected text says, in plain words, and point out anything unclear.']]) {
    const b = el('button', null, label); b.onclick = () => send('suggest', text, label); u.quick.append(b);
  }
  u.formula = el('button', 'ai-formula', 'Check formula'); u.formula.title = 'Select an equation (click it) or an inline formula first';
  u.formula.onclick = () => send('formula', u.text.value.trim(), 'Check formula');
  u.text = el('textarea'); u.text.rows = 3; u.text.placeholder = 'Ask or instruct… (Ctrl+Enter to send)';
  u.text.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send('suggest', u.text.value.trim(), u.text.value.trim()); } };
  u.send = el('button', 'primary', 'Send'); u.send.onclick = () => send('suggest', u.text.value.trim(), u.text.value.trim());
  u.stop = el('button', null, 'Stop'); u.stop.hidden = true; u.stop.onclick = () => api.ai('cancel');
  const row = el('div', 'ai-send'); row.append(u.formula, u.stop, u.send);
  u.out = el('div', 'ai-out');
  const clr = el('button', 'ai-clear', 'Clear answers'); clr.onclick = () => { st.results = []; paintResults(); };
  bar.replaceChildren(head, pick, u.key, note, u.sel, u.scope, u.quick, u.text, row, clr, u.out);
  u.prov.onchange = () => { save({ aiProvider: u.prov.value }); paintProvider(); };
  u.model.onchange = () => {
    u.custom.hidden = u.model.value !== '__custom';
    if (u.model.value !== '__custom') save({ aiModels: { ...(app.settings.aiModels || {}), [prov().id]: u.model.value } });
  };
  u.custom.onchange = () => { const v = u.custom.value.trim(); if (/^[A-Za-z0-9][A-Za-z0-9._:\/-]{1,79}$/.test(v)) save({ aiModels: { ...(app.settings.aiModels || {}), [prov().id]: v } }); };
  paintProvider();
}

function paintProvider() {
  const u = st.ui, p = prov();
  if (!p) return;
  u.prov.replaceChildren(...st.providers.map(x => new Option(x.label, x.id)));
  u.prov.value = p.id;
  const cur = modelOf(p), known = p.models.some(m => m.id === cur);
  u.model.replaceChildren(...p.models.map(m => new Option(m.label, m.id)), new Option('other model name…', '__custom'));
  u.model.value = known ? cur : '__custom';
  u.custom.hidden = known; u.custom.value = known ? '' : cur;
  u.key.textContent = st.keys[p.id] ? '' : 'No API key for ' + p.label + ' yet: add one in File → Settings → AIssistent.';
  u.key.hidden = !!st.keys[p.id];
}

function target(info) {
  if (info.kind === 'equation' || info.kind === 'math') return { kind: info.kind, pos: info.pos, id: info.id, latex: info.latex };
  if (info.kind === 'text' && info.formulas.length === 1) return { kind: 'math', pos: info.formulas[0].pos, id: null, latex: info.formulas[0].latex };
  return null;
}

function paintSelection() {
  const u = st.ui;
  if (!st.open || !u || !app.view) return;
  const info = selectionInfo(app.view.state), t = target(info);
  const clip = (s) => (s.length > 90 ? s.slice(0, 90) + '…' : s);
  u.sel.textContent = info.kind === 'text' ? 'Selected: “' + clip(info.text.replace(/\s+/g, ' ')) + '” (' + wordCount(info.text) + ' words)'
    : info.kind === 'equation' ? 'Equation selected: ' + clip(info.latex) : info.kind === 'math' ? 'Formula selected: ' + clip(info.latex)
    : 'Nothing selected. Select text to work on it, or ask about the section.';
  u.formula.disabled = !t || st.busy;
  u.send.disabled = st.busy; u.stop.hidden = !st.busy;
}

/* ---------- asking ---------- */
async function send(task, instruction, title) {
  const view = app.view, u = st.ui;
  if (!view || st.busy) return;
  const p = prov();
  if (!st.keys[p.id]) { toast('Add an API key for ' + p.label + ' in File → Settings → AIssistent.', 'error'); return; }
  const info = selectionInfo(view.state);
  const req = { provider: p.id, model: modelOf(p), task, instruction };
  let tgt = null;
  if (task === 'formula') {
    tgt = target(info);
    if (!tgt) { toast('Select an equation (click it) or an inline formula first.'); return; }
    const fc = formulaContext(view.state.doc, { ...info, pos: tgt.pos, from: tgt.pos, text: tgt.latex });
    Object.assign(req, { latex: tgt.latex, formulaKind: tgt.kind, context: fc.context, section: fc.section, label: fc.label });
  } else {
    if (info.kind !== 'text' && !instruction) { toast('Select some text, or write what you want to know.'); return; }
    const c = buildContext(view.state.doc, info, u.scope.value);
    Object.assign(req, { selection: c.selection, context: c.context, label: c.label });
    if (!instruction) req.instruction = 'Improve the selected text.';
  }
  st.busy = true; paintSelection();
  const entry = { id: ++st.n, title: title || instruction || 'Question', pending: true, near: info.from, tgt, applied: new Set(), res: null };
  st.results.unshift(entry); paintResults();
  const res = await api.ai('ask', req);
  entry.pending = false; entry.res = res;
  st.busy = false; paintSelection(); paintResults();
  if (!res.error && task === 'suggest') u.text.value = '';
}

/* ---------- the answers ---------- */
function diffEl(a, b) {
  const d = el('div', 'ai-diff');
  for (const op of diffOps(a, b)) d.append(el('span', op.t === 'del' ? 'ai-del' : op.t === 'ins' ? 'ai-ins' : null, op.s));
  return d;
}

function applyOne(entry, key, kind, edit, card, note) {
  if (app.readOnly) { toast('The document is read-only.'); return false; }
  const r = applySuggestion(app.view, kind, edit, entry.res.model);
  if (r.error) { note.textContent = r.error; note.className = 'ai-err'; return false; }
  entry.applied.add(key);
  note.textContent = 'Suggested as a tracked change: see the card beside the page (✓ accept / ✗ reject).'; note.className = 'ai-done';
  card.classList.add('done');
  return true;
}

function editCard(entry, e, i) {
  const c = el('div', 'ai-edit' + (entry.applied.has(i) ? ' done' : ''));
  c.append(diffEl(e.quote, e.replacement));
  if (e.reason) c.append(el('div', 'ai-why', e.reason));
  const note = el('div', 'ai-msg');
  const loc = locateQuote(app.view.state.doc, e.quote, entry.near);
  const row = el('div', 'ai-btns');
  const go = el('button', 'primary', 'Suggest as tracked change');
  go.disabled = !!loc.error || entry.applied.has(i);
  if (loc.error && !entry.applied.has(i)) { note.textContent = loc.error; note.className = 'ai-err'; }
  go.onclick = () => { if (applyOne(entry, i, 'text', { quote: e.quote, replacement: e.replacement, near: entry.near }, c, note)) go.disabled = true; };
  const cp = el('button', null, 'Copy'); cp.title = 'Copy the new wording';
  cp.onclick = () => { navigator.clipboard.writeText(e.replacement).then(() => toast('Copied.')); };
  const no = el('button', null, 'Dismiss'); no.onclick = () => { c.remove(); entry.applied.add(i); };
  row.append(go, cp, no);
  c.append(note, row);
  return c;
}

function formulaCard(entry) {
  const f = entry.res.formula, c = el('div', 'ai-formulacard');
  const label = { ok: '✓ Nothing found', issues: '⚠ Possible problems', unclear: '? Cannot tell from the text' }[f.verdict] || '';
  if (label) c.append(el('div', 'ai-verdict ' + f.verdict, label));
  if (f.summary) c.append(el('div', 'ai-text', f.summary));
  for (const i of f.issues) c.append(el('div', 'ai-issue ' + i.severity, i.kind + ' · ' + i.severity + ': ' + i.description));
  if (f.corrected_latex && entry.tgt) {
    c.append(el('div', 'ai-why', 'Suggested formula:'), el('code', 'ai-latex', f.corrected_latex));
    const note = el('div', 'ai-msg'), go = el('button', 'primary', 'Suggest corrected formula as tracked change');
    go.onclick = () => { if (applyOne(entry, 'f', 'formula', { kind: entry.tgt.kind, pos: entry.tgt.pos, id: entry.tgt.id, oldLatex: entry.tgt.latex, newLatex: f.corrected_latex }, c, note)) go.disabled = true; };
    c.append(note, go);
  }
  if (label) c.append(el('div', 'ai-why', 'An AI opinion, not a proof: check it yourself.'));
  return c;
}

function paintResults() {
  const out = st.ui && st.ui.out;
  if (!out) return;
  out.replaceChildren(...st.results.map((entry) => {
    const box = el('div', 'ai-result');
    box.append(el('div', 'ai-q', entry.title));
    if (entry.pending) { box.append(el('div', 'ai-wait', 'Thinking…')); return box; }
    const r = entry.res;
    if (r.error) { box.append(el('div', 'ai-err', r.error)); return box; }
    if (r.answer) box.append(el('div', 'ai-text', r.answer));
    if (r.formula && r.formula.verdict !== 'not_checked') box.append(formulaCard(entry));
    const edits = r.edits.map((e, i) => ({ e, i })).filter(x => !entry.applied.has(x.i) || true);
    if (edits.length > 1) {
      const all = el('button', null, 'Suggest all ' + edits.length + ' as tracked changes');
      all.onclick = () => {
        let n = 0;
        for (const { e, i } of edits) if (!entry.applied.has(i) && !locateQuote(app.view.state.doc, e.quote, entry.near).error) { const m = el('div'); if (applyOne(entry, i, 'text', { quote: e.quote, replacement: e.replacement, near: entry.near }, m, m)) n++; }
        toast(n + ' suggestion' + (n === 1 ? '' : 's') + ' added as tracked changes.'); paintResults();
      };
      box.append(all);
    }
    for (const { e, i } of edits) box.append(editCard(entry, e, i));
    box.append(el('div', 'ai-meta', r.model + (r.ms ? ' · ' + Math.round(r.ms / 100) / 10 + ' s' : '') + (r.usage ? ' · ' + (r.usage.input || 0) + ' + ' + (r.usage.output || 0) + ' tokens' : '')));
    return box;
  }));
}

registerCommands({
  aissistent: toggle,
  aissistentRefresh: async () => { await loadStatus(); refreshAvailability(); if (st.ui) paintProvider(); },
});

let queued = false;
onChange(() => { if (st.open && !queued) { queued = true; requestAnimationFrame(() => { queued = false; paintSelection(); }); } });
onLoad(() => { st.results = []; paintResults(); });
loadStatus().then(refreshAvailability).catch(() => {});
