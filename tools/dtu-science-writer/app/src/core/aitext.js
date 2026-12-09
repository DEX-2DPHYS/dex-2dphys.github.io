/* The AIssistent's view of the manuscript (no editor, no DOM, no network).
   Turns the document into plain text for the model — with equations, citations and so on as placeholders — and keeps,
   for every character, where it sits in the document, so that a quote the model gives back can be found again.
   What the model never sees: tracked deletions (the text is shown as it will read once accepted).
   Reading only: nothing in here changes a document. */
import { NodeSelection } from 'prosemirror-state';

export const LEAF = '￼';
const hasMark = (n, name) => n.marks && n.marks.some(m => m.type.name === name);

/** How an inline item that is not text looks in the text sent to the model. */
export function placeholder(node) {
  switch (node.type.name) {
    case 'math_inline': return '$' + (node.attrs.latex || '') + '$';
    case 'citation': return '[citation]';
    case 'xref': return '[ref]';
    case 'coderef': return '[code ' + (node.attrs.num || '') + ']';
    case 'footnote': return '[footnote: ' + node.textContent + ']';
    case 'hard_break': return '\n';
    default: return '[' + node.type.name + ']';
  }
}

/**
 * The text blocks of the document, in order:
 * [{ kind, level, pos, end, text, at: [doc position of each character, or -1], src: [position the character belongs to,
 *    -2 for added labels], edit: [may this character be replaced?] }]
 * kind: 'title' | 'h1'… | 'paragraph' | 'caption' | 'equation' | …; an equation is one block of placeholder characters.
 */
export function manuscriptModel(doc) {
  const blocks = [];
  const make = (kind, level, pos, end) => ({ kind, level, pos, end, text: '', at: [], src: [], edit: [], id: null, latex: null });
  const push = (b, ch, at, src, edit) => { b.text += ch; b.at.push(at); b.src.push(src); b.edit.push(edit); };
  doc.descendants((node, pos) => {
    const name = node.type.name;
    if (name === 'authors' || name === 'bibliography' || name === 'outline') return false;
    if (name === 'equation') {
      const t = node.attrs.track;
      if (t && t.kind === 'del') return false;                 // a deleted equation is not there any more
      const b = make('equation', 0, pos, pos + node.nodeSize);
      b.id = node.attrs.id || null; b.latex = node.attrs.latex || '';
      for (const ch of '[equation' + (b.id ? ' ' + b.id : '') + ': ' + b.latex + ']') push(b, ch, -1, pos, false);
      blocks.push(b);
      return false;
    }
    if (!node.isTextblock) return true;
    const level = name === 'heading' ? (node.attrs.level || 1) : 0;
    const b = make(name === 'heading' ? 'h' + level : name, level, pos, pos + node.nodeSize);
    const prefix = name === 'heading' ? '#'.repeat(level) + ' ' : name === 'caption' ? 'Caption: ' : name === 'title' ? 'Title: ' : '';
    for (const ch of prefix) push(b, ch, -1, -2, false);
    node.forEach((child, off) => {
      const p = pos + 1 + off;
      if (hasMark(child, 'del')) return;                       // pending deletion: not part of the text as it will read
      if (child.isText) {
        for (let i = 0; i < child.text.length; i++) push(b, child.text[i], p + i, p + i, true);
      } else {
        for (const ch of placeholder(child)) push(b, ch, -1, p, false);
      }
    });
    blocks.push(b);
    return false;
  });
  return blocks;
}

/** The index of the block that holds a document position (or the one before it). */
export function blockAt(blocks, pos) {
  let k = -1;
  for (let i = 0; i < blocks.length; i++) { if (blocks[i].pos <= pos) k = i; else break; }
  return k;
}

/** Blocks [from, to) of the section a block belongs to (from its heading to the next heading of the same or higher rank). */
export function sectionRange(blocks, idx) {
  if (idx < 0) return [0, blocks.length];
  let start = 0, level = 9;
  for (let i = idx; i >= 0; i--) { if (/^h\d$/.test(blocks[i].kind)) { start = i; level = blocks[i].level; break; } }
  let end = blocks.length;
  for (let i = start + 1; i < blocks.length; i++) if (/^h\d$/.test(blocks[i].kind) && blocks[i].level <= level) { end = i; break; }
  return [start, end];
}

export const textOf = (blocks) => blocks.map(b => b.text).join('\n\n');

/** The text of a document range as the model sees it (blocks joined by a blank line). */
export function rangeText(blocks, from, to) {
  const parts = [];
  for (const b of blocks) {
    if (b.end <= from || b.pos >= to) continue;
    if (b.kind === 'equation') { if (b.pos >= from && b.end <= to) parts.push(b.text); continue; }
    let s = '';
    for (let i = 0; i < b.text.length; i++) if (b.src[i] >= from && b.src[i] < to) s += b.text[i];
    if (s.trim()) parts.push(s);
  }
  return parts.join('\n\n');
}

/**
 * What is selected: { kind: 'none' | 'cursor' | 'text' | 'equation' | 'math', from, to, text, latex, id, pos, formulas }.
 * formulas: the inline formulas inside a text selection (so one can be checked without selecting it alone).
 */
export function selectionInfo(state) {
  const sel = state.selection, doc = state.doc;
  if (sel instanceof NodeSelection) {
    const n = sel.node;
    if (n.type.name === 'equation') return { kind: 'equation', from: sel.from, to: sel.to, pos: sel.from, latex: n.attrs.latex || '', id: n.attrs.id || null, text: '[equation: ' + (n.attrs.latex || '') + ']', formulas: [] };
    if (n.type.name === 'math_inline') return { kind: 'math', from: sel.from, to: sel.to, pos: sel.from, latex: n.attrs.latex || '', id: null, text: '$' + (n.attrs.latex || '') + '$', formulas: [] };
    return { kind: 'none', from: sel.from, to: sel.to, text: '', formulas: [] };
  }
  if (sel.empty) return { kind: 'cursor', from: sel.from, to: sel.to, text: '', formulas: [] };
  const blocks = manuscriptModel(doc);
  const text = rangeText(blocks, sel.from, sel.to);
  const formulas = [];
  doc.nodesBetween(sel.from, sel.to, (n, pos) => { if (n.type.name === 'math_inline' && pos >= sel.from && pos + n.nodeSize <= sel.to && !hasMark(n, 'del')) formulas.push({ pos, latex: n.attrs.latex || '' }); return true; });
  return { kind: text ? 'text' : 'none', from: sel.from, to: sel.to, text, formulas };
}

export const wordCount = (s) => (String(s || '').match(/\S+/g) || []).length;

/** Clip a text to `max` characters, keeping the middle `around` (an offset) and saying so. */
function clip(text, max, around) {
  if (text.length <= max) return { text, clipped: false };
  const a = Math.max(0, Math.min(text.length - max, Math.round(around - max / 2)));
  return { text: (a > 0 ? '[…]\n' : '') + text.slice(a, a + max) + (a + max < text.length ? '\n[…]' : ''), clipped: true };
}

export const LIMITS = { selection: 30000, section: 40000, document: 120000, near: 9000 };

/**
 * What goes to the model: { selection, context, scope, clipped, words }.
 *   scope 'selection' — the selection, with the section it is in around it (at most LIMITS.near characters)
 *   scope 'section'   — the section at the cursor (or the one the selection is in)
 *   scope 'document'  — the whole manuscript
 */
export function buildContext(doc, info, scope = 'selection') {
  const blocks = manuscriptModel(doc);
  const at = blockAt(blocks, info.from != null ? info.from : 0);
  const [s0, s1] = sectionRange(blocks, at);
  const sel = clip(info.text || '', LIMITS.selection, 0);
  let body, offset = 0, label;
  if (scope === 'document') { body = textOf(blocks); label = 'the whole manuscript'; }
  else if (scope === 'section') { body = textOf(blocks.slice(s0, s1)); label = 'the section at the cursor'; }
  else {
    body = textOf(blocks.slice(s0, s1)); label = 'the selection and the section around it';
    // where the selection starts inside the section text, to keep it in view when the section is long
    const first = body.indexOf((info.text || '').split('\n')[0].slice(0, 60));
    offset = first > 0 ? first : 0;
  }
  const max = scope === 'document' ? LIMITS.document : scope === 'section' ? LIMITS.section : LIMITS.near;
  const ctx = clip(body, max, offset);
  return { selection: sel.text, context: ctx.text, scope, label, clipped: sel.clipped || ctx.clipped, words: wordCount(sel.text) + wordCount(ctx.text) };
}

/** For a formula: the text around it and the other equations of its section (a check needs their notation). */
export function formulaContext(doc, info) {
  const blocks = manuscriptModel(doc);
  const at = blockAt(blocks, info.pos != null ? info.pos : info.from);
  const [s0, s1] = sectionRange(blocks, at);
  const lo = Math.max(s0, at - 3), hi = Math.min(s1, at + 4);
  const near = clip(textOf(blocks.slice(lo, hi)), 6000, 0);
  const rest = clip(textOf(blocks.slice(s0, s1)), 12000, 0);
  return { selection: info.text, context: near.text, section: rest.text, scope: 'formula', label: 'the text around the formula', clipped: near.clipped || rest.clipped, words: wordCount(near.text) + wordCount(rest.text) };
}
