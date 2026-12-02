/* The one place where a suggestion of the AIssistent reaches the document: only as a sealed, tracked transaction
   (core/aiapply.js checks it), and only when the person has asked for it (a button press in ui/aissistent.js). */
import { proposeTextEdit, proposeFormulaEdit } from '../../core/aiapply.js';

const whoIs = (model) => ({ name: 'AIssistent (' + (model || 'AI') + ')', initials: 'AI' });

/** kind 'text': { quote, replacement, near }; kind 'formula': { kind, pos, id, oldLatex, newLatex }. Returns { ok } or { error }. */
export function applySuggestion(view, kind, edit, model) {
  const state = view.state;
  const r = kind === 'formula' ? proposeFormulaEdit(state, edit, whoIs(model)) : proposeTextEdit(state, edit, whoIs(model));
  if (r.error) return { error: r.error };
  view.dispatch(r.tr);
  return { ok: true };
}
