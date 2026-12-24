// Right-to-left strings, names and comments in the SQL editor, each turned only within itself (utils/bidi.ts says why). CodeMirror's own
// bidiIsolates() does it for what the grammar calls a string, a quoted name or a comment; a name without quotes that is not ASCII is
// nothing to that grammar, so the words are looked for here.
import { Decoration, EditorView, ViewPlugin, highlightSpecialChars, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { Prec, RangeSetBuilder, type EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { WORD, hasRtl, inside } from '../../utils/bidi'

const WHOLE = new Set(['String', 'QuotedIdentifier', 'LineComment', 'BlockComment'])
const words = new RegExp(WORD, 'gu')
type Range = { from: number; to: number }
// islands gives the ranges between from and to that are drawn apart
export function islands(state: EditorState, from: number, to: number): Range[] {
  const text = state.doc.sliceString(from, to), out: Range[] = []
  if (!hasRtl(text)) return out
  const tree = syntaxTree(state)
  let end = -1
  for (const m of text.matchAll(words)) {
    const at = from + m.index
    if (at < end || !hasRtl(m[0])) continue
    const n = tree.resolveInner(at, 1)
    let r = { from: at, to: at + m[0].length }
    if (WHOLE.has(n.name) && n.from >= end) { const [a, b] = inside(state.doc.sliceString(n.from, n.to)); r = { from: n.from + a, to: n.from + b } }
    out.push(r); end = r.to
  }
  return out
}

const island = Decoration.mark({ class: 'cm-iso', attributes: { dir: 'auto' }, bidiIsolate: null })
const marks = (v: EditorView, find: typeof islands) => {
  const b = new RangeSetBuilder<Decoration>()
  let end = -1
  for (const r of v.visibleRanges) for (const i of find(v.state, r.from, r.to)) if (i.from >= end) { b.add(i.from, i.to, island); end = i.to }
  return b.finish()
}
const apart = (find: typeof islands) => ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(v: EditorView) { this.decorations = marks(v, find) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = marks(u.view, find) }
}, { provide: (p) => { // the editor needs to know the islands too, to put the caret and the selection where the text is
  const get = (v: EditorView) => v.plugin(p)?.decorations ?? Decoration.none
  return [EditorView.outerDecorations.of(get), Prec.lowest(EditorView.bidiIsolatedRanges.of(get))]
} })
// CodeMirror draws a dot for most characters that reorder text, but not for these
const special = highlightSpecialChars({ addSpecialChars: /[\u202a-\u202c\u2068]/g })
export const sqlBidi = [apart(islands), special]

// the same for a value in the cell editor: the keys and strings of a JSON text. Any other text turns as a whole
const strings = (state: EditorState, from: number, to: number): Range[] =>
  [...state.doc.sliceString(from, to).matchAll(/"(?:[^"\\\n]|\\.)*"/g)].filter((m) => hasRtl(m[0])).map((m) => ({ from: from + m.index + 1, to: from + m.index + m[0].length - 1 }))
export const jsonBidi = [apart(strings), special], textBidi = [special]
