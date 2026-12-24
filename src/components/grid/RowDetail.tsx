import { colour, isJsonDoc } from './JsonView'
import { useEffect, useRef, useState } from 'react'
import { clip, type ResultCol, type Val } from '../../utils/api'
import { prettyJson, show } from './Grid'
import { reformat } from '../../utils/jsonText'
import { keepBreaks } from '../../utils/lineBreaks'
import { manyLines } from '../../utils/failure'
import { computedNote } from '../../utils/pending'
import { isLarge } from '../../utils/binary'
import { isCut } from '../../utils/cutcell'
import { isCutGeom } from '../../utils/geom'
import { hardToType, ownWay } from '../../utils/bidi'
import { markOrder } from '../../utils/visible'
import { Icon } from '../shell/Icon'
import { match } from '../shell/Palette'
import { Splitter } from '../shell/Splitter'

type Props = {
  columns: ResultCol[]
  cells: (string | null)[] // the cursor row as the server sent it
  geom?: Record<number, string> // the text of the ones that hold a geometry
  edited?: Record<string, Val> // pending edits on the cursor row
  row: string | number | null // which row it is: another value is another row, null = none is selected. What is typed belongs to the row it was typed for
  rows: number // how many rows the selection holds: an edit applies to every one of them
  editable: boolean
  cursorCol: number // the cell the grid cursor is on: its field follows
  fieldQ: string; onFieldQ: (q: string) => void; best: string
  pretty: boolean // auto_pretty_json
  onSet: (col: string, v: Val) => void
  onOpen: (col: string) => void // the full popover
  onLost: (col: string) => void // what was typed in a field has no row any more
  onClose: () => void
}

const minify = (t: string) => reformat(t, 0) ?? t
const SHOWN = 5000 // characters of a value drawn in the panel, more than fits in its box
const isJson = (t: string) => /^\s*[{[]/.test(t) && reformat(t, 0) !== null

// bestField is the column the field search goes to. [sidebar] matching picks how it matches, like the sidebar search: fuzzy (the best
// subsequence match) or contains.
export function bestField(columns: ResultCol[], fieldQ: string, contains: boolean): string {
  const q = fieldQ.trim()
  let id = '', score = Infinity
  if (q) for (const c of columns) { const sc = match(q, c.name); if (sc >= 0 && (!contains || sc < 1000) && sc < score) { id = c.id ?? c.name; score = sc } }
  return id
}

export const notKept = (col: string) => `What was typed for ${col} was not kept: its row is not here any more`

// RowDetail is the side panel for the cursor row: every field, edited in place. With several rows selected (shift-click / shift-arrows)
// an edit is applied to the field in every selected row, one pending change per row. Quick values are EMPTY / NULL / DEFAULT / NOW(); JSON gets PRETTY / MINIFY.
export function RowDetail({ columns, cells, geom, edited, row, rows, editable, cursorCol, fieldQ, onFieldQ, best, pretty, onSet, onOpen, onLost, onClose }: Props) {
  const hasRow = row !== null
  const [editing, setEditing] = useState<{ row: string | number; id: string; name: string; was: string } | null>(null) // was: the value it started from; the one under it may change
  const [draft, setDraft] = useState('')
  const idOf = (c: ResultCol) => c.id ?? c.name // a query may have two columns of one name
  const follow = columns[cursorCol] && idOf(columns[cursorCol])
  const hitRef = useRef<HTMLDivElement | null>(null)
  const under = useRef<HTMLPreElement>(null) // the coloured copy of a JSON value being edited
  useEffect(() => { hitRef.current?.scrollIntoView({ block: 'nearest' }) }, [follow, best])
  useEffect(() => { // the row went away under the open field: the text goes to no other one
    if (!editing || editing.row === row) return
    setEditing(null)
    if (draft !== editing.was) onLost(editing.name)
  }, [row]) // eslint-disable-line react-hooks/exhaustive-deps
  const begin = (c: ResultCol, id: string, val: string | null) => { if (!editable || c.computed) return; if (manyLines(val) || isLarge(val) || isCut(val) || (val !== null && val === geom?.[columns.indexOf(c)] && isCutGeom(val)) || hardToType(val ?? '')) return onOpen(id); setEditing({ row: row!, id, name: c.name, was: val ?? '' }); setDraft(val ?? '') }
  const commit = (name: string) => { const was = editing?.was ?? ''; setEditing(null); const v = keepBreaks(was, draft); if (v !== was) onSet(name, v) }
  const quick = (name: string, v: Val) => { setEditing(null); onSet(name, v) }
  return (
    <div className="relative w-[clamp(240px,var(--dr-w,300px),34vw)] flex-none border-l border-rule flex flex-col min-h-0 bg-panel max-[760px]:fixed max-[760px]:inset-0 max-[760px]:z-30 max-[760px]:w-full" role="region" aria-label="Row details" data-ctx="detail" tabIndex={0}>
      <Splitter pane="dr" edge="left" label="Resize the side panel" />
      <div className="flex flex-none items-center pl-3.5 pr-1.5 pt-2 pb-1.5"><strong className="flex-1 min-w-0 truncate text-body font-semibold">Row details</strong><button className="btn-ghost btn-icon" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
      <label className="flex-none mx-2.5 mb-2 flex items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" aria-label="Search for field" placeholder="Search for field…" value={fieldQ} onChange={(e) => onFieldQ(e.target.value)} /></label>
      {rows > 1 && editable && <div className="mx-3.5 mb-2 text-small text-ink-2" role="status">{rows} rows selected: an edit changes this field in all of them.</div>}
      <div className="overflow-auto overscroll-contain flex-1 border-t border-rule">
        {!hasRow && <div className="px-3.5 py-3 text-ink-2">Select a row to see its fields.</div>}
        {hasRow && columns.map((c, i) => {
          const can = editable && !c.computed // a generated column is only looked at
          const id = idOf(c), ed = edited?.[c.name], hit = best === id || (!best && follow === id)
          const val = geom?.[i] ?? show(ed, cells[i])
          const open = editing?.id === id && editing.row === row
          return (
            <div key={id} ref={hit ? hitRef : undefined} aria-current={hit || undefined} data-edited={ed !== undefined ? '' : undefined} className={`pl-3.5 pr-2.5 py-[7px] border-b border-hair ${can && !open ? 'cursor-pointer' : ''} ${ed !== undefined ? 'shadow-[inset_2px_0_0_var(--edit)]' : ''} ${hit ? 'bg-tint' : can && !open ? 'hover:bg-hover' : ''}`}
              onClick={() => !open && begin(c, id, val)} title={can && !open ? 'Click to edit' : editable ? computedNote(c) || undefined : undefined}>
              <div className="font-mono text-small text-ink-2 min-h-6 flex items-center gap-[5px]">{c.pk && <Icon n="key" size={8} className="text-accent-ink" />}<span className="font-medium wrap-anywhere"><bdi>{markOrder(c.name)}</bdi></span><span className="text-ink-3 text-caption flex-1 min-w-0 ml-[3px] truncate">{c.type}</span>
                {can && <button className="btn-ghost btn-icon" aria-label={`Open ${c.name} in the editor`} title="Open in the editor" onClick={(e) => { e.stopPropagation(); setEditing(null); onOpen(id) }}><Icon n="pencil" /></button>}</div>
              {open ? (
                <div onClick={(e) => e.stopPropagation()}>
                  {/* JSON keeps the colours it is shown in while it is edited: the textarea's text is transparent over a coloured
                      copy with the same font, padding, wrapping and scroll position (half-typed JSON is coloured token by token) */}
                  <div className="relative bg-canvas rounded-md">
                  {/^\s*[[{]/.test(draft) && <pre ref={under} aria-hidden className="[&_bdi]:[unicode-bidi:normal] absolute inset-0 m-0 overflow-hidden [scrollbar-gutter:stable] border border-transparent px-2 py-[3px] leading-5 font-mono [font-stretch:80%] text-small whitespace-pre-wrap break-words pointer-events-none" dangerouslySetInnerHTML={{ __html: colour(draft, null) + '\n' }} />}
                  <textarea autoFocus className={`relative block w-full font-mono text-small min-h-[3.5em] max-h-[40vh] resize-y [scrollbar-gutter:stable] ${/^\s*[[{]/.test(draft) ? 'bg-transparent! text-transparent caret-[var(--ink)] selection:bg-[color-mix(in_srgb,var(--accent)_30%,transparent)]' : 'bg-canvas'}`} aria-label={`Value of ${c.name}`} dir={/^\s*[[{]/.test(draft) ? undefined : 'auto'} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)}
                    onScroll={(e) => { if (under.current) under.current.scrollTop = e.currentTarget.scrollTop }}
                    onBlur={() => commit(c.name)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(val ?? ''); setEditing(null) } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(c.name) } }} />
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1" onMouseDown={(e) => e.preventDefault()}>
                    <button onClick={() => quick(c.name, { $: 'empty' })}>EMPTY</button>
                    <button onClick={() => quick(c.name, { $: 'null' })}>NULL</button>
                    <button onClick={() => quick(c.name, { $: 'default' })}>DEFAULT</button>
                    <button onClick={() => quick(c.name, { $expr: 'NOW()' })}>NOW()</button>
                    {isJson(draft) && <><button onClick={() => setDraft(prettyJson(draft))}>PRETTY</button><button onClick={() => setDraft(minify(draft))}>MINIFY</button></>}
                  </div>
                </div>
              ) : (
                <div dir={val !== null && ownWay(val) ? 'auto' : undefined} data-value className={`font-mono text-body text-left whitespace-pre-wrap wrap-anywhere max-h-[9em] overflow-hidden ${ed !== undefined ? 'text-edit' : val === null ? (hit ? 'text-ink-2' : 'text-ink-3') : ''} ${val === null ? 'italic' : ''}`}>{val === null ? 'NULL' : val.length > SHOWN ? markOrder(clip(val, SHOWN)) : isJsonDoc(val) ? <span dangerouslySetInnerHTML={{ __html: colour(markOrder(pretty ? prettyJson(val) : val), null) }} /> : markOrder(pretty ? prettyJson(val) : val)}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
