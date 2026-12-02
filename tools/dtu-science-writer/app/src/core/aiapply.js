/* The only way a suggestion of the AIssistent can touch a document — and only as a TRACKED change.

   The model's answer is data: a quote and a replacement. Nothing here is applied by itself: these functions return a
   transaction that the person has asked for by pressing "Suggest as tracked change", or an error. Before one is
   returned it is checked that:
     - the change is recorded as a suggestion (insertions and deletions carry the track marks), whatever the document's
       Track changes switch says;
     - everything the transaction added belongs to the AIssistent as author;
     - rejecting every change in the new document gives exactly the document that was there before (so no word has
       been changed without being recorded).
   If any of that fails, nothing is returned. Replacements are plain text of one paragraph (no LaTeX, no line breaks);
   a quote that touches an equation, a citation or a pending change is not applied automatically. */
import { Fragment } from 'prosemirror-model';
import { trackTransaction, changesOf, originalDoc } from './track.js';
import { manuscriptModel } from './aitext.js';

/* length-preserving: curly quotes, dashes and no-break spaces compare equal to their plain forms */
const norm = (s) => String(s).replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―−]/g, '-').replace(/ /g, ' ');
const tokens = (s) => s.match(/\s+|[^\s]+/g) || [];

/** Word-level difference: [{ t: 'same' | 'del' | 'ins', s }]. */
export function diffOps(a, b) {
  const A = tokens(a), B = tokens(b), n = A.length, m = B.length;
  if (n * m > 2.5e6) return [{ t: 'del', s: a }, { t: 'ins', s: b }];
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  const add = (t, s) => { const l = ops[ops.length - 1]; if (l && l.t === t) l.s += s; else ops.push({ t, s }); };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { add('same', A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) add('del', A[i++]);
    else add('ins', B[j++]);
  }
  while (i < n) add('del', A[i++]);
  while (j < m) add('ins', B[j++]);
  return ops;
}

/** The places where `b` differs from `a`: [{ from, to, text }] — replace a[from, to) by text; neighbours that are
    only a word or two apart are one hunk, so a reviewer sees phrases, not confetti. */
export function wordHunks(a, b) {
  const hunks = [];
  let pos = 0, cur = null;
  for (const op of diffOps(a, b)) {
    if (op.t === 'same') { if (cur) { hunks.push(cur); cur = null; } pos += op.s.length; continue; }
    if (!cur) cur = { from: pos, to: pos, text: '' };
    if (op.t === 'del') { pos += op.s.length; cur.to = pos; } else cur.text += op.s;
  }
  if (cur) hunks.push(cur);
  const merged = [];
  for (const h of hunks) {
    const l = merged[merged.length - 1];
    if (l && tokens(a.slice(l.to, h.from)).length <= 3) { l.text += a.slice(l.to, h.from) + h.text; l.to = h.to; } else merged.push({ ...h });
  }
  return merged;
}

/**
 * Where a quote is in the document: { from, to } or { error }. A quote must lie inside one paragraph, among ordinary
 * text; the occurrence nearest `near` is taken when it appears more than once.
 */
export function locateQuote(doc, quote, near) {
  if (typeof quote !== 'string' || quote.trim().length < 2) return { error: 'The suggestion does not say which text it is about.' };
  if (/[\n\r￼]/.test(quote)) return { error: 'The text runs over more than one paragraph: apply it by hand.' };
  const q = norm(quote), len = q.length;
  let found = 0, why = null, best = null;
  for (const b of manuscriptModel(doc)) {
    if (b.kind === 'equation') continue;
    const t = norm(b.text);
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) {
      found++;
      let reason = null;
      for (let k = i; k < i + len && !reason; k++) {
        if (!b.edit[k]) reason = 'contains an equation, a citation or a label: apply it by hand.';
        else if (k > i && b.at[k] !== b.at[k - 1] + 1) reason = 'overlaps a change that is still waiting for review: resolve that one first.';
      }
      if (reason) { why = why || reason; continue; }
      const d = near == null ? 0 : Math.abs(b.at[i] - near);
      if (!best || d < best.d) best = { from: b.at[i], to: b.at[i + len - 1] + 1, d };
    }
  }
  if (best) return { from: best.from, to: best.to };
  return { error: found ? 'The text ' + why : 'That text is not in the manuscript (it may have been changed since).' };
}

const AUTHOR_MARKS = new Set(['ins', 'del', 'comment']);
const marksAt = (doc, pos) => {
  const $p = doc.resolve(pos);
  const n = $p.nodeAfter && $p.nodeAfter.isText ? $p.nodeAfter : $p.nodeBefore && $p.nodeBefore.isText ? $p.nodeBefore : null;
  return n ? n.marks.filter(m => !AUTHOR_MARKS.has(m.type.name)) : [];
};

const changeKey = (c) => [c.id, c.ins, c.del, c.blocks.length].join('|');

/** Is `after` the document `before` plus tracked changes by `who`, and nothing else? */
export function isOnlyTracked(before, after, who) {
  const had = new Set(changesOf(before).map(changeKey));
  const added = changesOf(after).filter(c => !had.has(changeKey(c)));
  if (!added.length || added.some(c => c.author !== who.name)) return false;
  try { return originalDoc(after).eq(originalDoc(before)); } catch (_) { return false; }
}

/** Seal a transaction: tracked whatever the document's switch says, checked, and marked so the editor takes it as it is. */
function seal(tr, state, who, what) {
  const ntr = trackTransaction(tr, state, who);
  if (ntr === tr || !ntr.docChanged) return { error: 'The change could not be recorded as a suggestion, so it was not made.' };
  if (!isOnlyTracked(state.doc, ntr.doc, who)) return { error: 'The change did not check out as a recorded suggestion, so it was not made.' };
  ntr.setMeta('untracked', true);               // already tracked: the editor must not track it a second time
  ntr.setMeta('aissistent', what);
  return { tr: ntr };
}

/**
 * A tracked change from a suggestion { quote, replacement, near }. Returns { tr, from, to, hunks } or { error }.
 * `state` is not changed; the caller dispatches `tr` when the person has asked for it.
 */
export function proposeTextEdit(state, { quote, replacement, near }, who) {
  if (typeof replacement !== 'string') return { error: 'The suggestion has no replacement text.' };
  if (/[\n\r￼$]/.test(replacement)) return { error: 'The replacement is not plain text of one paragraph (it has a formula or a line break): apply it by hand.' };
  const loc = locateQuote(state.doc, quote, near);
  if (loc.error) return { error: loc.error };
  const old = state.doc.textBetween(loc.from, loc.to);
  if (norm(old) === norm(replacement)) return { error: 'The replacement is the same as the text.' };
  const hunks = wordHunks(old, replacement);
  if (!hunks.length) return { error: 'The replacement is the same as the text.' };
  const tr = state.tr;
  for (const h of [...hunks].reverse()) {
    const a = loc.from + h.from, b = loc.from + h.to;
    tr.replaceWith(a, b, h.text ? state.schema.text(h.text, marksAt(state.doc, a)) : Fragment.empty);
  }
  const s = seal(tr, state, who, 'text');
  return s.error ? s : { tr: s.tr, from: loc.from, to: loc.to, hunks };
}

const bracesBalanced = (s) => { let d = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '\\') { i++; continue; } if (c === '{') d++; else if (c === '}' && --d < 0) return false; } return d === 0; };

/** Find a formula again: the equation or inline formula with this LaTeX, nearest to `pos` (an equation by its id first). */
export function findFormula(doc, { kind, pos, id, latex }) {
  let best = null;
  doc.descendants((n, p) => {
    const t = n.type.name;
    if (t !== (kind === 'equation' ? 'equation' : 'math_inline')) return true;
    if ((n.attrs.latex || '') !== latex) return false;
    if (n.marks.some(m => m.type.name === 'del') || (n.attrs.track && n.attrs.track.kind === 'del')) return false;
    const d = (id && n.attrs.id === id ? 0 : 1e6) + Math.abs(p - (pos || 0));
    if (!best || d < best.d) best = { pos: p, node: n, d };
    return false;
  });
  return best;
}

/** A tracked change of a formula: { kind: 'equation' | 'math', pos, id, oldLatex, newLatex }. Returns { tr } or { error }. */
export function proposeFormulaEdit(state, { kind, pos, id, oldLatex, newLatex }, who) {
  if (typeof newLatex !== 'string' || !newLatex.trim() || newLatex.length > 4000 || /[\u0000-\u0008\u000B-\u001F]/.test(newLatex)) return { error: 'The suggested formula is not usable.' };
  if (newLatex.trim() === String(oldLatex).trim()) return { error: 'The suggested formula is the same as the one in the text.' };
  if (!bracesBalanced(newLatex)) return { error: 'The suggested formula has unbalanced braces: apply it by hand.' };
  const hit = findFormula(state.doc, { kind, pos, id, latex: oldLatex });
  if (!hit) return { error: 'That formula is not in the manuscript any more (it may have been changed).' };
  const tr = state.tr.replaceWith(hit.pos, hit.pos + hit.node.nodeSize, hit.node.type.create({ ...hit.node.attrs, latex: newLatex.trim() }, null, hit.node.marks));
  return seal(tr, state, who, 'formula');
}
