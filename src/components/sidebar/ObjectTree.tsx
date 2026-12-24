// The scrolling list of the sidebar. Only the rows in view (and a few around them) are in the page: a schema can hold tens of
// thousands of objects. The sidebar says which rows there are and how one is drawn; the columns of an expanded table are added here.
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useQueries } from '@tanstack/react-query'
import { defaultRangeExtractor, measureElement, useVirtualizer, type Range, observeElementOffset } from '@tanstack/react-virtual'
import { api, keyOf, qs, type Column, type DbObject } from '../../utils/api'
import { placeRows } from '../../utils/treeplace'

export type TreeAria = { 'aria-level'?: number; 'aria-posinset'?: number; 'aria-setsize'?: number }
export type TreeRow = {
  key: string
  h: number // its height in px; with measure, the height until it is measured
  measure?: boolean
  level?: number // of a tree item, from 1; headings and messages have none
  stop?: boolean // the arrow keys stop at it: what it draws carries data-sb-item
  current?: boolean // the open table: focus moves here from the other panes
  moves?: boolean // opening a table reorders these rows, so the list does not hold on to them
  cols?: DbObject // an expanded table: its columns follow
  draw: (aria: TreeAria) => ReactNode
}

type Cols = { data?: Column[]; error: Error | null; isLoading: boolean }
// outside the component: with the same function, the result stays the same object until a query changes
const colsOf = (l: Cols[]) => l.map(({ data, error, isLoading }) => ({ data, error, isLoading }))
const COLS = 'pl-9 pr-2.5 font-mono text-caption text-ink-2'

// top: when it changes (the filter), the list is another one and starts at its first row
export function ObjectTree({ sid, sort, rows: given, top, onLeave, children }: { sid: string; sort: boolean; rows: TreeRow[]; top: string; onLeave: () => void; children?: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null)
  const open = new Map<string, DbObject>() // a table can be listed twice (Recent and Tables)
  for (const r of given) if (r.cols) open.set(r.cols.Kind + keyOf(r.cols), r.cols)
  const cols = useQueries({
    queries: [...open.values()].map((o) => ({ queryKey: ['sidecols', sid, o], queryFn: () => api<Column[]>('GET', `/sessions/${sid}/object/columns` + qs({ schema: o.Schema, name: o.Name, kind: o.Kind })), gcTime: 0 })),
    combine: colsOf,
  })
  const ids = [...open.keys()].join('\n')
  const rows = useMemo(() => {
    const out: TreeRow[] = [], seen = new Set<string>(), at = new Map(ids.split('\n').map((k, i) => [k, i]))
    for (const r of given) {
      let key = r.key
      while (seen.has(key)) key += "'" // overloaded functions share a name
      seen.add(key); out.push(key === r.key ? r : { ...r, key })
      const q = r.cols && cols[at.get(r.cols.Kind + keyOf(r.cols))!]
      if (!q) continue
      if (q.isLoading) out.push({ key: key + '\0loading', h: 20, draw: () => <div className={COLS}>Loading…</div> })
      if (q.error) out.push({ key: key + '\0error', h: 20, measure: true, draw: () => <div className={`${COLS} text-del wrap-anywhere`}>{q.error!.message}</div> })
      for (const c of sort ? [...(q.data ?? [])].sort((a, b) => a.Name.localeCompare(b.Name)) : q.data ?? []) {
        out.push({ key: key + '\0c' + c.Name, h: 20, level: r.level! + 1, draw: (aria) => <div className={`${COLS} flex gap-2 h-[20px] items-center`} role="treeitem" {...aria}><span className="flex-1 truncate">{c.PK ? '◆ ' : ''}{c.Name}</span><span className="text-ink-3 truncate max-w-[7em]">{c.Type}</span></div> })
      }
    }
    return out
  }, [given, cols, ids, sort])
  const place = useMemo(() => placeRows(rows.map((r) => r.level ?? 0)), [rows])

  // rows that stay in the page wherever the list is scrolled to: the one that has or last had the focus (a menu gives it back),
  // the open table and the first item, which are where the focus enters the list
  const [focused, setFocused] = useState('')
  const keep = useMemo(() => {
    const first = rows.findIndex((r) => r.stop), l = [rows.findIndex((r) => r.current), focused ? rows.findIndex((r) => r.key === focused) : -1]
    for (let i = 0; i <= first; i++) l.push(i)
    return l.filter((i) => i >= 0)
  }, [rows, focused])
  const [margin, setMargin] = useState(0) // the height of the notices above the rows
  const virt = useVirtualizer({
    count: rows.length, getScrollElement: () => scroller.current, overscan: 12, scrollMargin: margin,
    estimateSize: (i) => rows[i].h,
    // The virtualizer reads the scroll position again 150 ms after the last scroll event. A list hidden by then (the sidebar closed
    // right after a scroll) reads 0, and once shown again it drew the first rows while it stood far down: an empty list. A hidden
    // list keeps the place it had.
    observeElementOffset: (v, cb) => observeElementOffset(v, (offset, isScrolling) => cb(v.scrollElement?.getClientRects().length ? offset : v.scrollOffset ?? offset, isScrolling)),
    // a hidden sidebar reports a height of 0 for its rows: they keep the one they had, or the list scrolls up by it
    measureElement: (el, entry, v) => { const i = v.indexFromElement(el); return el.getClientRects().length ? measureElement(el, entry, v) : v.itemSizeCache.get(rows[i]?.key) ?? rows[i]?.h ?? 0 },
    getItemKey: useCallback((i: number) => rows[i].key, [rows]),
    rangeExtractor: useCallback((r: Range) => [...new Set([...defaultRangeExtractor(r), ...keep])].sort((a, b) => a - b), [keep]),
  })
  const drawn = virt.getVirtualItems()

  // When rows come or go above the view, what is in view stays where it is. The browser does this for rows that are all in the
  // page; here the first row in view is looked up in the new list. At the very top the list stays at the top.
  const was = useRef<{ rows: TreeRow[]; top: string; margin: number; drawn: { key: string; start: number; end: number; moves?: boolean }[] }>(undefined)
  const hid = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current!, l = list.current!
    if (!l.offsetParent) { hid.current = true; return } // the sidebar is hidden
    if (hid.current) { // shown again: the browser gives the list its place back without a scroll event, and a scroll made in the frame it was hidden in was never heard
      hid.current = false
      if (Math.abs(el.scrollTop - (virt.scrollOffset ?? 0)) > 1) el.dispatchEvent(new Event('scroll')) // the virtualizer reads the place again and draws the rows that stand there
    }
    const m = l.offsetTop, old = was.current, at = virt.scrollOffset ?? 0
    if (m !== margin) setMargin(m)
    was.current = { rows, top, margin: m, drawn: drawn.map((v) => ({ key: v.key as string, start: v.start - margin + m, end: v.end - margin + m, moves: rows[v.index].moves })) }
    if (!old || !at || (old.rows === rows && old.margin === m && old.top === top)) return
    let to = 0
    if (old.top === top) {
      const now = new Map(rows.map((r, i) => [r.key, i]))
      const seen = old.drawn.filter((v) => v.end > at && v.start < at + el.clientHeight && now.has(v.key)), hold = seen.find((v) => !v.moves) ?? seen[0]
      if (!hold) return
      to = at + virt.measurementsCache[now.get(hold.key)!].start - margin + m - hold.start
    }
    if (to !== at) { el.scrollTop = to; virt.scrollOffset = el.scrollTop }
  })

  const rowAt = (i: number) => list.current?.querySelector<HTMLElement>(`:scope > [data-index="${i}"] [data-sb-item]`)
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !t.matches('[data-sb-item]')) return // the buttons in a row answer their own keys
    e.preventDefault(); e.stopPropagation()
    const step = e.key === 'ArrowDown' ? 1 : -1
    let i = indexOf(t) + step
    while (rows[i] && !rows[i].stop) i += step
    if (!rows[i]) return
    if (!rowAt(i)) flushSync(() => setFocused(rows[i].key)) // draws it
    rowAt(i)?.focus()
  }
  return (
    <div ref={scroller} className="relative overflow-auto flex-1 pt-1 pb-3 [overflow-anchor:none]" role="tree" aria-label="Objects" onMouseLeave={onLeave}>
      {children}
      <div ref={list} className="relative" style={{ height: virt.getTotalSize() }} onKeyDown={onKeyDown} onFocus={(e) => setFocused(rows[indexOf(e.target)]?.key ?? '')}>
        {drawn.map((v) => {
          const r = rows[v.index]
          return <div key={r.key} data-index={v.index} ref={r.measure ? virt.measureElement : undefined} className="absolute inset-x-0" style={{ top: v.start - margin }}>
            {r.draw(r.level ? { 'aria-level': r.level, 'aria-posinset': place.pos[v.index], 'aria-setsize': place.size[v.index] } : {})}
          </div>
        })}
      </div>
    </div>
  )
}

const indexOf = (el: HTMLElement) => Number(el.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1)
