import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { markOrder } from '../../utils/visible'
import { ownWay } from '../../utils/bidi'
import { clip, type ResultCol, type Sort, type Val } from '../../utils/api'
import { cellText as rawShown, isRaw } from '../../utils/rawtext'
import type { CellTarget } from './CellEditor'
import { geomText } from '../../utils/geom'
import { rowOrder } from '../../utils/results'
import { columnsIn } from '../../utils/columns'
import { useColumnView } from './useColumnView'
import { numericColumn } from './numeric'
import { Icon } from '../shell/Icon'

export { isNumeric } from './numeric'

export type GridRow = { key: string; cells: (string | null)[]; state: 'clean' | 'new' | 'deleted'; geom?: Record<number, string> /* the text of the cells that hold a geometry, by column */; notText?: number[] /* the columns that hold a text that is not UTF-8 */; isText?: number[] /* and another one that can read like binary data */ }

type Props = {
  columns: ResultCol[]
  rows: GridRow[]
  sort?: Sort[]
  onSort?: (col: string, additive: boolean) => void
  // editing is on when editable is set; edited maps rowKey -> colName -> value shown instead of the server's
  edited?: Record<string, Record<string, Val>>
  editable?: boolean
  // Enter or a double-click opens the cell in the popover; the owner renders it
  onOpen?: (t: CellTarget) => void
  selected?: string | null
  onSelect?: (rowKey: string | null) => void // null: Esc deselected the row
  // Rows marked with the box before their number: any rows of the page, not only a run of them. The owner's row actions work on them.
  // Without onMark the grid draws no boxes. The box shows under the pointer, stays while its row is marked, and all of them show once one is.
  marked?: ReadonlySet<string>
  onMark?: (keys: string[], on: boolean) => void
  onSpace?: () => void
  ctx?: 'grid' | 'results'
  colRef?: { current: number } // the cursor column, for copy_cells
  onHeaderMenu?: (col: string, x: number, y: number) => void // right-click on a column header
  pretty?: boolean // auto_pretty_json
  widths?: Record<string, number> // column name -> px (the owner converts from the saved cells)
  onResize?: (col: string, px: number | null) => void // a header edge was dragged; null = double-click, back to the default
  focusCell?: { row: string; col: number; n: number } | null // move the cursor here (find); n changes on every request
  onCursor?: (col: number, range: Range | null) => void // the cursor column and the shift-selected rectangle changed
  onFind?: (dir: 0 | 1 | -1) => void // / opens find, n / N step through the matches
  zebra?: boolean // [table] alternating_rows
  spatial?: boolean // [table] decode_spatial: geometries show as text
  colTips?: Record<string, string> // column name -> header tooltip (type, nullable, default, key)
  onCellMenu?: (x: number, y: number) => void // right-click on a cell, Shift+F10 or the ContextMenu key
  onAddRow?: () => void // double-click in the empty space below the last row
  onAddColumn?: () => void // double-click in the empty space beside the last column header
  of?: string // which answer of the server the rows are, where their keys do not tell: another one drops the shift-selected rectangle
  empty?: ReactNode // shown under the headers when there are no rows
}

// A rectangle of cells, as indexes into rows and columns (inclusive).
export type Range = { r0: number; r1: number; c0: number; c1: number }

const ROW_H = 26, HEAD_H = 30
const COL_W = 160
const MIN_W = 40, MAX_W = 960
const AUTO_MIN = 64, AUTO_MAX = 360, SAMPLE = 200

const idOf = (c: ResultCol) => c.id ?? c.name

// one character of the data face, measured once (Martian Mono at 80% width is narrower than a generic monospace guess)
let charW = 0
const charWidth = () => {
  if (charW) return charW
  if (typeof document === 'undefined') return 7
  const el = document.createElement('span')
  el.className = 'font-mono text-small'; el.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'; el.textContent = '0'.repeat(20)
  document.body.appendChild(el); charW = el.getBoundingClientRect().width / 20 || 7; el.remove()
  return charW
}
// a column's starting width: wide enough for its name and the longest of the first rows, within limits
const autoWidth = (c: ResultCol, i: number, rows: GridRow[]) => {
  let n = c.name.length + (c.pk ? 2 : 0) + 2 // room for the sort arrow
  for (const r of rows.slice(0, SAMPLE)) { const v = r.cells[i]; const l = v === null ? 4 : v.length; if (l > n) n = l; if (n * charWidth() + 20 >= AUTO_MAX) break }
  return Math.max(AUTO_MIN, Math.min(AUTO_MAX, Math.round(n * charWidth()) + 20))
}

// one ledger cell: hairline right and bottom rules, clipped to a single line
const LINE = 'border-[color:var(--grid-line,color-mix(in_srgb,var(--rule)_72%,transparent))]'
const CELL = `px-[9px] overflow-hidden text-ellipsis whitespace-nowrap flex-none border-r ${LINE}`
const ROW = 'h-[26px] leading-[25px] border-b'
const HEAD = 'h-[29px] leading-[29px] font-medium select-none' // and the header's own rule under it
// after the last column the row goes on to the edge of the pane, with its line and its ground
const FILL = "after:content-[''] after:flex-1 after:border-b after:border-[color:var(--grid-line,color-mix(in_srgb,var(--rule)_72%,transparent))]"
// the sticky row-number column: its grounds are opaque, for the cells scroll under it
const LN = 'sticky left-0 z-[2] text-right cursor-pointer text-caption'
// the box that marks a row: the size of the digits beside it, in the connection's colour when it is on
const BOX = 'size-[13px] m-0 p-0 flex-none cursor-pointer'
const SEL_BG = 'bg-[var(--selection,color-mix(in_srgb,var(--accent)_13%,transparent))]' // bg-tint
const SEL_LN = 'bg-[color-mix(in_srgb,var(--accent)_13%,var(--canvas))]'
const SEL_FILL = 'after:bg-[var(--selection,color-mix(in_srgb,var(--accent)_13%,transparent))]' // SEL_BG
const CUR_BG = 'bg-[var(--selection,color-mix(in_srgb,var(--accent)_24%,transparent))]' // bg-tint-2
const MOD_BG = 'bg-[var(--modified-row,color-mix(in_srgb,var(--edit)_12%,transparent))]'
const NEW_BG = 'bg-[var(--new-row,transparent)]'
const DEL_BG = 'bg-[var(--deleted-row,transparent)]'
const ZEBRA = 'bg-[color-mix(in_srgb,var(--ink)_3%,transparent)]', ZEBRA_FILL = 'after:bg-[color-mix(in_srgb,var(--ink)_3%,transparent)]'
const CUR = 'rounded-[2px] shadow-[inset_0_0_0_1.5px_var(--cell-ring,var(--accent))]' // --cell-ring: styles.css, for a theme with a cell_selection

// [table] auto_pretty_json: a JSON value shows with spaces after its separators; in a grid cell only when that still fits the column.
export function prettyJson(v: string, indent = 2): string {
  const t = v.trim()
  if (t.length < 2 || (t[0] !== '{' && t[0] !== '[')) return v
  return reformat(t, indent) ?? v
}
import { colour, isJsonDoc } from './JsonView'
import { reformat } from '../../utils/jsonText'
const prettyCell = (v: string) => { const one = prettyJson(v, 1).replace(/\n\s*/g, ' '); return one.length <= 20 ? one : v }

// cellText: a JSON value in a cell is coloured like the Tree view; anything else is plain text
// shortcut: the parse is cached per text (a cursor move re-renders every visible cell), dropped wholesale at 2000 entries; an LRU if that churns
const jsonHtml = new Map<string, string | null>()
const cellText = (s: string) => {
  let h = jsonHtml.get(s)
  if (h === undefined) { if (jsonHtml.size > 2000) jsonHtml.clear(); h = isJsonDoc(s) ? colour(markOrder(s), null) : null; jsonHtml.set(s, h) }
  return h === null ? markOrder(s) : <span dangerouslySetInnerHTML={{ __html: h }} />
}

export const show = (v: Val | undefined, server: string | null): string | null => {
  if (v === undefined) return server
  if (v === null) return null
  if (typeof v === 'string') return v
  if ('$expr' in v) return v.$expr
  if (isRaw(v)) return rawShown(v)
  return v.$ === 'null' ? null : v.$ === 'default' ? 'DEFAULT' : ''
}

// what a cell shows besides its text: NULL, the empty string and a pending DEFAULT are dim italic marks
const specialOf = (v: Val | undefined, shown: string | null, isNew: boolean): '' | 'null' | 'empty' | 'default' =>
  shown === null ? 'null' : v !== undefined && typeof v === 'object' && v !== null && '$' in v ? (v.$ === 'default' ? 'default' : v.$ === 'empty' ? 'empty' : '') : isNew && v === undefined ? 'default' : shown === '' && !isNew ? 'empty' : ''

export function Grid({ columns, rows, sort, onSort, edited, editable, onOpen, selected, onSelect, marked, onMark, onSpace, ctx = 'grid', colRef, onHeaderMenu, pretty, widths, onResize, focusCell, onCursor, onFind, zebra, spatial, colTips, onCellMenu, onAddRow, onAddColumn, of, empty }: Props) {
  const scroller = useRef<HTMLDivElement>(null), uid = useId() // two grids can be on the page
  const [col, setColState] = useState(0) // the cursor column; the cursor row is `selected`
  const setCol = (c: number) => { setColState(c); if (colRef) colRef.current = c }
  // hiding the cursor column leaves the cursor past the end: pull it back so reads of columns[col] stay valid
  useEffect(() => {
    if (columns.length && col > columns.length - 1) setCol(columns.length - 1)
    else if (colRef && colRef.current > Math.max(0, columns.length - 1)) colRef.current = Math.max(0, columns.length - 1)
  }, [columns.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const defs = useMemo<ColumnDef<GridRow>[]>(
    () => columns.map((c, i) => ({ id: String(i), header: c.name, accessorFn: (r) => r.cells[i] })), // by position: a column can have no name, and the table refuses an empty id
    [columns],
  )
  const table = useReactTable({ data: rows, columns: defs, getCoreRowModel: getCoreRowModel(), manualSorting: true })
  // scrollPaddingEnd: the rows start under the header, so without it a row that is scrolled to from above stays below the edge, out of view
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW_H, overscan: 12, scrollPaddingEnd: HEAD_H })
  const [drag, setDrag] = useState<{ name: string; px: number } | null>(null)
  // widths: a drag wins, then a saved width, then one sized from the first rows (computed once per column set, so paging does not shift the columns)
  const colKey = columns.map((c) => `${c.name}\0${c.type}`).join('\n') // each page brings a new columns array: key on what it holds
  const auto = useMemo(() => columns.map((c, i) => autoWidth(c, i, rows)), [colKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const colW = columns.map((c, i) => (drag?.name === idOf(c) ? drag.px : widths?.[idOf(c)] ?? auto[i] ?? COL_W))
  const numeric = useMemo(() => columns.map((c, i) => numericColumn(c.type, i, rows)), [columns, rows])
  const lefts = colW.reduce<number[]>((a, _w, i) => (a.push(i ? a[i - 1] + colW[i - 1] : 0), a), [])
  const lnW = Math.max(40, Math.ceil(String(rows.length).length * charWidth()) + 18) + (onMark ? 20 : 0) // six digits and more need a wider number column; the box of a row stands before its number
  const anyMarked = !!marked?.size, allMarked = rows.length > 0 && rows.every((r) => marked?.has(r.key))
  // a shift-click on a box marks every row from the one marked last to this one, as in a list of files. The row is kept by its key,
  // and forgotten once no row is marked: another page, sort or filter clears the marks and has other rows in its place
  const lastMark = useRef<string | null>(null), shiftMark = useRef(false)
  useEffect(() => { if (!anyMarked) lastMark.current = null }, [anyMarked])
  const markAt = (i: number, on: boolean) => {
    const last = shiftMark.current && lastMark.current !== null ? rows.findIndex((r) => r.key === lastMark.current) : -1, from = last < 0 ? i : last
    onMark?.(rows.slice(Math.min(from, i), Math.max(from, i) + 1).map((r) => r.key), on)
    lastMark.current = rows[i].key; shiftMark.current = false
  }
  const width = lnW + colW.reduce((a, b) => a + b, 0)
  // only the columns near the view are drawn. The cursor's stay in the page (the menus open at them), and so does a header whose edge has the keyboard focus
  const view = useColumnView(scroller)
  const [held, setHeld] = useState(-1)
  const drawn = columnsIn(lefts, colW, view, [col, colRef?.current ?? col, held])
  // the space of the columns left out before the n-th drawn one
  const gap = (n: number) => { const p = drawn[n - 1]; return lefts[drawn[n]] - (n ? lefts[p] + colW[p] : 0) || undefined }
  const startResize = (e: React.MouseEvent, name: string, from: number) => {
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX
    let px = from
    const move = (m: MouseEvent) => { px = Math.max(MIN_W, Math.min(MAX_W, from + m.clientX - x0)); setDrag({ name, px }) }
    const off = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); dragOff.current = null }
    const up = () => { off(); setDrag(null); if (px !== from) onResize?.(name, px) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
    dragOff.current = off
  }
  const dragOff = useRef<(() => void) | null>(null) // a grid closed mid-drag takes its window listeners with it
  useEffect(() => () => dragOff.current?.(), [])
  // shift-selected rectangle: the anchor is where the shift movement started, the other corner is the cursor
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null)
  const curRow = rows.findIndex((r) => r.key === selected)
  const range: Range | null = anchor && curRow >= 0 && (anchor.r !== curRow || anchor.c !== col)
    ? { r0: Math.min(anchor.r, curRow), r1: Math.max(anchor.r, curRow), c0: Math.min(anchor.c, col), c1: Math.max(anchor.c, col) } : null
  const rangeKey = range ? `${range.r0},${range.r1},${range.c0},${range.c1}` : ''
  useEffect(() => { onCursor?.(col, range) }, [col, rangeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // a sort, filter or refresh re-orders the rows under the anchor's index, so the range would cover other rows
  const order = rowOrder(rows)
  useEffect(() => { setAnchor(null) }, [order, columns.length, of])
  const reveal = (cc: number) => { // keep column cc in view (the sticky row-number column covers the first lnW px)
    const el = scroller.current
    if (!el) return
    const left = lefts[cc] ?? 0, w = colW[cc] ?? COL_W
    if (left < el.scrollLeft) el.scrollLeft = left
    else if (left + w > el.scrollLeft + el.clientWidth - lnW) el.scrollLeft = left + w - el.clientWidth + lnW
  }
  useEffect(() => {
    if (!focusCell) return
    const r = rows.findIndex((x) => x.key === focusCell.row)
    if (r < 0) return
    setAnchor(null); setCol(focusCell.col); virt.scrollToIndex(r); reveal(focusCell.col)
  }, [focusCell?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  const inRange = (r: number, c: number) => !!range && r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1
  const sortOf = (name: string) => sort?.findIndex((s) => s.Column === name) ?? -1

  // the cell menu opens at the cursor cell for Shift+F10 / the ContextMenu key
  const menuAt = () => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-rk="${CSS.escape(selected ?? '')}"] [data-c="${col}"]`) ?? scroller.current
    const r = el?.getBoundingClientRect()
    if (r) onCellMenu?.(r.left + 12, r.bottom - 4)
  }
  const emptyDbl = (e: React.MouseEvent) => { // the empty space under the rows adds a row, beside the headers a column
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.fill) return
    const top = scroller.current?.getBoundingClientRect().top ?? 0
    if (e.clientY - top <= HEAD_H) onAddColumn?.(); else onAddRow?.()
  }
  const open = (row: GridRow, c: number, ro = false) => columns[c] && onOpen?.({ row: row.key, col: idOf(columns[c]), readOnly: ro || !editable || row.state === 'deleted' })
  const onKey = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return // defaultPrevented: the keymap already dispatched it
    const idx = curRow
    const go = (r: number, c: number) => {
      const rr = Math.max(0, Math.min(rows.length - 1, r)), cc = Math.max(0, Math.min(columns.length - 1, c))
      if (e.shiftKey) { if (!anchor && idx >= 0) setAnchor({ r: idx, c: col }) } else setAnchor(null)
      if (rows[rr] && rows[rr].key !== selected) onSelect?.(rows[rr].key)
      setCol(cc); virt.scrollToIndex(rr); reveal(cc)
    }
    switch (e.key) {
      case 'ArrowDown': case 'j': go(idx < 0 ? 0 : idx + 1, col); break
      case 'ArrowUp': case 'k': go(idx < 0 ? 0 : idx - 1, col); break
      case 'ArrowRight': case 'l': go(idx < 0 ? 0 : idx, col + 1); break
      case 'ArrowLeft': case 'h': go(idx < 0 ? 0 : idx, col - 1); break
      case 'Home': go(idx < 0 ? 0 : idx, 0); break
      case 'End': go(idx < 0 ? 0 : idx, columns.length - 1); break
      case 'PageDown': go(idx + 20, col); break
      case 'PageUp': go(idx - 20, col); break
      case 'Enter': if (idx >= 0) open(rows[idx], col); break
      case ' ': onSpace?.(); break
      case 'Escape': if (anchor) setAnchor(null); else if (anyMarked && onMark) onMark([...marked!], false); else if (selected) onSelect?.(null); else return; break
      case 'x': if (!onMark || idx < 0) return; markAt(idx, !marked?.has(rows[idx].key)); break // marks the cursor's row, as the box before its number does
      case 'ContextMenu': menuAt(); break
      case 'F10': if (!e.shiftKey) return; menuAt(); break
      case '/': if (!onFind) return; onFind(0); break
      case 'n': if (!onFind) return; onFind(1); break
      case 'N': if (!onFind) return; onFind(-1); break
      default: return
    }
    e.preventDefault()
  }

  const heads = table.getHeaderGroups()[0]?.headers ?? []
  const items = virt.getVirtualItems()
  // the focus stays on the grid: this names the cursor's cell to a screen reader. A row that is scrolled away is not in the page
  const active = curRow >= 0 && col < columns.length && items.some((v) => v.index === curRow) ? `${uid}-${curRow}-${col}` : undefined
  return (
    <div className="flex-1 min-h-30 overflow-auto relative text-small bg-canvas font-mono outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--accent)]" ref={scroller} data-ctx={ctx} tabIndex={0} onKeyDown={onKey} onDoubleClick={emptyDbl} role="grid" aria-label={ctx === 'results' ? 'Query result' : 'Table data'} aria-multiselectable={onMark ? true : undefined} aria-activedescendant={active} aria-rowcount={rows.length + 1} aria-colcount={columns.length}>
      <div className="sticky top-0 z-[3] flex min-w-full bg-panel border-b border-rule" style={{ width }} data-fill="1" role="row" aria-rowindex={1} onFocus={(e) => setHeld(Number((e.target as HTMLElement).closest<HTMLElement>('[data-h]')?.dataset.h ?? -1))}>
        {/* a cell over the row numbers, or every header would be read for the column beside it */}
        {onMark
          ? <div className={`${CELL} ${HEAD} ${LN} flex items-center justify-between text-ink-3 bg-panel cursor-default`} style={{ width: lnW }} role="cell">
            <input type="checkbox" tabIndex={-1} className={BOX} aria-label="Mark all rows on this page" title="Mark all rows on this page" checked={allMarked} ref={(el) => { if (el) el.indeterminate = anyMarked && !allMarked }} onChange={(e) => onMark(rows.map((r) => r.key), e.target.checked)} /><span aria-hidden>#</span></div>
          : <div className={`${CELL} ${HEAD} ${LN} text-ink-3 bg-panel`} style={{ width: lnW }} role="cell"><span aria-hidden>#</span></div>}
        {drawn.map((c, n) => {
          const h = heads[c], id = idOf(columns[c])
          const i = sortOf(id)
          return (
            <div key={h.id} data-h={h.index} role="columnheader" aria-colindex={c + 1} aria-sort={i < 0 ? undefined : sort![i].Desc ? 'descending' : 'ascending'} aria-haspopup={onHeaderMenu ? 'menu' : undefined} className={`${CELL} ${HEAD} relative flex text-small cursor-pointer hover:text-ink hover:bg-hover ${numeric[h.index] ? 'justify-end' : ''} ${i >= 0 ? 'text-ink' : 'text-ink-2'}`} style={{ width: colW[h.index], marginLeft: gap(n) }} title={`${colTips?.[id] ?? `${id} (${columns[h.index]?.type})`}${onSort ? '\nClick to sort, shift-click to add a column' : ''}`}
              onClick={(e) => onSort?.(id, e.shiftKey)} onContextMenu={(e) => { if (onHeaderMenu) { e.preventDefault(); onHeaderMenu(id, e.clientX, e.clientY) } }}>
              {columns[h.index]?.pk ? <span className="flex-none self-center text-accent-ink mr-[5px]" title="primary key" aria-label="primary key"><Icon n="key" size={8} /></span> : null}<span className="truncate">{flexRender(h.column.columnDef.header, h.getContext())}</span>
              {i >= 0 && <span className="flex-none text-accent-ink ml-1 text-caption" aria-label={sort![i].Desc ? 'descending' : 'ascending'}>{sort![i].Desc ? '▼' : '▲'}{sort!.length > 1 ? i + 1 : ''}</span>}
              {onResize && <span role="separator" aria-orientation="vertical" aria-label={`Resize ${id}`} aria-valuenow={colW[h.index]} aria-valuemin={MIN_W} aria-valuemax={MAX_W} tabIndex={0}
                onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); onResize(id, Math.max(MIN_W, Math.min(MAX_W, colW[h.index] + (e.key === 'ArrowRight' ? 16 : -16)))) }}
                className="absolute right-0 top-0 h-full w-[6px] cursor-col-resize hover:bg-accent/40" onMouseDown={(e) => startResize(e, id, colW[h.index])} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); onResize(id, null) }} />}
            </div>
          )
        })}
      </div>
      <div className="relative min-w-full" style={{ height: virt.getTotalSize(), width }}>
        {items.map((v) => {
          const row = rows[v.index]
          const sel = selected === row.key, mk = !!marked?.has(row.key)
          const del = row.state === 'deleted', isNew = row.state === 'new'
          const band = zebra && v.index % 2 === 1 ? ZEBRA : ''
          return (
            <div key={row.key} data-rk={row.key} data-fill="1" className={`group flex absolute left-0 w-full ${FILL} ${sel || mk ? SEL_FILL : band ? ZEBRA_FILL : 'hover:after:bg-hover'}`}
              style={{ top: v.start, height: ROW_H }} role="row" aria-rowindex={v.index + 2} aria-selected={sel || mk}>
              <div className={`${CELL} ${ROW} ${LN} ${onMark ? 'flex items-center justify-between' : ''} ${del ? 'line-through decoration-1' : ''} ${sel || mk ? SEL_LN : 'bg-canvas group-hover:bg-[color-mix(in_srgb,var(--ink)_6%,var(--canvas))]'} ${isNew ? 'text-new' : sel ? 'text-accent-ink' : del ? 'text-del' : 'text-ink-3'} ${
                sel ? 'font-semibold shadow-[inset_2px_0_0_var(--accent)]' : isNew ? 'font-semibold shadow-[inset_2px_0_0_var(--new)]' : ''}`} style={{ width: lnW }} role="rowheader" aria-label={row.state === 'new' ? 'New row, select' : `Row ${v.index + 1}, select`} onClick={(e) => { if (!e.shiftKey) setAnchor(null); onSelect?.(row.key) }}>
                {onMark && <input type="checkbox" tabIndex={-1} className={`${BOX} ${mk || anyMarked ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}`} aria-label={row.state === 'new' ? 'Mark the new row' : `Mark row ${v.index + 1}`} title="Mark this row (x). Shift-click marks every row from the last one marked." checked={mk}
                  onClick={(e) => { e.stopPropagation(); shiftMark.current = e.shiftKey }} onChange={(e) => markAt(v.index, e.target.checked)} />}
                <span>{row.state === 'new' ? '+' : v.index + 1}</span></div>
              {drawn.map((i, n) => {
                const c = columns[i]
                const ed = edited?.[row.key]?.[c.name]
                const val = show(ed, row.cells[i])
                const kind = specialOf(ed, val, isNew)
                const wkt = (spatial && geomText(row, i, val)) || null
                const rtl = !kind && ownWay(val!) // such a value starts at its right end: that end must show when it is cut
                const cur = sel && col === i, picked = ed === undefined && (sel || mk || inRange(v.index, i)) // picked: with a theme that has a cell_selection styles.css sets its text, and the ground of the cursor's cell
                return (
                  <div key={idOf(c)} id={`${uid}-${v.index}-${i}`} data-c={i} role="gridcell" dir={rtl ? 'auto' : undefined} aria-colindex={i + 1} aria-selected={sel && col === i} data-selected={picked ? '' : undefined} data-edited={ed !== undefined && !del ? '' : undefined} className={`${CELL} ${ROW} ${numeric[i] ? 'text-right' : rtl ? 'text-left' : ''} ${kind ? 'italic' : ''} ${
                      del ? 'text-del line-through decoration-1' : ed !== undefined ? 'text-edit' : kind ? (picked ? 'text-ink-2' : 'text-ink-3') : ''} ${
                      ed !== undefined ? MOD_BG : cur ? CUR_BG : picked ? SEL_BG : del ? DEL_BG : isNew ? NEW_BG : band || 'group-hover:bg-hover'} ${
                      cur ? CUR : ed !== undefined ? 'shadow-[inset_0_-2px_0_var(--edit)]' : ''}`} style={{ width: colW[i], marginLeft: gap(n) }}
                    title={clip(ed !== undefined ? `was: ${(spatial && row.geom?.[i]) || (row.cells[i] ?? 'NULL')}` : (wkt ?? val ?? 'NULL'), 2000)}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) { onSelect?.(row.key); setCol(i); return open(row, i, true) } // ctrl+click: quick look (read only)
                      if (e.shiftKey && curRow >= 0) { if (!anchor) setAnchor({ r: curRow, c: col }) } else setAnchor(null); onSelect?.(row.key); setCol(i)
                    }}
                    onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onSelect?.(row.key); setCol(i); open(row, i, true) } }} // middle-click: quick look
                    onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }}
                    onContextMenu={(e) => { if (!onCellMenu) return; e.preventDefault(); if (!inRange(v.index, i)) { setAnchor(null); onSelect?.(row.key); setCol(i) } onCellMenu(e.clientX, e.clientY) }}
                    onDoubleClick={(e) => { e.stopPropagation(); open(row, i) }}>
                    {kind === 'null' ? 'NULL' : kind === 'default' ? 'DEFAULT' : kind === 'empty' ? "''" : wkt !== null ? clip(wkt, 2000) : (val!.length > 2000 ? markOrder(clip(val!, 2000)) : cellText(pretty ? prettyCell(val!) : val!))}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      {!rows.length && empty}
      <div data-fill="1" className="min-w-full" style={{ height: 40, width }} aria-hidden />
    </div>
  )
}
