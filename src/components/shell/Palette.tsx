// Open Anything palette: fuzzy search over tables, tabs and actions.
import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icon'
import { endClick, pointerMoved, useReturnFocus } from './Layer'
import { raiseModal } from '../../utils/keys'

// found: a match whatever the label says (the server found it for the text). run gets true for alt+Enter: open the hit in a new tab
export type PaletteItem = { group: string; label: string; detail?: string; found?: boolean; run: (newTab?: boolean) => void }

// match scores a query against a label: -1 no match, lower is better. `^` anchors the start, `$` the end, otherwise fuzzy (substring first, then subsequence).
export function match(q: string, s: string): number {
  let t = q.toLowerCase().trim()
  const start = t.startsWith('^'), end = t.endsWith('$')
  if (start) t = t.slice(1)
  if (end) t = t.slice(0, -1)
  const h = s.toLowerCase()
  if (!t) return 0
  if ((start && !h.startsWith(t)) || (end && !h.endsWith(t))) return -1
  if (start || end) return 0
  const at = h.indexOf(t)
  if (at >= 0) return at
  let j = 0, first = -1, last = 0
  for (let i = 0; i < h.length && j < t.length; i++) if (h[i] === t[j]) { if (first < 0) first = i; last = i; j++ }
  return j === t.length && last - first + 1 <= t.length * 2 ? 1000 + last - first : -1
}

// what the interface calls things is set in the sans face; every other hit is a name from the database and mono
const WORDS = new Set(['action', 'feature', 'query'])
const HINT = 'inline-flex items-center gap-1 whitespace-nowrap'

// It is opened all day, so it has a frame of its own instead of Dialog's: no title bar, and nothing animates in.
// onText hears the search text and note is a line under the list (a search on the server).
// title, placeholder and empty make it the search of another list (the query builder's tables); those open nothing in a tab
export function Palette({ items, onClose, title, placeholder = 'Tables, queries, databases, actions…', empty = 'Nothing matches.', onText, note }: { items: PaletteItem[]; onClose: () => void; title?: string; placeholder?: string; empty?: string; onText?: (q: string) => void; note?: string }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0)
  const shown = items.map((it) => ({ it, s: ((s) => (s < 0 && it.found ? 2000 : s))(match(q, it.label)) })).filter((x) => x.s >= 0).sort((a, b) => a.s - b.s).slice(0, 60).map((x) => x.it)
  useEffect(() => onText?.(q), [q]) // eslint-disable-line
  const list = useRef<HTMLDivElement>(null), uid = useId()
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const pick = (it?: PaletteItem, newTab = false) => { if (it) { onClose(); it.run(newTab) } }
  useReturnFocus()
  const close = useRef(onClose); close.current = onClose
  const box = useRef<HTMLDivElement>(null)
  // heard on the window, as Dialog does: a click on the list has taken the focus out of the field. First (capture), so nothing under it closes as well
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close.current() } }
    const lower = raiseModal(box.current)
    window.addEventListener('keydown', key, true)
    return () => { lower(); window.removeEventListener('keydown', key, true) }
  }, [])
  const trap = (e: React.KeyboardEvent) => { // Tab goes round between the field and Esc
    if (e.key !== 'Tab' || e.defaultPrevented) return
    e.preventDefault()
    const l = [...box.current!.querySelectorAll<HTMLElement>('input, button')]
    l[(l.indexOf(document.activeElement as HTMLElement) + 1) % l.length].focus()
  }
  // closed on the click, not the press: the release must not land on what it covered; a press inside dragged out does not count
  const downOut = useRef(false)
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-backdrop px-4 pt-[16.5vh]" onMouseDown={(e) => { downOut.current = e.target === e.currentTarget }} onClick={(e) => { if (downOut.current && e.target === e.currentTarget) onClose(); downOut.current = false }}>
      <div ref={box} className="popover rounded-xl font-sans w-[620px] max-w-full max-h-[70vh] flex flex-col overflow-hidden focus:outline-none" role="dialog" aria-modal="true" aria-label={title ?? 'Open anything'} tabIndex={-1} onKeyDown={trap}>
        {title && <h2 className="flex-none m-0 px-3.5 pt-3 text-title">{title}</h2>}
        <div className="flex-none flex items-center gap-2.5 h-[46px] px-3.5 border-b border-rule text-ink-3"><Icon n="search" size={16} />
          <input autoFocus className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" aria-label="Search" role="combobox" aria-expanded={shown.length > 0} aria-controls={uid} aria-activedescendant={shown[at] && `${uid}-${at}`} placeholder={placeholder} value={q}
            onChange={(e) => { setQ(e.target.value); setAt(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(shown.length - 1, at + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) }
              else if (e.key === 'Enter') { e.preventDefault(); pick(shown[at], e.altKey) }
              else if (e.key === 'Tab' && shown[at]) { e.preventDefault(); setQ(shown[at].label); setAt(0) } // complete the keyword with the selected name
            }} />
          <button className="flex-none p-0 border-0 bg-transparent" onClick={onClose} aria-label="Close" title="Close (Esc)"><kbd className="block">Esc</kbd></button>
        </div>
        <div ref={list} className="flex-auto min-h-0 max-h-[50vh] overflow-auto overscroll-contain p-1" role="listbox" id={uid} aria-label="Results">
          {shown.map((it, i) => (
            <div key={it.group + it.label + i} role="option" id={`${uid}-${i}`} aria-selected={i === at} className={`flex items-center gap-3 h-8 px-2.5 rounded-md cursor-pointer ${i === at ? 'bg-soft-2' : ''}`} onMouseMove={(e) => { if (i !== at && pointerMoved(e)) setAt(i) }} onClick={() => { endClick(); pick(it) }}>
              <span className={`w-11 flex-none whitespace-nowrap text-caption font-medium ${i === at ? 'text-ink-2' : 'text-ink-3'}`}>{it.group}</span><span className={`flex-1 min-w-0 truncate ${WORDS.has(it.group) ? '' : 'font-mono text-small'}`}>{it.label}</span>{it.detail && <span className={`${i === at ? 'text-ink-2' : 'text-ink-3'} text-caption truncate max-w-[40%] ${/\s/.test(it.detail) ? '' : 'font-mono'}`}>{it.detail}</span>}
            </div>
          ))}
          {!shown.length && <div role="status" className="px-2.5 py-1.5 text-ink-2">{note || empty}</div>}
        </div>
        {!!shown.length && note && <div role="status" className="flex-none px-3.5 py-1.5 text-small text-edit">{note}</div>}
        <div className="flex-none flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 py-2 border-t border-rule text-caption text-ink-2"><span className={HINT}><kbd>Up</kbd><kbd>Down</kbd> move</span><span className={HINT}><kbd>Enter</kbd> {title ? 'choose' : 'open'}</span>{!title && <span className={HINT}><kbd>Alt+Enter</kbd> new tab</span>}<span className={HINT}><kbd>Tab</kbd> complete</span><span className={HINT}><kbd>^</kbd> starts</span><span className={HINT}><kbd>$</kbd> ends</span></div>
      </div>
    </div>
  )
}
