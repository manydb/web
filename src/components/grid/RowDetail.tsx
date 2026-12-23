import { colour, isJsonDoc } from './JsonView'
import { useEffect, useRef, useState } from 'react'
import { clip, type ResultCol, type Val } from '../../utils/api'
import { prettyJson, show } from './Grid'
import { reformat } from '../../utils/jsonText'
import { keepBreaks } from '../../utils/lineBreaks'
import { manyLines } from '../../utils/failure'
import { Icon } from '../shell/Icon'
import { Splitter } from '../shell/Splitter'

type Props = {
  columns: ResultCol[]
  cells: (string | null)[] // the cursor row as the server sent it
  edited?: Record<string, Val> // pending edits on the cursor row
  hasRow: boolean // a row is selected
  rows: number // how many rows the selection holds: an edit applies to every one of them
  editable: boolean
  cursorCol: number // the cell the grid cursor is on: its field follows
  fieldQ: string; onFieldQ: (q: string) => void; best: string
  pretty: boolean // auto_pretty_json
  onSet: (col: string, v: Val) => void
  onOpen: (col: string) => void // the full popover
  onClose: () => void
}

const minify = (t: string) => reformat(t, 0) ?? t
const SHOWN = 5000 // characters of a value drawn in the panel, more than fits in its box
const isJson = (t: string) => /^\s*[{[]/.test(t) && reformat(t, 0) !== null

// RowDetail is the side panel for the cursor row: every field, edited in place. With several rows selected (shift-click / shift-arrows)
// an edit is applied to the field in every selected row, one pending change per row. Quick values are EMPTY / NULL / DEFAULT / NOW(); JSON gets PRETTY / MINIFY.
export function RowDetail({ columns, cells, edited, hasRow, rows, editable, cursorCol, fieldQ, onFieldQ, best, pretty, onSet, onOpen, onClose }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const follow = columns[cursorCol]?.name
  const hitRef = useRef<HTMLDivElement | null>(null)
  const under = useRef<HTMLPreElement>(null) // the coloured copy of a JSON value being edited
  useEffect(() => { hitRef.current?.scrollIntoView({ block: 'nearest' }) }, [follow, best])
  const begin = (name: string, val: string | null) => { if (!editable) return; if (manyLines(val)) return onOpen(name); setEditing(name); setDraft(val ?? '') }
  const commit = (name: string, val: string | null) => { setEditing(null); const v = keepBreaks(val ?? '', draft); if (v !== (val ?? '')) onSet(name, v) }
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
          const ed = edited?.[c.name], hit = best === c.name || (!best && follow === c.name)
          const val = show(ed, cells[i])
          const open = editing === c.name
          return (
            <div key={c.name} ref={hit ? hitRef : undefined} className={`pl-3.5 pr-2.5 py-[7px] border-b border-hair ${editable && !open ? 'cursor-pointer' : ''} ${ed !== undefined ? 'shadow-[inset_2px_0_0_var(--edit)]' : ''} ${hit ? 'bg-tint' : editable && !open ? 'hover:bg-hover' : ''}`}
              onClick={() => !open && begin(c.name, val)} title={editable && !open ? 'Click to edit' : undefined}>
              <div className="font-mono text-small text-ink-2 min-h-6 flex items-center gap-[5px]">{c.pk && <Icon n="key" size={8} className="text-accent-ink" />}<span className="font-medium wrap-anywhere">{c.name}</span><span className="text-ink-3 text-caption flex-1 min-w-0 ml-[3px] truncate">{c.type}</span>
                {editable && <button className="btn-ghost btn-icon" aria-label={`Open ${c.name} in the editor`} title="Open in the editor" onClick={(e) => { e.stopPropagation(); setEditing(null); onOpen(c.name) }}><Icon n="pencil" /></button>}</div>
              {open ? (
                <div onClick={(e) => e.stopPropagation()}>
                  {/* JSON keeps the colours it is shown in while it is edited: the textarea's text is transparent over a coloured
                      copy with the same font, padding, wrapping and scroll position (half-typed JSON is coloured token by token) */}
                  <div className="relative bg-canvas rounded-md">
                  {/^\s*[[{]/.test(draft) && <pre ref={under} aria-hidden className="absolute inset-0 m-0 overflow-hidden [scrollbar-gutter:stable] border border-transparent px-2 py-[3px] leading-5 font-mono [font-stretch:80%] text-small whitespace-pre-wrap break-words pointer-events-none" dangerouslySetInnerHTML={{ __html: colour(draft, null) + '\n' }} />}
                  <textarea autoFocus className={`relative block w-full font-mono text-small min-h-[3.5em] max-h-[40vh] resize-y [scrollbar-gutter:stable] ${/^\s*[[{]/.test(draft) ? 'bg-transparent! text-transparent caret-[var(--ink)] selection:bg-[color-mix(in_srgb,var(--accent)_30%,transparent)]' : 'bg-canvas'}`} aria-label={`Value of ${c.name}`} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)}
                    onScroll={(e) => { if (under.current) under.current.scrollTop = e.currentTarget.scrollTop }}
                    onBlur={() => commit(c.name, val)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(val ?? ''); setEditing(null) } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(c.name, val) } }} />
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
                <div className={`font-mono text-body whitespace-pre-wrap wrap-anywhere max-h-[9em] overflow-hidden ${ed !== undefined ? 'text-edit' : val === null ? (hit ? 'text-ink-2' : 'text-ink-3') : ''} ${val === null ? 'italic' : ''}`}>{val === null ? 'NULL' : val.length > SHOWN ? clip(val, SHOWN) : isJsonDoc(val) ? <span dangerouslySetInnerHTML={{ __html: colour(pretty ? prettyJson(val) : val, null) }} /> : pretty ? prettyJson(val) : val}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
