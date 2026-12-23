// The function names of the SQL editor. The grammar knows words, not what they stand for: `count` is a keyword to it and `round`
// a name like any column, so a call is told by the bracket right behind it and takes --syn-fn.
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { RangeSetBuilder, type EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'

// keywords of some dialect that are functions when a bracket follows; the others (in, values, and, using …) stay keywords
const WORDS = new Set('abs avg cast ceil ceiling char_length character_length coalesce concat convert count cume_dist dense_rank exp extract first_value floor grouping if ifnull insert_id lag last_value lead least left ln lower max min mod nth_value ntile nullif octet_length percent_rank position power rank repeat replace right row_number sqrt substring sum trim truncate upper'.split(' '))
// a name with a bracket behind these is a table with its columns: insert into t(a), create table t(a int), on t(a), with t(a) as
const TABLE = /\b(?:into|table|exists|on|references|with|recursive|view|join|update)\s+(?:[\w$"`]+\.)*$/i

// calls gives the ranges of the function names between from and to
export function calls(state: EditorState, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [], doc = state.doc
  syntaxTree(state).iterate({ from, to, enter: (n) => {
    if ((n.name !== 'Identifier' && n.name !== 'Keyword') || doc.sliceString(n.to, n.to + 1) !== '(') return
    if (n.name === 'Keyword' ? WORDS.has(doc.sliceString(n.from, n.to).toLowerCase()) : !TABLE.test(doc.sliceString(Math.max(0, n.from - 200), n.from))) out.push({ from: n.from, to: n.to })
  } })
  return out
}

const fn = Decoration.mark({ attributes: { style: 'color: var(--syn-fn)' } })
const marks = (v: EditorView) => { // only the lines on screen: a long file is not walked on every key
  const b = new RangeSetBuilder<Decoration>()
  let end = -1
  for (const r of v.visibleRanges) for (const c of calls(v.state, r.from, r.to)) if (c.from > end) { b.add(c.from, c.to, fn); end = c.to }
  return b.finish()
}
export const callNames = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(v: EditorView) { this.decorations = marks(v) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = marks(u.view) }
}, { decorations: (p) => p.decorations })
