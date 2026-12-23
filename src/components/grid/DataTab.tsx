import { useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { liveSort, tableStateBody } from '../../utils/tablestate'
import { api, clip, qs, recentKey, type Column, type Filter, type FilterSet, type Meta, type ObjRef, type Plan, type ResultData, type SessionInfo, type Sort, type Val } from '../../utils/api'
import { PlanDialog, confirm } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { FilterBar } from './FilterBar'
import { Grid, show, type GridRow, type Range } from './Grid'
import { RowDetail } from './RowDetail'
import { FindBar, newFind, type FindState } from './GridFind'
import { StructureEditor, type StructureCtl } from './StructureEditor'
import { Triggers } from './Triggers'
import { cellMatches, findNext, replaceIn } from '../../utils/gridfind'
import { CellEditor, type CellTarget } from './CellEditor'
import { CopyAsDialog } from '../query/CopyAsDialog'
import { ExportDialog } from '../tools/ExportDialog'
import { ImportDialog } from '../tools/ImportDialog'
import { PageDialog } from './PageDialog'
import { pageBefore } from '../../utils/paging'
import { SetValueDialog } from './SetValueDialog'
import { discardQuestion, dupVals, emptyPend, insertsBody, leftOver, pendCount, rowsText, selectedRows, takeStep, toggleMarks, type Insert, type Pend, type Step } from '../../utils/pending'
import { SortDialog } from './SortDialog'
import { TabMenu } from '../shell/TabMenu'
import { Tree } from './Tree'
import { match } from '../shell/Palette'
import { Layer, MENU, at as place } from '../shell/Layer'
import { BulkUpdateDialog } from '../tools/BulkUpdateDialog'
import { ColumnDialog, planMoveColumn } from '../tools/ColumnDialogs'
import { copyText, formatRows, plainText, readClip, type CopyFormat } from '../../utils/copy'
import { cellsAs, columnText, rectOf, rectSize } from '../../utils/selection'
import { cannot } from '../shell/Logo'
import { columnDef, columnTip, listOf, menuItems } from '../../utils/contextmenu'
import { cfg } from '../../utils/config'
import { carriedOf, letGo, type Carried } from '../../utils/carry'
import { downHint, mayHaveSaved, saveFailed } from '../../utils/failure'
import { ItemMenu } from './ItemMenu'
import { Icon } from '../shell/Icon'
import { Splitter } from '../shell/Splitter'
import { JsonView } from './JsonView'
import { CENTER, FACT, FACTS, FRAME, H, NONE, TABLE } from './ledger'

type Edits = Record<string, Record<string, Val>>
const NO_COLUMNS: Column[] = [] // one array for all renders: the structure draft starts again with a new one
// one half of the table toolbar: its groups are apart as a toolbar's are
const HALF = 'flex flex-wrap items-center gap-x-4 gap-y-1.5 max-[760px]:gap-x-1.5'
type View = 'data' | 'structure' | 'json' | 'tree' | 'ddl'

export function DataTab({ sid, info, meta, obj, notify, active, initFilters, initView, carry, onHold, onFollow, onDirty, onFilters, onSql, onRenamed }: { carry?: string; onHold?: (get: () => Carried | null) => void; onSql?: (sql: string) => void; onRenamed?: (name: string) => void; sid: string; info: SessionInfo; meta: Meta; obj: ObjRef; notify: (m: string) => void; active?: boolean; initFilters?: FilterSet; initView?: View; onFollow?: (ref: ObjRef, f: FilterSet) => void; onDirty?: (dirty: boolean, lost?: number) => void; onFilters?: (f: FilterSet) => void }) {
  const base = `/sessions/${sid}`
  const refQ = qs({ schema: obj.Schema, name: obj.Name, kind: obj.Kind })
  const stateQ = qs({ conn: info.name, db: info.database, table: recentKey(obj) })

  const [view, setViewNow] = useState<View>(initView ?? 'data')
  const [carried] = useState(() => carriedOf(carry)) // unsent changes from before a reconnect, with the page they belong to
  useEffect(() => { if (carry) letGo(carry) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [filters, setFilters] = useState<FilterSet>(carried?.filters ?? { Filters: [], Or: false })
  const [sort, setSort] = useState<Sort[]>(carried?.sort ?? [])
  const [hidden, setHidden] = useState<string[]>([])
  const [showBar, setShowBar] = useState(false)
  const [offset, setOffset] = useState(carried?.offset ?? 0)
  const [limit, setLimit] = useState(carried?.limit ?? info.rowLimit)
  const page = info.rowLimit > 0 ? Math.min(limit, info.rowLimit) : limit // the server never returns more than [general] row_limit rows at once
  const [nonce, setNonce] = useState(0)
  const [exact, setExact] = useState(false)
  const [ready, setReady] = useState(false)

  const [edits, setEdits] = useState<Edits>(carried?.pend.edits ?? {})
  const [deletes, setDeletes] = useState<Set<string>>(carried?.pend.deletes ?? new Set())
  const [inserts, setInserts] = useState<Insert[]>(carried?.pend.inserts ?? [])
  const [selected, setSelected] = useState<string | null>(null)
  // Rows marked with the box before their number: any rows of the page, so Delete, Duplicate, Set value and Copy can work on a set that
  // is not a run (selectedRows). The keys are of this page's rows: a new page, sort, filter or reload starts with none.
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set())
  const mark = (keys: string[], on: boolean) => setMarked((m) => { const n = new Set(m); for (const k of keys) { if (on) n.add(k); else n.delete(k) } return n })
  const [detail, setDetail] = useState(false)
  const [cell, setCell] = useState<CellTarget | null>(null)
  const [trayOpen, setTrayOpen] = useState(true)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [planOwn, setPlanOwn] = useState(false) // the open plan was built from the staged cell edits (not from a tool dialog)
  const renamed = useRef<string | undefined>(undefined) // the open plan renames the table to this
  const toolPlan = (p: Plan, to?: string) => { renamed.current = to; setPlanOwn(false); setPlan(p) }
  const ownPlan = (p: Plan) => { renamed.current = undefined; setPlanOwn(true); setPlan(p) }
  const [dlg, setDlg] = useState<'' | 'export' | 'import' | 'copyas' | 'cellsas' | 'setvalue' | 'sort' | 'page' | 'bulk'>('')
  const [fieldQ, setFieldQ] = useState('') // row detail: Search for field…
  const [section, setSection] = useState('') // structure section to scroll to (show_index, triggers)
  const [hmenu, setHmenu] = useState<{ x: number; y: number; col: string } | null>(null)
  const [cmenu, setCmenu] = useState<{ x: number; y: number } | null>(null) // the cell / row context menu
  const root = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState<{ x: number; y: number } | null>(null) // the toolbar's ⋯ menu: the less frequent actions
  const [structCol, setStructCol] = useState('') // the structure row the cursor is on; Row detail (space) edits it as a form
  const [colForm, setColForm] = useState<Column | null>(null)
  const [find, setFind] = useState<FindState | null>(null) // the find / replace bar; null = closed
  const [focusCell, setFocusCell] = useState<{ row: string; col: number; n: number } | null>(null)
  const focusN = useRef(0)
  const [cursor, setCursor] = useState<{ col: number; range: Range | null }>({ col: 0, range: null }) // from the grid: the cursor column and the shift-selected rectangle
  const [widths, setWidths] = useState<Record<string, number>>({}) // column name -> width in terminal cells, the unit the TUI saves
  const resized = useRef(false)
  const sortChosen = useRef(false) // [table] default_sort fills `sort` on open; only a sort the user picked is saved
  const setSortChosen = (v: Sort[]) => { sortChosen.current = true; setSort(v) }
  const [expFilters, setExpFilters] = useState<FilterSet | null>(null) // "Export filtered rows": the bar's filters, all rows
  const openExport = (f: FilterSet | null = null) => { setExpFilters(f); setDlg('export') } // null: the page as it is on screen
  const structCtl: StructureCtl = useRef(null)
  const [structDirty, setStructDirty] = useState(false)
  // leaving the structure view drops the editor's draft, so unsent structure changes are asked about first
  const setView = async (v: View) => { if (v !== view && view === 'structure' && structDirty && !(await confirm('Discard the unsent structure changes?', undefined, 'Discard'))) return; setViewNow(v) }
  useEffect(() => { onFilters?.(filters) }, [filters]) // eslint-disable-line react-hooks/exhaustive-deps
  const keyTold = useRef(false), noPkTold = useRef(false)
  // undo and redo step through the states of the pending changes; now is the state on screen, one object per state
  const hist = useRef<Step[]>([]), undone = useRef<Step[]>([])
  const now = useMemo((): Pend => ({ edits, deletes, inserts }), [edits, deletes, inserts])
  const nowRef = useRef(now); nowRef.current = now
  const sent = useRef<Pend>(now) // the changes the last plan was made from
  const setPend = (p: Pend) => { setEdits(p.edits); setDeletes(p.deletes); setInserts(p.inserts) }
  const record = () => { undone.current = []; if (hist.current.at(-1)?.p !== now) hist.current.push({ id: 't', p: now }) } // before a change; one that touches several rows is one step
  const colRef = useRef(0)
  const cc = () => Math.max(0, Math.min(colRef.current, (rowsQ.data?.columns.length ?? 1) - 1)) // the cursor column, clamped: hiding it leaves colRef past the end
  const nextId = useRef(Math.max(0, ...(carried?.pend.inserts ?? []).map((n) => n.id)) + 1)
  const colsMenu = useRef<{ toggle: () => void }>(null)

  // restore what the TUI (or an earlier visit) remembered for this table
  const cols = useQuery({ queryKey: ['cols', sid, obj], queryFn: () => api<Column[]>('GET', `${base}/object/columns${refQ}`), gcTime: 0 })
  const saved = useQuery({ queryKey: ['tstate', sid, obj], queryFn: () => api<any>('GET', '/state/table' + stateQ), staleTime: Infinity, gcTime: 0 })
  useEffect(() => {
    if (saved.isSuccess && !ready) {
      const s = saved.data
      // [table] default_sort: with nothing saved, the first load sorts by the primary key.
      const dsort = String(cfg(meta, 'table', 'defaultSort', 'none'))
      if (dsort !== 'none' && !(s.sort?.length) && !s.sort_none && !cols.isSuccess && !cols.isError) return // wait for the columns, one fetch instead of two
      const pk = (cols.data ?? []).filter((c) => c.PK).map((c) => ({ Column: c.Name, Desc: dsort === 'pk_desc' }))
      setFilters(carried?.filters ?? initFilters ?? { Filters: s.filters?.Filters ?? [], Or: !!s.filters?.Or }) // a search hit brings its own filters
      setSort(carried ? carried.sort : s.sort?.length ? s.sort : dsort !== 'none' && !s.sort_none ? pk : []); setHidden(s.hidden ?? []); setWidths(s.widths ?? {})
      // [table] filter_state: remember (what the table had), show or hide the filter bar on open; a search hit always shows it
      const fs = String(cfg(meta, 'table', 'filterState', 'remember'))
      setShowBar(!!initFilters || (fs === 'show' ? true : fs === 'hide' ? false : !!s.show_filters)); setReady(true)
    }
    if (saved.isError && !ready) setReady(true)
  }, [saved.isSuccess, saved.isError, saved.data, ready, cols.isSuccess, cols.isError])
  useEffect(() => {
    if (!ready) return
    // widths are sent only after a drag: absent, the saved ones (the TUI's too) are kept
    const t = setTimeout(() => api('PUT', '/state/table' + stateQ, tableStateBody({ hidden, filters, showBar, sort, sortChosen: sortChosen.current, widths, widthsChosen: resized.current })).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [ready, hidden, filters, showBar, sort, widths, stateQ])
  const CELL_PX = 8 // shortcut: a terminal cell is taken as 8px, so widths round-trip with the TUI without a font measurement
  const pxWidths = useMemo(() => Object.fromEntries(Object.entries(widths).map(([k, v]) => [k, v * CELL_PX])), [widths])
  const onResize = (col: string, px: number | null) => { resized.current = true; setWidths((w) => { const n = { ...w }; if (px === null) delete n[col]; else n[col] = Math.max(4, Math.min(120, Math.round(px / CELL_PX))); return n }) }

  const [extra, setExtra] = useState<string[]>([]) // fields rows carry but the schema lacks (schema-less stores), so menus, filters and exports see them too
  const schemaNames = useMemo(() => (cols.data ?? []).map((c) => c.Name), [cols.data])
  const colNames = useMemo(() => [...schemaNames, ...extra], [schemaNames, extra])
  const colTips = useMemo(() => Object.fromEntries((cols.data ?? []).map((c) => [c.Name, columnTip(c)])), [cols.data]) // header tooltips: type, nullable, default, key
  const visible = useMemo(() => colNames.filter((n) => !hidden.includes(n)), [colNames, hidden])
  const hasActive = filters.Filters.some((f) => f.Enabled)
  const nActive = filters.Filters.filter((f) => f.Enabled).length

  const rowsQ = useQuery({
    queryKey: ['rows', sid, obj, filters, sort, hidden, offset, limit, nonce],
    queryFn: ({ signal }) => api<ResultData>('POST', `${base}/rows`, { ref: obj, filters, sort, columns: hidden.length ? visible : [], limit, offset }, signal),
    enabled: ready && cols.isSuccess, placeholderData: keepPreviousData, gcTime: 0,
  })
  useEffect(() => { // only after a failed load: a document store may sort by a field that the sampled columns miss
    const live = rowsQ.isError && cols.data ? liveSort(sort, cols.data) : null
    if (live) setSortChosen(live)
  }, [rowsQ.isError, cols.data, sort])
  useEffect(() => {
    const seen = rowsQ.data?.columns.map((c) => c.name).filter((n) => !schemaNames.includes(n) && !extra.includes(n)) ?? []
    if (seen.length && cols.isSuccess) setExtra((e) => [...e, ...seen])
  }, [rowsQ.data, schemaNames, extra, cols.isSuccess])
  // [general] estimate_count_over: above that many rows (by the table's estimate) a filtered count is estimated too, shown with ≈
  const over = Number(cfg(meta, 'general', 'estimateCountOver', 0)) || 0
  const probe = over > 0 && hasActive && !exact
  const baseEst = useQuery({
    queryKey: ['count0', sid, obj, nonce],
    queryFn: () => api<{ n: number; exact: boolean }>('POST', `${base}/count`, { ref: obj, filters: { Filters: [], Or: false }, estimate: true }),
    enabled: ready && cols.isSuccess && probe, gcTime: 0,
  })
  const skipExact = probe && (baseEst.data?.n ?? 0) > over
  const countQ = useQuery({
    queryKey: ['count', sid, obj, filters, nonce, exact, skipExact],
    queryFn: () => api<{ n: number; exact: boolean }>('POST', `${base}/count`, { ref: obj, filters, estimate: !exact && (!hasActive || skipExact) }),
    enabled: ready && cols.isSuccess && (!probe || baseEst.isFetched), gcTime: 0,
  })

  const loadErr = rowsQ.error ?? (rowsQ.data ? null : cols.error) // without the columns the rows are never asked for

  // a change is addressed by the whole primary key: while part of it is hidden the rows are read only (the server refuses the plan)
  const keyHidden = (cols.data ?? []).filter((c) => c.PK && hidden.includes(c.Name)).map((c) => c.Name).join(', ')
  const res = useMemo(() => (rowsQ.data?.editable && keyHidden ? { ...rowsQ.data, editable: false } : rowsQ.data), [rowsQ.data, keyHidden])
  const readOnlyWhy = rowsQ.data?.editable && keyHidden ? `The primary key column ${keyHidden} is hidden. Show it (Columns) to edit the rows.` : 'These rows cannot be edited: the table has no usable primary key, or the connection is read only.'
  const stale = rowsQ.isPlaceholderData // the previous page stays on screen while reloading, but its server snapshot may be gone
  const pending = Object.keys(edits).length + deletes.size + inserts.length
  useEffect(() => { onDirty?.(pending > 0 || structDirty, structDirty ? 1 : 0) }, [pending, structDirty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onHold?.(() => (pending ? { pend: now, filters, sort, offset, limit } : null)) })
  useEffect(() => () => onDirty?.(false), []) // eslint-disable-line react-hooks/exhaustive-deps
  const clearPending = () => { hist.current = []; undone.current = []; setPend(emptyPend()); setSelected(null) }
  const discard = async () => {
    const q = discardQuestion(pending)
    if (!q || (await confirm(q, undefined, 'Discard'))) clearPending()
  }
  const guard = async () => pending === 0 || (await confirm('Discard pending changes?', undefined, 'Discard'))
  // the columns are read again too: the structure draft starts from them, so unsent structure changes are asked about
  const reload = async () => { if (structDirty && !(await confirm('Discard the unsent structure changes?', undefined, 'Discard'))) return; if (await guard()) { clearPending(); setNonce((n) => n + 1); cols.refetch() } }
  const change = <T,>(set: (v: T) => void) => async (v: T) => { if (await guard()) { clearPending(); setOffset(0); set(v) } }

  // Row keys follow the primary-key value, so a pending edit stays on its row when a reload reorders or shifts the page.
  // A table without a usable key falls back to the row index, and then every reload drops the pending changes (see below).
  const keyed = useMemo(() => {
    const byKey = new Map<string, number>()
    if (!res) return { byKey, hasKey: false, keys: [] as string[] }
    const pk = res.columns.map((c, i) => (c.pk ? i : -1)).filter((i) => i >= 0)
    if (pk.length) {
      const keys = res.cells.map((cells) => 'r' + JSON.stringify(pk.map((i) => cells[i] ?? null)))
      keys.forEach((k, i) => byKey.set(k, i))
      if (byKey.size === keys.length) return { byKey, hasKey: true, keys }
      byKey.clear()
    }
    const keys = res.cells.map((_, i) => 'r' + i)
    keys.forEach((k, i) => byKey.set(k, i))
    return { byKey, hasKey: false, keys }
  }, [res])
  const rowIdx = (k: string) => keyed.byKey.get(k) ?? -1
  const openCell = (t: CellTarget) => { // a table without a primary key opens read only: say why, once
    if (rowsQ.data?.editable && keyHidden) { if (!keyTold.current) { keyTold.current = true; notify(readOnlyWhy) } }
    else if (res && !res.editable && obj.Kind === 'table' && !res.columns.some((c) => c.pk) && !noPkTold.current) { noPkTold.current = true; notify(res.message || 'This table has no primary key, so rows cannot be edited here.') } // message: the server could not read the column details
    setCell(t)
  }
  const unorderedTold = useRef(false)
  useEffect(() => { if (res?.unordered && offset > 0 && !unorderedTold.current) { unorderedTold.current = true; notify(res.unordered) } }, [res, offset]) // eslint-disable-line react-hooks/exhaustive-deps
  // a reload that changed the data under the pending changes: keep what still points at a row with the same key, drop the rest
  const seen = useRef<ResultData | undefined>(undefined)
  useEffect(() => {
    if (!res || stale || seen.current === res) return
    const first = seen.current === undefined
    seen.current = res
    if ((first && !carried) || (!Object.keys(edits).length && !deletes.size)) return
    const gone = [...Object.keys(edits), ...deletes].filter((k) => !keyed.hasKey || !keyed.byKey.has(k)).length
    if (!keyed.hasKey) { setEdits({}); setDeletes(new Set()) }
    else { setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => keyed.byKey.has(k)))); setDeletes((d) => new Set([...d].filter((k) => keyed.byKey.has(k)))) }
    if (gone) { hist.current = []; undone.current = [] }
    if (gone) notify('The table was reloaded: pending changes to rows that moved or are gone were dropped')
  }, [res, stale]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows: GridRow[] = useMemo(() => {
    if (!res) return []
    const server = res.cells.map((cells, i): GridRow => ({ key: keyed.keys[i], cells, state: deletes.has(keyed.keys[i]) ? 'deleted' : 'clean' }))
    const fresh = inserts.map((n): GridRow => ({ key: 'n' + n.id, cells: res.columns.map(() => ''), state: 'new' }))
    return [...server, ...fresh]
  }, [res, keyed, deletes, inserts])
  const editedAll: Edits = useMemo(() => {
    const m: Edits = { ...edits }
    for (const n of inserts) m['n' + n.id] = n.vals
    return m
  }, [edits, inserts])

  // every pending change as a diff line, so nothing is sent unseen
  type Mark = { id: string; kind: 'update' | 'delete' | 'insert'; where: string; col?: string; from?: string | null; to?: string | null; detail?: string; revert: () => void }
  const marks: Mark[] = useMemo(() => {
    if (!res) return []
    const pkIdx = res.columns.map((c, i) => (c.pk ? i : -1)).filter((i) => i >= 0)
    const at = (key: string) => {
      const n = rowIdx(key)
      const cells = res.cells[n] ?? []
      return pkIdx.length ? pkIdx.map((i) => `${res.columns[i].name} ${cells[i] ?? 'NULL'}`).join(', ') : `row ${n + 1}`
    }
    const out: Mark[] = []
    for (const key of deletes) out.push({ id: 'd' + key, kind: 'delete', where: at(key), revert: () => setDeletes((s) => { const x = new Set(s); x.delete(key); return x }) })
    for (const [key, set] of Object.entries(edits)) {
      if (deletes.has(key)) continue
      const cells = res.cells[rowIdx(key)] ?? []
      for (const [col, v] of Object.entries(set)) {
        const ci = res.columns.findIndex((c) => c.name === col)
        out.push({
          id: `u${key}.${col}`, kind: 'update', where: at(key), col, from: cells[ci] ?? null, to: show(v, null),
          revert: () => setEdits((e) => { const { [col]: _gone, ...rest } = e[key]; const n = { ...e }; if (Object.keys(rest).length) n[key] = rest; else delete n[key]; return n }),
        })
      }
    }
    for (const n of inserts) {
      const vals = Object.entries(n.vals).map(([c, v]) => `${c} = ${show(v, null) ?? 'NULL'}`)
      out.push({ id: 'n' + n.id, kind: 'insert', where: 'new row', detail: vals.length ? vals.join(', ') : 'column defaults', revert: () => setInserts((l) => l.filter((x) => x.id !== n.id)) })
    }
    return out
  }, [res, keyed, edits, deletes, inserts])

  const onEdit = (key: string, col: string, v: Val) => {
    record()
    if (key[0] === 'n') setInserts((l) => l.map((n) => ('n' + n.id === key ? { ...n, vals: { ...n.vals, [col]: v } } : n)))
    else setEdits((e) => ({ ...e, [key]: { ...e[key], [col]: v } }))
  }
  const step = (from: Step[], to: Step[], none: string) => {
    const p = takeStep(from, to, 't', now); if (!p) return notify(none)
    const here = (k: string) => keyed.byKey.has(k) // a reload may have taken rows of an earlier state away
    setPend({ edits: Object.fromEntries(Object.entries(p.edits).filter(([k]) => here(k))), deletes: new Set([...p.deletes].filter(here)), inserts: p.inserts })
  }
  const onSort = (col: string, additive: boolean) => change<Sort[]>(setSortChosen)((() => {
    const cur = sort.find((s) => s.Column === col)
    const rest = additive ? sort.filter((s) => s.Column !== col) : []
    if (!cur) return [...rest, { Column: col, Desc: false }]
    return cur.Desc ? rest : [...rest, { Column: col, Desc: true }]
  })())

  const addRow = () => { record(); const id = nextId.current++; setInserts((l) => [...l, { id, vals: {} }]); setSelected('n' + id); setFocusCell({ row: 'n' + id, col: Math.max(0, res?.columns.findIndex((c) => !c.pk) ?? 0), n: ++focusN.current }) } // the grid scrolls to the new row
  // the row actions cover the shift-selected rows, else the cursor row
  useEffect(() => { setMarked((m) => (m.size ? new Set() : m)) }, [rowsQ.data])
  const picked = selectedRows(rows, cursor.range, selected, marked), keepRows = picked.length > 0 && picked.every((r) => r.state === 'deleted')
  const nMarked = marked.size ? rows.reduce((n, r) => n + (marked.has(r.key) ? 1 : 0), 0) : 0 // of the rows that are there: a new row that was taken back keeps no mark
  const duplicate = () => {
    if (!picked.length || !res) return
    record()
    const add = picked.map((r): Insert => {
      const like = r.state === 'new' ? inserts.find((n) => 'n' + n.id === r.key)?.like : res.docs?.[rowIdx(r.key)]
      return { id: nextId.current++, like, vals: r.state === 'new' ? { ...editedAll[r.key] } : dupVals(res.columns, r.cells, editedAll[r.key], show, like) }
    })
    setInserts((l) => [...l, ...add]); setSelected('n' + add[0].id)
  }
  const del = () => {
    if (!picked.length) return
    record()
    const keys = picked.map((r) => r.key)
    setInserts((l) => l.filter((n) => !keys.includes('n' + n.id)))
    setDeletes((d) => toggleMarks(d, keys.filter((k) => k[0] !== 'n')))
    if (selected?.[0] === 'n') setSelected(null)
  }

  // the PK values the user saw, so the server rejects a stale snapshot instead of touching another row
  const keyOfRow = (k: string) => {
    const cells = res?.cells[rowIdx(k)] ?? []
    return Object.fromEntries((res?.columns ?? []).flatMap((c, i) => (c.pk ? [[c.name, cells[i] ?? '']] : [])))
  }
  const body = () => ({
    resultId: res?.resultId,
    updates: Object.entries(edits).filter(([k]) => !deletes.has(k)).map(([k, set]) => ({ row: rowIdx(k), set, key: keyOfRow(k) })),
    deletes: [...deletes].map(rowIdx),
    deleteKeys: [...deletes].map(keyOfRow),
    ...insertsBody(inserts),
  })
  const makePlan = async (): Promise<Plan | null> => {
    sent.current = now
    try { return await api<Plan>('POST', `${base}/plan`, body()) } catch (e) { notify(e instanceof Error ? e.message : String(e)); return null }
  }
  // only the grid's own commit sends the staged edits; a plan from a tool (bulk update, column edit, move column) leaves them staged
  const applied = (own: boolean) => {
    setPlan(null)
    if (!own && renamed.current) { onRenamed?.(renamed.current); return notify(`Renamed to ${renamed.current}`) }
    setNonce((n) => n + 1); cols.refetch()
    if (own) {
      const { p, late } = leftOver(sent.current, nowRef.current)
      clearPending(); setPend(p) // what was changed while the rest was on its way is still to send
      return notify(late ? 'Changes sent. A new row was changed while it was being sent: that change is not in it' : pendCount(p) ? 'Changes sent, except what you changed since' : 'Changes sent')
    }
    notify(pending > 0 ? 'Change applied. Your staged changes were kept; review them, they were made against the earlier data' : 'Change applied')
  }
  const previewSql = async () => { const p = await makePlan(); if (p) ownPlan(p) }
  const busy = useRef(false) // a second click while the first is still planning or sending would duplicate inserts
  const commit = async () => {
    if (busy.current) return
    busy.current = true
    try { await send() } finally { busy.current = false }
  }
  const send = async () => {
    const p = await makePlan(); if (!p) return
    if (p.gate.confirm || p.gate.password) { ownPlan(p); return }
    try { await api('POST', `${base}/apply`, { planId: p.planId, confirmed: true }); applied(true) } catch (e) { failed(e, p.statements) }
  }
  // after a save that may have arrived the rows are read again, with the changes still staged: the two can be compared
  const failed = (e: unknown, sent?: Plan['statements']) => { if (mayHaveSaved(e)) setNonce((n) => n + 1); if (sent) notify(saveFailed(e, sent)) }

  const total = countQ.data
  const from = res && res.cells.length ? offset + 1 : 0
  const to = offset + (res?.cells.length ?? 0)
  // the last page went away (its rows were deleted here or elsewhere): show the one before instead of "This table has no rows yet"
  useEffect(() => { if (res && !stale && !res.cells.length && offset > 0 && !inserts.length) setOffset(pageBefore(offset, page, total)) }, [res, stale]) // eslint-disable-line react-hooks/exhaustive-deps
  // a full page has a next one, unless the exact count says it ended here (the TUI's hasNextPage)
  const hasNext = !!res && res.cells.length >= page && !(total?.exact && to >= total.n)
  const ops = meta.operators[info.caps.Dialect] ?? meta.operators.postgres

  // prefix-key actions, answered only while this tab is the visible one
  const selRow = rows.find((r) => r.key === selected)
  const shown = (r: GridRow) => res!.columns.map((_, i) => show(editedAll[r.key]?.[res!.columns[i].name], r.cells[i]))
  const copyRows = (f: CopyFormat) => { // the selected rows, else every row on the page
    if (!res) return
    const list = picked.length ? picked : rows.filter((r) => r.state !== 'new')
    copyText(formatRows(f, res.columns, list.map(shown), meta.config.csv, info.caps.Dialect, obj.Name)).then(() => notify(`Copied ${list.length} row${list.length === 1 ? '' : 's'}`), (e) => notify(String(e)))
  }
  const range = cursor.range
  // the rows the selection covers (the shift-selected rectangle, else the cursor row): Row detail edits and Set Value apply to all of them
  const selRows = picked.filter((r) => r.state !== 'deleted')
  const copyCell = () => {
    if (!res || !selRow) return notify('Select a row first')
    if (range) { // the rectangle, tab separated like Copy rows
      const text = plainText(rows.slice(range.r0, range.r1 + 1).map((r) => shown(r).slice(range.c0, range.c1 + 1)))
      return copyText(text).then(() => notify(`Copied ${(range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1)} cells`), (e) => notify(String(e)))
    }
    const v = shown(selRow)[cc()]
    copyText(plainText([[v]])).then(() => notify('Copied the cell'), (e) => notify(String(e)))
  }
  const cellValue = (r: GridRow, ci: number) => show(editedAll[r.key]?.[res!.columns[ci].name], r.cells[ci])
  // copy_cells_as: the selected rectangle (else the cursor cell) in one of the seven formats; copy_column: every value of a column, one per line
  const copyCellsAs = (f: CopyFormat) => {
    if (!res || !selRow) return notify('Select a cell first')
    const rect = rectOf(range, rows.findIndex((r) => r.key === selRow.key), cc())
    copyText(cellsAs(f, rect, res.columns, (r, c) => cellValue(rows[r], c), meta.config.csv, info.caps.Dialect, obj.Name)).then(() => notify(`Copied ${rectSize(rect)} cell${rectSize(rect) === 1 ? '' : 's'} as ${f}`), (e) => notify(String(e)))
  }
  const copyColumn = (name?: string) => {
    if (!res) return
    const ci = name ? res.columns.findIndex((c) => c.name === name) : cc()
    if (ci < 0) return
    copyText(columnText(rows.filter((r) => r.state !== 'new').length, ci, (r, c) => cellValue(rows[r], c))).then(() => notify(`Copied the values of ${res.columns[ci].name}`), (e) => notify(String(e)))
  }
  // column header menu: the entries come from meta.menus.header; col is the header it was opened on
  const filterColumn = (col: string) => {
    setView('data'); setShowBar(true)
    setTimeout(() => window.dispatchEvent(new CustomEvent('manydb:filter-column', { detail: { column: col, sid, key: recentKey(obj) } })), 80) // FilterBar presets its blank filter to this column
  }
  const colAct = (action: string, col: string) => {
    const hide = () => { if (visible.length > 1) change<string[]>(setHidden)([...hidden, col]); else notify('At least one column must stay visible') }
    switch (action) {
      case 'sort_asc': return change<Sort[]>(setSortChosen)([{ Column: col, Desc: false }])
      case 'sort_desc': return change<Sort[]>(setSortChosen)([{ Column: col, Desc: true }])
      case 'sort_none': return change<Sort[]>(setSortChosen)(sort.filter((x) => x.Column !== col))
      case 'sort_columns': return setDlg('sort')
      case 'filter_column': return filterColumn(col)
      case 'hide_column': return hide()
      case 'show_all_columns': return change<string[]>(setHidden)([])
      case 'copy_name': return void copyText(col).then(() => notify('Copied the column name'), (e) => notify(String(e)))
      case 'copy_column': return copyColumn(col)
      case 'copy_definition': { const c = cols.data?.find((x) => x.Name === col); return void copyText(c ? columnDef(c) : col).then(() => notify('Copied the column definition'), (e) => notify(String(e))) }
    }
    notify(`${action}: not available here`)
  }
  const headerAt = (col: number) => { // column_menu: open the header menu under the cursor column's header
    const el = root.current?.querySelector<HTMLElement>(`[data-h="${col}"]`)
    const r = el?.getBoundingClientRect()
    if (res?.columns[col]) setHmenu({ col: res.columns[col].name, x: r ? r.left : 40, y: r ? r.bottom : 80 })
  }
  const designer = info.caps.Editor === 'sql' && !info.caps.NoDesign // tables can be altered in the structure editor
  const addColumn = () => {
    if (obj.Kind !== 'table' || !designer) return notify('Only an SQL table can get a new column')
    setView('structure'); setTimeout(() => structCtl.current?.add(), 80) // opens the structure editor on a new column
  }
  const nextCell = (from: CellTarget, move: 1 | -1) => { // Tab while editing: save and edit the neighbouring cell
    if (!res) return
    const ri = rows.findIndex((r) => r.key === from.row), ci = res.columns.findIndex((c) => c.name === from.col)
    if (ri < 0 || ci < 0) return
    let r = ri, c = ci + move
    if (c >= res.columns.length) { c = 0; r++ } else if (c < 0) { c = res.columns.length - 1; r-- }
    const row = rows[r]
    if (!row) return
    setSelected(row.key); setFocusCell({ row: row.key, col: c, n: ++focusN.current })
    setCell({ row: row.key, col: res.columns[c].name, readOnly: !res.editable || stale || row.state === 'deleted' })
  }
  const clipRows = async () => { // clipboard text -> rows of cells
    try { return readClip(await navigator.clipboard.readText()) } catch { notify('The browser did not allow reading the clipboard'); return [] }
  }
  const asVal = (v: string | null): Val => (v === null ? { $: 'null' } : v)
  async function pasteRows() {
    if (!res?.editable) return notify(readOnlyWhy)
    const lines = await clipRows(); if (!lines.length) return
    record()
    const made = lines.map((cells) => { const id = nextId.current++; return { id, vals: Object.fromEntries(cells.slice(0, res.columns.length).map((v, i) => [res.columns[i].name, asVal(v)])) } })
    setInserts((l) => [...l, ...made]); setSelected('n' + made[made.length - 1].id)
    notify(`Pasted ${made.length} row${made.length === 1 ? '' : 's'}`)
  }
  async function pasteCells() {
    if (!res?.editable || !selRow) return notify(res?.editable ? 'Select a cell first' : readOnlyWhy)
    const lines = await clipRows(); if (!lines.length) return
    const at = range ? range.r0 : rows.findIndex((r) => r.key === selRow.key), c0 = range ? range.c0 : cc()
    lines.forEach((cells, dy) => { const r = rows[at + dy]; if (r && r.state !== 'deleted') cells.forEach((v, dx) => { const c = res.columns[c0 + dx]; if (c) onEdit(r.key, c.name, asVal(v)) }) })
  }
  function quickFilter() {
    if (!selRow || !res) return notify('Select a cell first')
    const col = res.columns[cc()].name, v = cellValue(selRow, cc())
    const f: Filter = v === null ? { Column: col, Op: 'IS NULL', Value: '', Enabled: true } : { Column: col, Op: '=', Value: v, Enabled: true }
    setShowBar(true); change<FilterSet>(setFilters)({ Filters: [...filters.Filters.filter((x) => x.Column !== col), f], Or: false })
  }
  function followFk() {
    const name = res?.columns[cc()]?.name, fk = cols.data?.find((c) => c.Name === name)?.FK, v = selRow && cellValue(selRow, cc())
    if (!fk || !onFollow) return notify('This column has no foreign key')
    if (v === null || v === undefined) return notify('The value is NULL')
    onFollow({ Schema: fk.RefSchema, Name: fk.RefTable, Kind: 'table' }, { Filters: [{ Column: fk.RefColumns[Math.max(0, Math.min(fk.Columns?.indexOf(name!) ?? 0, fk.RefColumns.length - 1))], Op: '=', Value: v, Enabled: true }], Or: false }) // the referenced column at this column's place in a composite key, as the TUI
  }
  // find / replace over the loaded rows. The cursor moves to the match; replace edits through the same pending-change path as typing.
  const colNames2 = res?.columns.map((c) => c.name) ?? []
  const stepFind = (dir: 1 | -1, f = find) => {
    if (!f || !res) return
    if (!f.text) return notify('Type what to find')
    const at = Math.max(0, rows.findIndex((r) => r.key === selected))
    const hit = findNext((r, c) => cellValue(rows[r], c), rows.length, colNames2, f, { r: at, c: cc() }, dir)
    if (!hit) return notify(`"${f.text}" is not in the loaded rows`)
    setSelected(rows[hit.r].key); setFocusCell({ row: rows[hit.r].key, col: hit.c, n: ++focusN.current })
  }
  const replaceCell = (r: GridRow, ci: number, f: FindState) => {
    if (r.state === 'deleted' || !res) return false
    const v = cellValue(r, ci)
    const out = v === null ? null : replaceIn(v, f, f.replace)
    if (out === null) return false
    onEdit(r.key, res.columns[ci].name, out); return true
  }
  const replaceOne = () => {
    if (!find || !res?.editable || !selRow) return
    if (!(find.col === '' || find.col === res.columns[cc()]?.name) || !replaceCell(selRow, cc(), find)) return stepFind(1) // not on a match: move to the next one
    stepFind(1)
  }
  const replaceAll = () => {
    if (!find || !res?.editable) return
    let n = 0, skipped = 0
    for (const r of rows) res.columns.forEach((c, ci) => {
      if (!(find.col === '' || find.col === c.name)) return
      if (find.col === '' && c.pk) { if (r.state !== 'deleted' && cellMatches(cellValue(r, ci), find)) skipped++; return } // Any column leaves primary keys alone
      if (replaceCell(r, ci, find)) n++
    })
    const sk = skipped ? ` (skipped ${skipped} primary-key cell${skipped === 1 ? '' : 's'})` : ''
    notify(n ? `Replaced in ${n} cell${n === 1 ? '' : 's'}${sk}` : skipped ? `Nothing replaced${sk}` : `"${find.text}" is not in the loaded rows`)
  }
  const openFind = () => setFind((f) => f ?? newFind())
  const gridFind = (dir: 0 | 1 | -1) => (dir === 0 || !find ? openFind() : stepFind(dir))
  // [sidebar] matching picks how the field search matches, like the sidebar search: fuzzy (the best subsequence match) or contains
  const best = (() => {
    const q = fieldQ.trim(); if (!q || !res) return ''
    const contains = meta.config.sidebar.Matching === 'contains'
    let name = '', score = Infinity
    for (const c of res.columns) { const sc = match(q, c.name); if (sc >= 0 && (!contains || sc < 1000) && sc < score) { name = c.name; score = sc } }
    return name
  })()
  const canChange = (f: () => void) => (res?.editable ? f() : notify(readOnlyWhy))
  const keyActions: Record<string, () => void> = {
    reload_tab: reload, filters: () => setShowBar(!showBar), columns: () => colsMenu.current?.toggle(),
    add_row: () => (view === 'structure' ? structCtl.current?.add() : canChange(addRow)), duplicate_rows: () => canChange(duplicate), delete_rows: () => (view === 'structure' ? structCtl.current?.del() : canChange(del)), commit, preview: previewSql, discard,
    undo: () => step(hist.current, undone.current, 'Nothing to undo'), redo: () => step(undone.current, hist.current, 'Nothing to redo'),
    set_value: () => { if (view === 'structure') return structCtl.current?.toggle(); if (!res?.editable || !selRows.length) return notify(res?.editable ? 'Select a row first' : 'This result is not editable'); setDlg('setvalue') },
    paste_rows: pasteRows, paste_cells: pasteCells, quick_filter: quickFilter, follow_fk: followFk,
    page_settings: () => setDlg('page'), sort_columns: () => setDlg('sort'),
    hide_column: () => { const c = res?.columns[cc()]?.name ?? ''; if (c) colAct('hide_column', c) },
    show_all_columns: () => change<string[]>(setHidden)([]),
    show_ddl: () => setView('ddl'), show_index: () => { setView('structure'); setSection('indexes') }, triggers: () => { setView('structure'); setSection('triggers') },
    show_tree: () => (info.caps.Document ? setView('tree') : notify('The Tree view is for document databases (MongoDB, Redis, DynamoDB, Elasticsearch)')),
    next_page: () => { if (hasNext) change<number>(setOffset)(offset + page) },
    prev_page: () => { if (offset > 0) change<number>(setOffset)(Math.max(0, offset - page)) },
    find: () => { if (view === 'data') openFind() }, find_next: () => stepFind(1), find_prev: () => stepFind(-1),
    first_row: () => rows[0] && setSelected(rows[0].key), last_row: () => rows.length && setSelected(rows[rows.length - 1].key),
    count_exact: () => setExact(true), show_data: () => setView('data'), show_structure: () => setView('structure'),
    show_json: () => info.caps.Document && setView('json'),
    bulk_update: () => { if (info.caps.NoEdit || info.caps.NoBulkUpdate) return notify(cannot(info.driver, 'update rows in bulk')); if (!rowsQ.data?.editable) return notify(readOnlyWhy); if (!hasActive) return notify('Add a filter first: a bulk update needs one'); setDlg('bulk') },
    toggle_row_detail: () => {
      if (view !== 'structure') return setDetail(!detail)
      const c = cols.data?.find((x) => x.Name === structCol)
      if (!c) return notify('Click a column in the structure first')
      if (obj.Kind !== 'table') return notify('Only a table can be altered')
      setColForm(c)
    },
    export: () => openExport(), import: () => (info.caps.NoEdit ? notify(cannot(info.driver, 'import rows')) : obj.Kind === 'table' ? setDlg('import') : notify('Only tables can be imported into')),
    copy_rows: () => copyRows('Plain'), copy_rows_as: () => setDlg('copyas'), copy_cells: copyCell, copy_cells_as: () => (selRow ? setDlg('cellsas') : notify('Select a cell first')), copy_column: () => copyColumn(),
    column_menu: () => { if (view === 'data' && res) headerAt(cc()) },
    quick_look: () => { if (selRow) setCell({ row: selRow.key, col: res!.columns[cc()]?.name ?? res!.columns[0].name, readOnly: true }) },
  }
  useEffect(() => { // manydb:cell: a plugin asks for the grid cursor's value (the TUI's Cell)
    if (!active) return
    const h = (e: Event) => { if (selRow && res && view === 'data') (e as CustomEvent).detail.v = shown(selRow)[cc()] ?? '' }
    window.addEventListener('manydb:cell', h)
    return () => window.removeEventListener('manydb:cell', h)
  })
  useEffect(() => {
    if (!active) return
    const h = (e: Event) => { if (e.defaultPrevented) return; const f = keyActions[(e as CustomEvent).detail.action]; if (f) { e.preventDefault(); f() } } // the sidebar answers first when it holds the marked tables
    window.addEventListener('manydb:action', h)
    return () => window.removeEventListener('manydb:action', h)
  })

  return (
    <div className="flex-1 min-h-0 flex flex-col" ref={root}>
      {/* two halves, and each stays whole: where they do not fit side by side (a side panel is open, the pane is split) the second goes under the
          first with the row actions still at its right end, so no group ends up on a line by itself */}
      <div className="toolbar gap-x-4 bg-canvas" role="toolbar" aria-label="Table toolbar">
        <div className={HALF}>
        <div className="tool-group">
          <button onClick={reload} title="Reload the rows">Reload</button>
        </div>
        <div className="tool-group">
          {view === 'data' && <button className={showBar ? 'btn-on' : ''} aria-pressed={showBar} onClick={() => setShowBar(!showBar)} title={showBar ? 'Hide the filter bar' : 'Show the filter bar'}>Filters{nActive > 0 && <span className="ml-1.5 inline-block min-w-[16px] px-1 rounded-sm bg-accent text-on-accent font-mono text-caption leading-[15px] text-center font-semibold align-[1px]">{nActive}</span>}</button>}
          {view === 'data' && <ColumnsMenu all={colNames} hidden={hidden} onChange={change<string[]>(setHidden)} ref={colsMenu} />}
          <Select look="bar" aria-label="View" value={view} onChange={(v) => setView(v as View)} options={[{ value: 'data', label: 'Data' }, { value: 'structure', label: 'Structure' }, { value: 'ddl', label: 'DDL' }, ...(info.caps.Document ? [{ value: 'json', label: 'JSON' }, { value: 'tree', label: 'Tree' }] : [])]} />
          {view === 'data' && <button onClick={openFind} title="Find in the loaded rows (/)">Find</button>}
        </div>
        </div>
        <div className={`${HALF} flex-auto`}>
        <div className="tool-group">
          <button onClick={() => openExport()} title="Export this table">Export</button>
          <button className="btn-icon" aria-label="More actions" aria-haspopup="menu" title="Import, bulk update, sorting, paging, copying" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.left, y: r.bottom + 2 }) }}><Icon n="more" /></button>
        </div>
        <span className="flex-1 min-w-0" />
        {view === 'data' && res?.editable && !stale && <div className="tool-group">
          {nMarked > 0 && <span className="flex items-center gap-0.5 pl-1 text-ink-2 whitespace-nowrap" role="status"><b className="mr-1 font-semibold text-ink tabular-nums">{nMarked}</b>marked<button className="btn-ghost btn-icon" aria-label="Clear the marks" title="Clear the marks (Esc)" onClick={() => setMarked(new Set())}><Icon n="x" /></button></span>}
          {nMarked > 0 && <button onClick={() => setDlg('setvalue')} title="Set one column of the marked rows to a value">Set value…</button>}
          {/* while rows are marked the group is about them, and short: it must not grow so much that marking the first row wraps the bar and pushes the grid down */}
          {nMarked === 0 && <button onClick={addRow} title="Add a row (saved on Send changes)">Add row</button>}
          <button onClick={duplicate} disabled={!picked.length} title={nMarked ? `Duplicate the ${rowsText(nMarked)} that ${nMarked === 1 ? 'is' : 'are'} marked` : 'Duplicate the selected rows'}>Duplicate{!nMarked && picked.length > 1 ? ` ${rowsText(picked.length)}` : ''}</button>
          <button onClick={del} disabled={!picked.length} className={keepRows ? '' : 'hover:text-del'} title={keepRows ? 'Keep the selected rows' : nMarked ? `Delete the ${rowsText(nMarked)} that ${nMarked === 1 ? 'is' : 'are'} marked (sent with Send changes)` : 'Mark the selected rows for deletion'}>{keepRows ? 'Keep' : 'Delete'}{nMarked ? '' : ` ${rowsText(picked.length)}`}</button>
        </div>}
        {view === 'data' && res && !res.editable && <div className="tool-group"><span className="chip" title={readOnlyWhy}>read only</span></div>}
        </div>
      </div>
      {more && <TabMenu x={more.x} y={more.y} onClose={() => setMore(null)} items={([
        view === 'data' && rowsQ.data?.editable && !info.caps.NoBulkUpdate ? ['Bulk update…', keyActions.bulk_update] : null,
        obj.Kind === 'table' && !info.caps.NoEdit ? ['Import…', () => setDlg('import')] : null,
        ['-', () => {}],
        ['Sort by several columns…', () => setDlg('sort')],
        ['Row limit and offset…', () => setDlg('page')],
        hidden.length ? ['Show all columns', () => change<string[]>(setHidden)([])] : null,
        ['-', () => {}],
        ['Copy rows', () => copyRows('Plain')],
        ['Copy rows as…', () => setDlg('copyas')],
      ] as ([string, () => void] | null)[]).filter((x): x is [string, () => void] => !!x)} />}
      {showBar && view === 'data' && <FilterBar menu={meta.menus?.filter_bar} sid={sid} obj={obj} value={filters} columns={meta.config.table.FilterColumnSort === 'name' ? [...colNames].sort((a, b) => a.localeCompare(b)) : colNames} operators={ops} onApply={change<FilterSet>(setFilters)} onExport={openExport} active={active} defaults={{ column: cfg<string>(meta, 'table', 'filterDefaultColumn', ''), operator: cfg<string>(meta, 'table', 'filterDefaultOperator', '') }} pk={cols.data?.find((c) => c.PK)?.Name} />}
      {find && view === 'data' && res && <FindBar value={find} columns={colNames2} editable={!!res.editable && !stale} onChange={setFind} onStep={stepFind} onReplace={replaceOne} onReplaceAll={replaceAll} onClose={() => setFind(null)} />}
      {(rowsQ.isFetching || cols.isLoading) && <div className="relative h-[2px] -mb-[2px] z-[4] overflow-hidden bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] after:absolute after:inset-0 after:w-[40%] after:bg-accent after:animate-slide motion-reduce:after:animate-none motion-reduce:after:w-full motion-reduce:after:opacity-60" role="progressbar" aria-label="Loading rows" />}
      {!res && !loadErr && <div className="px-4 py-3 text-ink-2">Loading rows…</div>}
      {loadErr && <div className="px-4 py-3" role="alert">
        {downHint(loadErr.message) && <p className="m-0 mb-1.5 text-ink">{downHint(loadErr.message)}</p>}
        <div className="font-mono text-small text-del whitespace-pre-wrap wrap-anywhere">{loadErr.message}</div>
        <button className="mt-2.5" onClick={reload}>Try again</button>
      </div>}
      {view === 'data' && (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            {res ? <Grid colRef={colRef} columns={res.columns} rows={rows} sort={sort} onSort={onSort} edited={editedAll} editable={res.editable && !stale} onOpen={openCell} pretty={!!meta.config.table.AutoPrettyJSON}
              empty={<div className="sticky left-0 py-14 px-8 max-w-[46ch] text-ink-2 text-title leading-normal font-sans">
                <p className="m-0">{hasActive ? 'No rows match these filters.' : res.editable ? 'This table has no rows yet.' : 'This table has no rows.'}</p>
                <p className="mt-3 mb-0 flex gap-2">{hasActive ? <button onClick={() => change<FilterSet>(setFilters)({ Filters: [], Or: false })}>Clear the filters</button> : res.editable ? <button className="btn-primary" onClick={addRow}>Add a row</button> : null}</p>
              </div>}
              selected={selected} onSelect={setSelected} marked={marked} onMark={res.editable && !stale ? mark : undefined} onSpace={() => setDetail(!detail)} onHeaderMenu={(col, x, y) => setHmenu({ col, x, y })}
              zebra={!!cfg(meta, 'table', 'alternatingRows', false)} spatial={cfg<boolean>(meta, 'table', 'decodeSpatial', true) !== false} colTips={colTips} onCellMenu={(x, y) => setCmenu({ x, y })} onAddRow={() => res.editable && !stale && addRow()} onAddColumn={addColumn}
              widths={pxWidths} onResize={onResize} focusCell={focusCell} onCursor={(col, r) => setCursor((c) => (c.col === col && JSON.stringify(c.range) === JSON.stringify(r) ? c : { col, range: r }))} onFind={gridFind} /> : <div className="flex-1" />}
            {marks.length > 0 && (
              <div className="relative flex-none border-t border-rule bg-panel flex flex-col max-h-[clamp(96px,var(--tray-h,182px),70%)] motion-safe:animate-rise" role="region" aria-label="Staged changes">
                {trayOpen && <Splitter pane="tray" edge="top" label="Resize staged changes" />}
                <div className="@container flex-none"><div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                  {/* the count and the list's toggle are one item, the three actions the other: in a narrow pane the actions go to a line of their own, together */}
                  <div className="flex flex-auto items-center gap-2">
                  <strong className="flex-none flex items-center gap-2 font-semibold"><b className="inline-grid place-items-center min-w-5 h-5 px-1.5 rounded-[5px] bg-edit text-on-edit font-mono font-bold text-caption">{marks.length}</b>staged change{marks.length === 1 ? '' : 's'}</strong>
                  <span className="min-w-0 text-ink-2 truncate hidden @min-[850px]:block">Nothing is sent until you choose Send changes.</span>
                  <button className="btn-ghost ml-auto" onClick={() => setTrayOpen(!trayOpen)} aria-expanded={trayOpen}>{trayOpen ? 'Hide list' : 'Show list'}</button>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5 ml-auto">
                    <button onClick={previewSql}>Preview SQL</button>
                    <button onClick={discard}>Discard all</button>
                    <button className="btn-primary" onClick={commit}>Send changes</button>
                  </div>
                </div></div>
                {trayOpen && (
                  <div className="flex-1 min-h-0 overflow-auto font-mono text-small">
                    {marks.map((m) => (
                      <div className="flex items-center gap-2.5 min-h-[30px] py-0.5 pl-[38px] pr-2.5 border-t border-hair hover:bg-hover max-[760px]:pl-2.5" key={m.id}>
                        <span className="flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis" title={m.kind === 'insert' ? m.detail : m.kind === 'update' ? `${m.from ?? 'NULL'}\n→ ${m.to ?? 'NULL'}` : undefined}>
                          {m.kind === 'insert' && <><span className="text-new font-bold">+ </span>{clip(m.detail ?? '', 160)}</>}
                          {m.kind === 'delete' && <del className="text-del decoration-1">remove {m.where}</del>}
                          {m.kind === 'update' && <><span className="text-ink-2">{m.col} on {m.where}:  </span><del className="text-del decoration-1">{clip(m.from ?? 'NULL', 80)}</del> <ins className="text-edit no-underline">{clip(m.to ?? 'NULL', 80)}</ins></>}
                        </span>
                        <button className="btn-ghost font-sans text-body" onClick={() => { record(); m.revert() }} aria-label={`Undo change to ${m.where}${m.col ? `, column ${m.col}` : ''}`}>Undo</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="@container flex-none"><div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-8 px-2.5 py-[3px] border-t border-rule text-small text-ink-2">
              <button className="btn-ghost btn-icon" disabled={offset === 0} onClick={() => change<number>(setOffset)(Math.max(0, offset - page))} aria-label="Previous page" title="Previous page"><Icon n="left" /></button>
              <span className="font-mono">{res && !res.cells.length ? <span className="text-ink font-semibold">No rows</span> : <span className="text-ink font-semibold">{from.toLocaleString()}–{to.toLocaleString()}</span>}{total && !(res && !res.cells.length) ? <> of <span className="text-ink font-semibold" title={total.exact ? 'Exact count' : 'Estimated from the table statistics'}>{total.exact ? '' : '≈'}{total.n.toLocaleString()}</span></> : ''}</span>
              <button className="btn-ghost btn-icon" disabled={!hasNext} onClick={() => change<number>(setOffset)(offset + page)} aria-label="Next page" title="Next page"><Icon n="right" /></button>
              {(total ? !total.exact : countQ.isError && !exact) && <button className="btn-ghost" onClick={() => setExact(true)} title="Run a COUNT(*) instead of the estimate">Count exactly</button>}
              {total && page > 0 && total.n > page && <span>Page {Math.floor(offset / page) + 1}{total.exact ? ` of ${Math.max(1, Math.ceil(total.n / page)).toLocaleString()}` : ''}</span>}
              {limit > page && <span className="text-ink-3" title="Set by [general] row_limit in the config">capped at {page.toLocaleString()} per page by row_limit</span>}
              <span className="flex-1 min-w-0" />
              {res?.editable && !stale && !!res.cells.length && <span className="mr-3 hidden @min-[640px]:inline" title="Double-click a cell, or select it and press Enter, to change its value. Changes are staged until you send them.">Double-click a cell to edit it</span>}
              {res?.unordered && <span className="chip border-edit text-edit" title={res.unordered}>no fixed order</span>}
              {res?.truncated && <span className="chip border-edit text-edit">stopped at the row limit</span>}
              {rowsQ.isFetching && <span className="text-ink-3">Loading…</span>}
              <label className="flex items-center gap-2 ml-auto">Rows per page <input className="w-[62px] py-px text-right text-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" type="number" min={1} aria-label="Rows per page" defaultValue={limit} key={limit}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} onBlur={(e) => {
                  const n = Number(e.target.value)
                  if (!Number.isInteger(n) || n < 1) { notify('Rows per page must be a whole number of 1 or more.'); e.target.value = String(limit); return }
                  if (n !== limit) change<number>(setLimit)(n)
                }} /></label>
            </div></div>
          </div>
          {detail && res && <RowDetail columns={res.columns} cells={selRow?.cells ?? []} edited={selRow ? editedAll[selRow.key] : undefined} rows={selRows.length} editable={!!res.editable && !stale && !!selRow && selRow.state !== 'deleted'}
            cursorCol={cc()} fieldQ={fieldQ} onFieldQ={setFieldQ} best={best} pretty={!!meta.config.table.AutoPrettyJSON} hasRow={!!selRow}
            onSet={(col, v) => selRows.forEach((r) => onEdit(r.key, col, v))} onOpen={(col) => selRow && setCell({ row: selRow.key, col, readOnly: !res.editable || selRow.state === 'deleted' })} onClose={() => setDetail(false)} />}
        </div>
      )}
      {cell && res && (() => {
        const r = rows.find((x) => x.key === cell.row); const ci = res.columns.findIndex((c) => c.name === cell.col)
        return r && ci >= 0 ? <CellEditor key={`${cell.row}:${cell.col}`} col={cell.col} readOnly={cell.readOnly} value={show(editedAll[r.key]?.[cell.col], r.cells[ci])}
          imagePreview={cfg<boolean>(meta, 'table', 'imagePreview', true) !== false} decodeSpatial={cfg<boolean>(meta, 'table', 'decodeSpatial', true) !== false}
          onDone={(v, move) => { setCell(null); if (v !== undefined) onEdit(cell.row, cell.col, v); if (move) nextCell(cell, move) }} /> : null
      })()}
      {view === 'json' && <JsonView docs={res?.docs ?? []} />}
      {view === 'tree' && <Tree docs={res?.docs ?? []} />}
      {view === 'ddl' && <Ddl sid={sid} refQ={refQ} nonce={nonce} />}
      {view === 'structure' && obj.Kind === 'table' && designer && <StructureEditor sid={sid} caps={info.caps} obj={obj} notify={notify} onPlan={toolPlan} columns={cols.data ?? (cols.isSuccess ? NO_COLUMNS : undefined)} total={total} section={section} selected={structCol} onSelect={setStructCol} nonce={nonce} ctl={structCtl} onDirty={setStructDirty} onSql={onSql} />}
      {view === 'structure' && !(obj.Kind === 'table' && designer) && <Structure sid={sid} refQ={refQ} caps={info.caps} columns={cols.data ?? []} section={section} obj={obj} total={total} notify={notify} onPlan={toolPlan} selected={structCol} onSelect={setStructCol} onEdit={(c) => setColForm(c)} onSql={onSql} />}
      {colForm && <ColumnDialog sid={sid} obj={obj} col={colForm} onPlan={toolPlan} onClose={() => setColForm(null)} />}
      {plan && <PlanDialog sid={sid} plan={plan} onClose={() => setPlan(null)} onApplied={() => applied(planOwn)} onFailed={(e) => failed(e)} />}
      {dlg === 'export' && <ExportDialog sid={sid} notify={notify} onClose={() => setDlg('')} source={{ mode: 'table', ref: obj, filters: expFilters ?? filters, sort, columns: hidden.length ? visible : [], limit: expFilters ? 0 : limit, offset: expFilters ? 0 : offset }} />}
      {dlg === 'import' && <ImportDialog sid={sid} table={obj} notify={notify} onClose={() => setDlg('')} onDone={() => setNonce((n) => n + 1)} />}
      {hmenu && <ItemMenu x={hmenu.x} y={hmenu.y} label={`Column ${hmenu.col}`} onClose={() => setHmenu(null)} items={menuItems(listOf(meta.menus, 'header'), {}).filter((it) => it.action !== 'show_all_columns' || hidden.length > 0)} onPick={(it) => colAct(it.action, hmenu.col)} />}
      {cmenu && <ItemMenu x={cmenu.x} y={cmenu.y} label="Cell menu" onClose={() => setCmenu(null)} items={menuItems(listOf(meta.menus, 'grid'), { editable: !!res?.editable && !stale, caps: info.caps })} onPick={(it) => { const f = keyActions[it.action]; if (f) f(); else notify(`${it.label}: not available here`) }} />}
      {dlg === 'setvalue' && selRows.length > 0 && res && <SetValueDialog sid={sid} schema={obj.Schema} dialect={info.caps.Dialect} onClose={() => setDlg('')}
        // the cursor's column when a row has the cursor; for rows that were only marked, the first column that is not the key
        col={(selected ? res.columns[cc()] : res.columns.find((c) => !c.pk) ?? res.columns[0]).name} columns={res.columns.map((c) => c.name)} rows={selRows.length}
        onPick={(v, c) => { setDlg(''); selRows.forEach((r) => onEdit(r.key, c, v)) }} />}
      {dlg === 'bulk' && res && <BulkUpdateDialog sid={sid} obj={obj} filters={filters} columns={colNames} first={res.columns.find((c) => !c.pk)?.name} onPlan={toolPlan} onClose={() => setDlg('')} />}
      {dlg === 'sort' && <SortDialog columns={colNames} sort={sort} onClose={() => setDlg('')} onApply={(v) => { setDlg(''); change<Sort[]>(setSortChosen)(v) }} />}
      {dlg === 'page' && <PageDialog limit={limit} offset={offset} onClose={() => setDlg('')} onApply={async (l, o) => { setDlg(''); if (await guard()) { clearPending(); setLimit(l); setOffset(o) } }} />}
      {dlg === 'copyas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyRows(f) }} />}
      {dlg === 'cellsas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyCellsAs(f) }} />}
    </div>
  )
}

// ColumnsMenu picks the columns to show. It is a popover in the shared Layer, so it closes on an outside click and Escape like every menu.
function ColumnsMenu({ all, hidden, onChange, ref }: { all: string[]; hidden: string[]; onChange: (h: string[]) => void; ref?: React.Ref<{ toggle: () => void }> }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<CSSProperties | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const toggle = () => { const r = btn.current?.getBoundingClientRect(); setOpen((o) => (o || !r ? null : place(r, { width: 256, height: 380 }))) }
  useImperativeHandle(ref, () => ({ toggle }))
  const shown = q ? all.filter((c) => c.toLowerCase().includes(q.toLowerCase())) : all
  return (
    <>
      <button ref={btn} aria-haspopup="dialog" aria-expanded={!!open} title="Choose the columns to show" onClick={toggle}>Columns{hidden.length && all.length ? <span className="font-mono text-caption text-accent-ink"> {all.length - hidden.length}/{all.length}</span> : ''}</button>
      {open && <Layer onClose={() => setOpen(null)}>
      <div className={`${MENU} w-64 p-2 flex flex-col gap-1.5`} style={open} role="dialog" aria-label="Columns to show" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(null); btn.current?.focus() } }}>
        {all.length > 8 ? <label className="flex flex-none items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input autoFocus className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" placeholder="Find a column" aria-label="Find a column" value={q} onChange={(e) => setQ(e.target.value)} /></label> : null}
        <div className="flex gap-1"><button className="btn-ghost" onClick={() => onChange([])} disabled={!hidden.length}>Show all</button><button className="btn-ghost" onClick={() => onChange(all.slice(1))} disabled={all.length < 2} title="Keep only the first column">Hide all</button></div>
        <div className="max-h-[300px] overflow-auto overscroll-contain">
          {shown.map((c) => (
            <label key={c} className="flex items-center gap-2 h-[26px] px-1.5 rounded-sm font-mono text-small hover:bg-soft-2 cursor-pointer"><input type="checkbox" checked={!hidden.includes(c)} disabled={!hidden.includes(c) && all.length - hidden.length <= 1} onChange={(e) => onChange(e.target.checked ? hidden.filter((h) => h !== c) : [...hidden, c])} /><span className="truncate">{c}</span></label>
          ))}
          {!shown.length && <div className="px-1.5 py-1 text-ink-2">No column matches.</div>}
        </div>
        <div className="text-caption text-ink-3 px-1.5">Hidden columns stay hidden next time you open this table.</div>
      </div>
      </Layer>}
    </>
  )
}

function Structure({ sid, refQ, caps, columns, section, obj, total, notify, onPlan, selected, onSelect, onEdit, onSql }: { sid: string; onSql?: (sql: string) => void; refQ: string; caps: SessionInfo['caps']; columns: Column[]; section: string; obj: ObjRef; total?: { n: number; exact: boolean }; notify: (m: string) => void; onPlan: (p: Plan) => void; selected: string; onSelect: (n: string) => void; onEdit: (c: Column) => void }) {
  const get = (what: string, on: boolean) => useQuery({ queryKey: ['obj', sid, what, refQ], queryFn: () => api<any[]>('GET', `/sessions/${sid}/object/${what}${refQ}`), enabled: on, gcTime: 0 })
  const idx = get('indexes', caps.Indexes), trg = get('triggers', caps.Triggers)
  // engines with ReorderColumns (MySQL, ClickHouse) can move a column: drag its row or use the arrows; the ALTER is previewed first
  const reorder = !!caps.ReorderColumns && obj.Kind === 'table'
  const dragCol = useRef<number | null>(null)
  const move = async (name: string, to: number) => { try { onPlan(await planMoveColumn(sid, obj, name, to)) } catch (e) { notify(e instanceof Error ? e.message : String(e)) } }
  useEffect(() => { if (section) document.getElementById('sec-' + section)?.scrollIntoView({ block: 'start' }) }, [section, idx.data, trg.data])
  return (
    <div className="flex-1 min-h-0 overflow-auto px-5 pt-[18px] pb-7" data-ctx="structure">
      <dl className={FACTS}>
        <div className={FACT}><dt>Name</dt><dd className="font-mono text-small">{obj.Schema ? `${obj.Schema}.` : ''}{obj.Name}</dd></div>
        <div className={FACT}><dt>Kind</dt><dd>{obj.Kind}</dd></div>
        <div className={FACT}><dt>Columns</dt><dd className="font-mono text-small">{columns.length}</dd></div>
        <div className={FACT}><dt>Primary key</dt><dd className="font-mono text-small">{columns.filter((c) => c.PK).map((c) => c.Name).join(', ') || 'none'}</dd></div>
        <div className={FACT}><dt>Foreign keys</dt><dd className="font-mono text-small">{columns.filter((c) => c.FK).length}</dd></div>
        {caps.Indexes && <div className={FACT}><dt>Indexes</dt><dd className="font-mono text-small">{idx.isSuccess ? idx.data?.length ?? 0 : '…'}</dd></div>}
        {total && <div className={FACT}><dt>Rows</dt><dd className="font-mono text-small">{total.exact ? '' : '~'}{total.n}</dd></div>}
      </dl>
      <h4 className={H}>Columns</h4>
      <div className={FRAME}><table className={TABLE}><thead><tr>{reorder && <th aria-label="Order" />}<th>Name</th><th>Type</th><th className={CENTER}>Null</th><th>Default</th><th>Key</th><th>Extra</th><th>References</th></tr></thead><tbody>
        {columns.map((c, i) => <tr key={c.Name} aria-selected={selected === c.Name} tabIndex={0} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === ' ') { e.preventDefault(); onSelect(c.Name) } else if (e.key === 'Enter' && obj.Kind === 'table') { e.preventDefault(); onSelect(c.Name); onEdit(c) } }} className={`cursor-pointer ${selected === c.Name ? 'bg-tint' : 'hover:bg-hover'}`} onClick={() => onSelect(c.Name)} onDoubleClick={() => obj.Kind === 'table' && onEdit(c)} title={obj.Kind === 'table' ? 'Click to select, Row detail or a double click edits the column' : undefined} draggable={reorder} onDragStart={() => { dragCol.current = i }} onDragOver={(e) => { if (dragCol.current !== null) e.preventDefault() }}
          onDrop={() => { const from = dragCol.current; dragCol.current = null; if (from !== null && from !== i) move(columns[from].Name, i) }}>
          {reorder && <td className="whitespace-nowrap"><span className="cursor-grab text-ink-3" aria-hidden title="Drag to move this column">⠿</span>
            <button className="btn-ghost btn-icon" disabled={i === 0} aria-label={`Move ${c.Name} up`} onClick={() => move(c.Name, i - 1)}><Icon n="caret" size={12} className="rotate-180" /></button>
            <button className="btn-ghost btn-icon" disabled={i === columns.length - 1} aria-label={`Move ${c.Name} down`} onClick={() => move(c.Name, i + 1)}><Icon n="caret" size={12} /></button></td>}<td>{c.Name}</td><td className="text-ink-2">{c.Type}</td><td className={CENTER}>{c.Nullable ? 'yes' : 'no'}</td><td>{c.HasDef ? c.Default : ''}</td><td>{c.PK ? 'PK' : ''}</td><td>{c.Extra}</td>
          <td>{c.FK ? `${c.FK.RefTable}(${c.FK.RefColumns.join(', ')})` : ''}</td></tr>)}
      </tbody></table></div>
      {caps.Indexes && <><h4 id="sec-indexes" className={H}>Indexes</h4>{!idx.data?.length ? <p className={NONE}>{idx.isSuccess ? 'No indexes.' : '…'}</p> : <div className={FRAME}><table className={TABLE}><tbody>{idx.data.map((i) => <tr key={i.Name}><td>{i.Name}</td><td>{(i.Columns ?? []).join(', ')}</td><td>{i.Primary ? 'primary' : i.Unique ? 'unique' : ''}</td><td>{i.Algorithm}</td></tr>)}</tbody></table></div>}</>}
      {caps.Triggers && <Triggers sid={sid} obj={obj} list={trg.data} notify={notify} onSql={onSql} />}
    </div>
  )
}

function Ddl({ sid, refQ, nonce }: { sid: string; refQ: string; nonce: number }) {
  const q = useQuery({ queryKey: ['ddl', sid, refQ, nonce], queryFn: () => api<{ text: string }>('GET', `/sessions/${sid}/object/ddl${refQ}`), gcTime: 0 })
  return <pre className={`flex-1 overflow-auto m-0 px-5 py-[18px] text-small leading-[1.6] whitespace-pre-wrap ${q.error ? 'text-del' : ''}`} data-ctx="structure">{q.error ? q.error.message : q.data?.text ?? 'Loading…'}</pre>
}
