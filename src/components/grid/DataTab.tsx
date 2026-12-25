import { useContext, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type CSSProperties } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { liveSort, sortBack, tableStateBody } from '../../utils/tablestate'
import { saver } from '../../utils/draft'
import { api, ApiError, beacon, clip, qs, recentKey, sameRef, type Column, type Filter, type FilterSet, type Meta, type ObjRef, type Plan, type ResultData, type SessionInfo, type Sort, type Val } from '../../utils/api'
import { PlanDialog, choose, confirm } from '../shell/Dialogs'
import { SendTab, WAITING, isSending, useSend } from '../../hooks/useSend'
import { WRITTEN, isWritten, written, type Written } from '../../utils/written'
import { Select } from '../shell/Select'
import { Sql } from '../shell/Sql'
import { apart } from '../../utils/bidi'
import { markOrder } from '../../utils/visible'
import { derived, gridNames } from '../../utils/columns'
import { FilterBar } from './FilterBar'
import { Grid, show, type GridRow, type Range } from './Grid'
import { useHeldResults } from './useHeldResults'
import { bestField, notKept, RowDetail } from './RowDetail'
import { FindBar, newFind, type FindState } from './GridFind'
import { StructureEditor, type StructureCtl } from './StructureEditor'
import { Triggers } from './Triggers'
import { cellMatches, findNext, replaceIn } from '../../utils/gridfind'
import { CellEditor, type CellTarget } from './CellEditor'
import { Boundary } from '../shell/Boundary'
import { CopyAsDialog } from '../query/CopyAsDialog'
import { ExportDialog } from '../tools/ExportDialog'
import { ImportDialog } from '../tools/ImportDialog'
import { PageDialog } from './PageDialog'
import { pageBefore, type Place } from '../../utils/paging'
import { SetValueDialog } from './SetValueDialog'
import { DROP_ROW_EDITS, addUnder, besideCell, discardQuestion, droppedEdits, dupVals, elements, emptyPend, goneColumns, inPlace, insertsBody, leftOver, lostSources, computedNote, newerValues, moveSources, pendCount, rowAbove, rowsAway, rowsText, sameElement, savedPart, selectedRows, storedRow, takeStep, toggleMarks, wholeRows, withNew, withoutColumns, type Insert, type Pend, type Step } from '../../utils/pending'
import { SortDialog } from './SortDialog'
import { TabMenu } from '../shell/TabMenu'
import { Tree } from './Tree'
import { Layer, MENU, at as place, panelKeys, removes, useFocusHome, useKeepFocus, useReturnFocus } from '../shell/Layer'
import { BulkUpdateDialog } from '../tools/BulkUpdateDialog'
import { ColumnDialog, planMoveColumn } from '../tools/ColumnDialogs'
import { copiedColumn, copyText, formatRows, plainText, readClip, withoutHeader, type CopyFormat } from '../../utils/copy'
import { cellsAs, columnText, rectOf, rectSize } from '../../utils/selection'
import { copiedGeom, geomText, rowGeom } from '../../utils/geom'
import { cutAmong, cutStart, isCut } from '../../utils/cutcell'
import { held, kindOf, notUTF8, pasted, typedOver } from '../../utils/rawtext'
import { columnDef, columnTip, listOf, menuItems } from '../../utils/contextmenu'
import { systemCaps, systemNote, systemTables } from '../../utils/system'
import { cfg } from '../../utils/config'
import { carriedOf, letGo, type Carried } from '../../utils/carry'
import { cancelled, downHint, mayHaveSaved, READ_AGAIN, readAgain, savedOf, saveFailed, staleOf, structureNote } from '../../utils/failure'
import { ItemMenu } from './ItemMenu'
import { Icon } from '../shell/Icon'
import { Splitter } from '../shell/Splitter'
import { JsonView } from './JsonView'
import { CENTER, FACT, FACTS, FRAME, H, NONE, TABLE } from './ledger'

type Edits = Record<string, Record<string, Val>>
const NO_UNDO = 'The structure draft has no undo steps: change the field back, or use Discard'
// a name or value in the list of staged changes, kept apart from its neighbours (utils/bidi.ts)
const told = (v: string | null | undefined, max = 2000) => apart(markOrder(clip(v ?? 'NULL', max)))
const NO_COLUMNS: Column[] = [] // one array for all renders: the structure draft starts again with a new one
const NO_DOCS: string[] = []
// one half of the table toolbar: its groups are apart as a toolbar's are
const HALF = 'flex flex-wrap items-center gap-x-4 gap-y-1.5 max-[760px]:gap-x-1.5'
const STRUCT_ACTS = new Set(['add_row', 'delete_rows', 'set_value', 'undo', 'redo', 'commit', 'discard']) // the structure answers these itself
type View = 'data' | 'structure' | 'json' | 'tree' | 'ddl'

const GONE = 'The row of that cell is not on the page any more'
const KEPT = 'Your unsent changes to the rows are kept.' // they are state of the tab, outside every part that can fail

// initFilters: what the tab starts with, in place of the filters remembered for the table. again: they are the ones it was left with, so the filter bar is as it was left too
export function DataTab({ sid, info: session, meta, obj, notify, active, initFilters, again, initView, carry, onHold, onFollow, onDirty, onFilters, onSql, onRenamed }: { carry?: string; onHold?: (get: () => Carried | null) => void; onSql?: (sql: string) => void; onRenamed?: (name: string) => void; sid: string; info: SessionInfo; meta: Meta; obj: ObjRef; notify: (m: string) => void; active?: boolean; initFilters?: FilterSet; again?: boolean; initView?: View; onFollow?: (ref: ObjRef, f: FilterSet) => void; onDirty?: (dirty: boolean, lost?: number) => void; onFilters?: (f: FilterSet) => void }) {
  const system = systemTables(session.caps.Dialect, obj.Schema)
  const info = useMemo(() => (system ? { ...session, caps: systemCaps(session.caps, obj.Schema) } : session), [session, system, obj.Schema])
  const base = `/sessions/${sid}`
  const refQ = qs({ schema: obj.Schema, name: obj.Name, kind: obj.Kind })
  const stateQ = qs({ session: sid, conn: info.name, db: info.database, table: recentKey(obj) })

  const [view, setViewNow] = useState<View>(initView ?? 'data')
  const [carried] = useState(() => carriedOf(carry)) // unsent changes from before a reconnect, with the page they belong to
  useEffect(() => { if (carry) letGo(carry) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [filters, setFilters] = useState<FilterSet>(carried?.filters ?? { Filters: [], Or: false })
  const [sort, setSort] = useState<Sort[]>(carried?.sort ?? [])
  const [hidden, setHidden] = useState<string[]>([])
  const [showBar, setShowBar] = useState(false)
  const [{ offset, beside }, setPlace] = useState<Place>({ offset: carried?.offset ?? 0, beside: carried?.beside })
  const setOffset = (offset: number) => setPlace({ offset }) // a page that is asked for by its number, not from the one beside it
  const [limit, setLimit] = useState(carried?.limit ?? info.rowLimit)
  const page = info.rowLimit > 0 ? Math.min(limit, info.rowLimit) : limit // the server never returns more than [general] row_limit rows at once
  const [nonce, setNonce] = useState(0), [structNote, setStructNote] = useState('')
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
  const [cell, setCell] = useState<(CellTarget & { whole?: string | null; waiting?: boolean }) | null>(null) // whole: the value, when the page has only its start; waiting: opened while the rows were read again, so it cannot be edited yet
  const [trayOpen, setTrayOpen] = useState(true)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [planOwn, setPlanOwn] = useState(false) // the open plan was built from the staged cell edits (not from a tool dialog)
  const renamed = useRef<string | undefined>(undefined) // the open plan renames the table to this
  const toolPlan = (p: Plan, to?: string) => { renamed.current = to; setPlanOwn(false); setPlan(p) }
  const ownPlan = (p: Plan) => { renamed.current = undefined; setPlanOwn(true); setPlan(p) }
  const [dlg, setDlg] = useState<'' | 'export' | 'import' | 'copyas' | 'cellsas' | 'sort' | 'page' | 'bulk'>('')
  const [toSet, setToSet] = useState<string[] | null>(null) // the rows Set value was opened for, by their keys
  const [fieldQ, setFieldQ] = useState('') // row detail: Search for field…
  const [section, setSection] = useState('') // structure section to scroll to (show_index, triggers)
  const [hmenu, setHmenu] = useState<{ x: number; y: number; col: string } | null>(null)
  const [cmenu, setCmenu] = useState<{ x: number; y: number } | null>(null) // the cell / row context menu
  const root = useRef<HTMLDivElement>(null)
  // a control that goes away gives the focus to the grid; an Undo in the list of staged changes to the one that takes its place there
  const undoAt = useRef(-1), undos = () => [...root.current?.querySelectorAll<HTMLElement>('[data-undo]') ?? []]
  const noteFocus = useFocusHome(() => (undoAt.current < 0 ? undefined : undos()[Math.min(undoAt.current, undos().length - 1)]) ?? root.current?.querySelector<HTMLElement>('[role=grid]'))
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
  useEffect(() => { if (ready) onFilters?.(filters) }, [ready, filters]) // eslint-disable-line react-hooks/exhaustive-deps -- not the empty ones from before the saved state is read
  const keyTold = useRef(false), noPkTold = useRef(false)
  // undo and redo step through the states of the pending changes; now is the state on screen, one object per state
  const hist = useRef<Step[]>([]), undone = useRef<Step[]>([])
  const now = useMemo((): Pend => ({ edits, deletes, inserts }), [edits, deletes, inserts])
  const nowRef = useRef(now); nowRef.current = now
  const sent = useRef<Pend>(now) // the changes the last plan was made from
  const stored = useRef<Insert[]>([]) // the new rows of the last commit, until the rows are read again
  const setPend = (p: Pend) => { setEdits(p.edits); setDeletes(p.deletes); setInserts(p.inserts) }
  const record = () => { undone.current = []; const p = nowRef.current; if (hist.current.at(-1)?.p !== p) hist.current.push({ id: 't', p }) } // before a change; one that touches several rows is one step
  const colRef = useRef(0)
  const cc = () => Math.max(0, Math.min(colRef.current, (rowsQ.data?.columns.length ?? 1) - 1)) // the cursor column, clamped: hiding it leaves colRef past the end
  const nextId = useRef(Math.max(0, ...(carried?.pend.inserts ?? []).map((n) => n.id)) + 1)
  const colsMenu = useRef<{ toggle: () => void }>(null)

  // restore what the TUI (or an earlier visit) remembered for this table
  const cols = useQuery({ queryKey: ['cols', sid, obj], queryFn: ({ signal }) => api<Column[]>('GET', `${base}/object/columns${refQ}`, undefined, signal), gcTime: 0 })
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
      setShowBar((!!initFilters && !again) || (fs === 'show' ? true : fs === 'hide' ? false : !!s.show_filters)); setReady(true)
    }
    if (saved.isError && !ready) { if (initFilters && !carried) setFilters(initFilters); setReady(true) }
  }, [saved.isSuccess, saved.isError, saved.data, ready, cols.isSuccess, cols.isError])
  // widths are sent only after a drag: absent, the saved ones (the TUI's too) are kept
  const saveState = useRef(() => {}); saveState.current = () => { api('PUT', '/state/table' + stateQ, tableStateBody({ hidden, filters, showBar, sort, sortChosen: sortChosen.current, widths, widthsChosen: resized.current })).catch(() => {}) }
  const state = useRef(saver(() => saveState.current(), 500))
  useEffect(() => { if (ready) state.current.touch() }, [ready, hidden, filters, showBar, sort, widths, stateQ])
  useEffect(() => { // a change made just before the tab is closed, or the page left, is saved too
    const flush = () => state.current.flush()
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  const CELL_PX = 8 // shortcut: a terminal cell is taken as 8px, so widths round-trip with the TUI without a font measurement
  const pxWidths = useMemo(() => Object.fromEntries(Object.entries(widths).map(([k, v]) => [k, v * CELL_PX])), [widths])
  const onResize = (col: string, px: number | null) => { resized.current = true; setWidths((w) => { const n = { ...w }; if (px === null) delete n[col]; else n[col] = Math.max(4, Math.min(120, Math.round(px / CELL_PX))); return n }) }

  const [extra, setExtra] = useState<string[]>([]) // fields rows carry but the schema lacks (schema-less stores), so menus, filters and exports see them too
  const schemaNames = useMemo(() => (cols.data ?? []).map((c) => c.Name), [cols.data])
  const colNames = useMemo(() => [...schemaNames, ...extra], [schemaNames, extra])
  const colTips = useMemo(() => Object.fromEntries((cols.data ?? []).map((c) => [c.Name, columnTip(c)])), [cols.data]) // header tooltips: type, nullable, default, key
  const gridCols = useMemo(() => gridNames(colNames, cols.data ?? []), [colNames, cols.data])
  const visible = useMemo(() => gridCols.filter((n) => !hidden.includes(n)), [gridCols, hidden])
  const hasActive = filters.Filters.some((f) => f.Enabled)
  const nActive = filters.Filters.filter((f) => f.Enabled).length

  const own = useId()
  const readWith = useRef<{ sort: Sort[]; filters: FilterSet; limit: number; offset: number; beside?: string } | null>(null) // what the rows on screen were read with
  // A load that is cancelled leaves the rows of before, with the filters, order and page they were read with, as in the terminal. They are
  // put under the key of that state (initialData), so nothing is read for it; halted is what was asked for, for Load again.
  type Asked = Place & { filters: FilterSet; sort: Sort[]; hidden: string[]; limit: number }
  const lastRead = useRef<{ data: ResultData; as: Asked } | null>(null), [halted, setHalted] = useState<Asked | null>(null)
  const [back, setBack] = useState<{ n: number; key?: string; data?: ResultData }>({ n: 0 }), stateKey = (as: Asked) => JSON.stringify([as.filters, as.sort, as.hidden, as.offset, as.beside, as.limit, nonce])
  const kept = back.data && back.key === stateKey({ filters, sort, hidden, offset, beside, limit }) ? back.data : undefined
  type Page = ResultData & { refused?: Place & { sort: Sort[]; why: string } }
  const loadQ = useQuery<Page>({
    queryKey: ['rows', sid, obj, filters, sort, hidden, offset, beside, limit, nonce, back.n, own], // own: a page belongs to one tab, which gives it back to the server
    // A sort that the server refuses must not take the rows away, nor lock a table that has it saved: the page is read once more in the
    // order it had, and the sort is dropped when that works (below). When it fails too, it was not the sort: the first error counts.
    queryFn: async ({ signal }): Promise<Page> => {
      const read = (s: Sort[], p: Place) => api<ResultData>('POST', `${base}/rows`, { ref: obj, filters, sort: s, columns: hidden.length ? visible : [], limit, offset: p.offset, at: p.beside, leaveLargeDocs: true, cutCells: true }, signal)
      try { return await read(sort, { offset, beside }) } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 400 || liveSort(sort, cols.data ?? [])) throw e
        const back = sortBack({ sort, filters, limit, offset, beside }, readWith.current)
        if (!back) throw e
        const r = await read(back.sort, back).catch(() => { throw e })
        return { ...r, refused: { ...back, why: e.message } }
      }
    },
    enabled: ready && cols.isSuccess, placeholderData: keepPreviousData, gcTime: 0,
    initialData: kept, staleTime: ({ state }) => (kept && state.data === kept ? Infinity : 0),
  })
  const stopped = cancelled(loadQ.error) && !!lastRead.current // for the one render until the state of before is back
  const rowsQ = stopped ? { ...loadQ, data: lastRead.current!.data as Page, error: null, isError: false, isPlaceholderData: true } : loadQ
  useEffect(() => {
    if (!stopped) return
    const { data, as } = lastRead.current!
    setHalted({ filters, sort, hidden, offset, beside, limit })
    setBack((b) => ({ n: b.n + 1, key: stateKey(as), data })); setFilters(as.filters); setSort(as.sort); setHidden(as.hidden); setPlace({ offset: as.offset, beside: as.beside }); setLimit(as.limit)
  }, [stopped]) // eslint-disable-line react-hooks/exhaustive-deps
  const loadHalted = async () => {
    if (!halted || !(await guard())) return
    dropPending(); setHalted(null); setFilters(halted.filters); setSort(halted.sort); setHidden(halted.hidden); setPlace({ offset: halted.offset, beside: halted.beside }); setLimit(halted.limit); setNonce((n) => n + 1)
  }
  // the documents of a page of large values are read when a view shows them: they are all of the cells once more
  const docsQ = useQuery({
    queryKey: ['docs', sid, obj, filters, sort, hidden, offset, beside, limit, nonce, own],
    queryFn: ({ signal }) => api<ResultData>('POST', `${base}/rows`, { ref: obj, filters, sort, columns: hidden.length ? visible : [], limit, offset, at: beside, onlyDocs: true }, signal),
    enabled: (view === 'json' || view === 'tree') && !!rowsQ.data?.docsLeft && !rowsQ.isPlaceholderData, gcTime: 0,
  })
  const docs = (rowsQ.data?.docsLeft ? docsQ.data?.docs : rowsQ.data?.docs) ?? NO_DOCS
  useHeldResults(sid, [...new Set([rowsQ.data?.resultId, rowsQ.data?.cutId].filter((x) => x !== undefined))])
  useEffect(() => {
    if (!rowsQ.data || rowsQ.isPlaceholderData) return
    if (rowsQ.data !== back.data) { setHalted(null); if (back.data) setBack({ n: back.n }) } // read since the cancel
    const no = rowsQ.data.refused
    if (!no) lastRead.current = { data: rowsQ.data, as: { filters, sort, hidden, offset, beside, limit } }
    if (!no) {
      readWith.current = { sort, filters, limit, offset, beside }
      if (beside && rowsQ.data.walked?.offset === 0) { // the first page: from now on it is where the table begins, whatever is added before these rows. Nothing is read for that
        const data = rowsQ.data, as = { filters, sort, hidden, offset: 0, beside: undefined, limit }
        setBack((b) => ({ n: b.n + 1, key: stateKey(as), data })); setPlace({ offset: 0 })
      }
      return
    }
    notify(`Not sorted by ${sort.map((s) => s.Column).join(', ')}: ${no.why}`)
    if (sortChosen.current || saved.data?.sort?.length) setSortChosen(no.sort); else setSort(no.sort) // the default sort is nobody's choice: nothing to save
    setPlace({ offset: no.offset, beside: no.beside })
  }, [rowsQ.data, rowsQ.isPlaceholderData]) // eslint-disable-line react-hooks/exhaustive-deps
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
    queryFn: ({ signal }) => api<{ n: number; exact: boolean }>('POST', `${base}/count`, { ref: obj, filters: { Filters: [], Or: false }, estimate: true }, signal),
    enabled: ready && cols.isSuccess && probe, gcTime: 0,
  })
  const skipExact = probe && (baseEst.data?.n ?? 0) > over
  const countQ = useQuery({
    queryKey: ['count', sid, obj, filters, nonce, exact, skipExact],
    queryFn: ({ signal }) => api<{ n: number; exact: boolean }>('POST', `${base}/count`, { ref: obj, filters, estimate: !exact && (!hasActive || skipExact) }, signal),
    enabled: ready && cols.isSuccess && (!probe || baseEst.isFetched), gcTime: 0,
  })

  const loadErr = rowsQ.error ?? (rowsQ.data ? null : cols.error) // without the columns the rows are never asked for

  // a change is addressed by the whole primary key: while part of it is hidden the rows are read only (the server refuses the plan)
  const keyHidden = (cols.data ?? []).filter((c) => c.PK && hidden.includes(c.Name)).map((c) => c.Name).join(', ')
  const res = useMemo(() => (rowsQ.data?.editable && keyHidden ? { ...rowsQ.data, editable: false } : rowsQ.data), [rowsQ.data, keyHidden])
  const readOnlyWhy = rowsQ.data?.editable && keyHidden ? `The primary key column ${keyHidden} is hidden. Show it (Columns) to edit the rows.` : system ? systemNote(obj.Schema) : 'These rows cannot be edited: the table has no usable primary key, or the connection is read only.'
  const stale = rowsQ.isPlaceholderData // the previous page stays on screen while reloading, but its server snapshot may be gone
  const pending = Object.keys(edits).length + deletes.size + inserts.length
  useEffect(() => { onDirty?.(pending > 0 || structDirty, structDirty ? 1 : 0) }, [pending, structDirty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onHold?.(() => (pending ? { pend: now, filters, sort, offset, beside, limit, was: elements(info.caps.Dialect, seen.current) ?? carried?.was } : null)) })
  useEffect(() => () => onDirty?.(false), []) // eslint-disable-line react-hooks/exhaustive-deps
  const clearPending = (left: Pend = emptyPend()) => { hist.current = []; undone.current = []; setPend(left) }
  const dropPending = () => { clearPending(); setSelected(null) }
  const discard = async () => {
    if (blocked()) return
    const q = discardQuestion(pending)
    if (!q || (await confirm(q, undefined, 'Discard'))) dropPending()
  }
  const { send: apply, stop, hold: holdSend, blocked, sending } = useSend(sid, notify)
  // before a structure change, a bulk update or an import it only asks: the edits go when that has happened
  const guard = async () => !blocked() && (pending === 0 || (await confirm('Discard pending changes?', undefined, 'Discard')))
  useEffect(() => { // the workspace asked about them, for something of its own that reads the rows again
    const on = (e: Event) => { if (sameRef((e as CustomEvent<ObjRef>).detail, obj)) dropPending() }
    window.addEventListener(DROP_ROW_EDITS, on)
    return () => window.removeEventListener(DROP_ROW_EDITS, on)
  }, [obj]) // eslint-disable-line react-hooks/exhaustive-deps
  const tabId = useContext(SendTab)
  const [behind, setBehind] = useState(false) // something else wrote to the table while this tab held unsent changes, which were made on the rows it shows
  useEffect(() => setBehind(false), [rowsQ.data])
  useEffect(() => {
    const on = (e: Event) => {
      if (!isWritten((e as CustomEvent<Written>).detail, sid, own, obj)) return
      if (pending || structDirty || (cell && !cell.readOnly) || isSending(sid, [tabId])) return setBehind(true)
      setNonce((n) => n + 1); cols.refetch()
    }
    window.addEventListener(WRITTEN, on)
    return () => window.removeEventListener(WRITTEN, on)
  })
  // the columns are read again too: the structure draft starts from them, so unsent structure changes are asked about
  const reload = async () => { if (blocked()) return; if (structDirty && !(await confirm('Discard the unsent structure changes?', undefined, 'Discard'))) return; if (await guard()) { dropPending(); setStructNote(''); setNonce((n) => n + 1); cols.refetch() } }
  const change = <T,>(set: (v: T) => void) => async (v: T) => { if (await guard()) { dropPending(); setOffset(0); set(v); if (loadQ.isError || halted) setNonce((n) => n + 1) } } // the same filters again after a load that failed or was cancelled: they are asked for again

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
  const keyedNow = useRef(keyed); keyedNow.current = keyed
  const rowIdx = (k: string) => keyed.byKey.get(k) ?? -1
  const openCell = (t: CellTarget) => { // a table without a primary key opens read only: say why, once
    if (rowsQ.data?.editable && keyHidden) { if (!keyTold.current) { keyTold.current = true; notify(readOnlyWhy) } }
    else if (res && !res.editable && obj.Kind === 'table' && (system || !res.columns.some((c) => c.pk)) && !noPkTold.current) { noPkTold.current = true; notify(res.message || (system ? readOnlyWhy : 'This table has no primary key, so rows cannot be edited here.')) } // message: the server could not read the column details
    openAt(t)
  }
  const unorderedTold = useRef(false)
  useEffect(() => { if (res?.unordered && offset > 0 && !unorderedTold.current) { unorderedTold.current = true; notify(res.unordered) } }, [res, offset]) // eslint-disable-line react-hooks/exhaustive-deps
  const pageSortTold = useRef('') // once for each column
  useEffect(() => { if (res?.pageSort && res.pageSort !== pageSortTold.current) { pageSortTold.current = res.pageSort; notify(res.pageSort) } }, [res]) // eslint-disable-line react-hooks/exhaustive-deps
  // what the driver has to say about the filter (documents it could not look into, ALLOW FILTERING), once and not on every page
  const noteTold = useRef('')
  useEffect(() => {
    if (!res || !res.columns.some((c) => c.pk)) return // openCell tells why a table without a key is read only
    const note = res.message ?? ''
    if (note !== noteTold.current && note) notify(note)
    noteTold.current = note
  }, [res]) // eslint-disable-line react-hooks/exhaustive-deps
  // a reload that changed the data under the pending changes: keep what still points at a row with the same key, drop the rest
  const seen = useRef<ResultData | undefined>(undefined)
  useEffect(() => {
    if (!res || stale || seen.current === res) return
    const first = seen.current === undefined, at = elements(info.caps.Dialect, res), was = first ? carried?.was : elements(info.caps.Dialect, seen.current)
    seen.current = res
    if (!first && !keyed.hasKey) { setSelected(null); if (cell && !cell.waiting) { setCell(null); notify(GONE) } } // row numbers: they are other rows now
    const mine = stored.current.find((n) => 'n' + n.id === selected) // the cursor is on a row that was sent: it goes to where the row is now, or to the one it stood under
    stored.current = []
    if (mine && keyed.hasKey) { const k = keyed.keys[storedRow(mine, res.columns, res.cells)] ?? mine.under; if (k && keyed.byKey.has(k)) goTo(k) }
    if ((first && !carried) || (!Object.keys(edits).length && !deletes.size && !inserts.length)) return
    const stays = (k: string) => keyed.byKey.has(k) && sameElement(was, at, k)
    const gone = [...Object.keys(edits), ...deletes].filter((k) => !keyed.hasKey || !stays(k)).length
    if (!keyed.hasKey) { setEdits({}); setDeletes(new Set()) }
    else { setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => stays(k)))); setDeletes((d) => new Set([...d].filter(stays))) }
    const src = moveSources(inserts, (k) => (keyed.hasKey && keyed.byKey.has(k) ? k : undefined))
    if (src.inserts.some((n, i) => n !== inserts[i])) setInserts(src.inserts)
    const noCol = info.caps.Document ? [] : goneColumns({ edits, deletes, inserts }, [...res.columns.map((c) => c.name), ...hidden, ...(cols.data ?? []).filter((c) => c.Invisible).map((c) => c.Name)]) // a document may just lack the field; a copied row has the hidden and INVISIBLE columns too
    if (noCol.length) { setEdits((e) => withoutColumns(e, noCol)); setInserts((l) => l.map((n) => ({ ...n, vals: withoutColumns({ v: n.vals }, noCol).v ?? {} }))) }
    if (gone || src.lost || noCol.length) { hist.current = []; undone.current = [] }
    if (src.lost) notify(lostSources(src.lost))
    const why = droppedEdits(gone, noCol)
    if (why) notify(why)
  }, [res, stale]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows: GridRow[] = useMemo(() => {
    if (!res) return []
    const server = res.cells.map((cells, i): GridRow => ({ key: keyed.keys[i], cells, state: deletes.has(keyed.keys[i]) ? 'deleted' : 'clean', geom: res.shown?.[i], notText: res.notText?.[i], isText: res.isText?.[i] }))
    return withNew(server, inserts, (n) => ({ key: 'n' + n.id, cells: res.columns.map(() => ''), state: 'new', geom: res.shown && n.from ? copiedGeom(res.columns, n.vals, { cells: res.cells[rowIdx(n.from)] ?? [], geom: res.shown[rowIdx(n.from)] }) : undefined }))
  }, [res, keyed, deletes, inserts])
  const editedAll: Edits = useMemo(() => {
    const m: Edits = { ...edits }
    for (const n of inserts) m['n' + n.id] = n.vals
    return m
  }, [edits, inserts])

  // The page has only the start of a large binary value. wholes reads the ones among these cells, and answers what every cell holds on the
  // server; undefined (and a message) when they could not be read.
  const [reading, setReading] = useState(0)
  const wholes = async (list: GridRow[], cis?: number[]): Promise<((r: GridRow, ci: number) => string | null) | undefined> => {
    const at = res?.cutId ? cutAmong(res.cells, list.filter((r) => r.state !== 'new').map((r) => rowIdx(r.key)), cis) : []
    if (!at.length) return (r, ci) => r.cells[ci]
    setReading((n) => n + 1)
    try {
      const { cells } = await api<ResultData>('POST', `${base}/results/${res!.cutId}/cells`, { cells: at })
      const got = new Map(at.map(([r, c], i) => [`${keyed.keys[r]}\n${c}`, cells[i][0]]))
      return (r, ci) => got.get(`${r.key}\n${ci}`) ?? r.cells[ci]
    } catch (e) {
      if (readAgain(e)) { setNonce((n) => n + 1); notify('The server no longer had these rows, so they are read again. Try once more.') } else notify(`The large values could not be read: ${e instanceof Error ? e.message : String(e)}`)
    } finally { setReading((n) => n - 1) }
  }
  const opening = useRef(0) // a value that arrives after another cell was opened is not shown
  const openAt = async (t: CellTarget) => {
    const n = ++opening.current, r = rows.find((x) => x.key === t.row), ci = res?.columns.findIndex((c) => c.name === t.col) ?? -1
    const readOnly = t.readOnly || !!res?.columns[ci]?.computed
    const at = { ...t, readOnly, waiting: stale && !readOnly }
    if (!r || !isCut(r.cells[ci]) || editedAll[t.row]?.[t.col] !== undefined) return setCell(at)
    const get = await wholes([r], [ci])
    if (n === opening.current) setCell(get ? { ...at, whole: get(r, ci) } : null)
  }
  useEffect(() => { // the rows are there: the cell that waited for them opens again, with its new value and to be edited
    if (!cell || stale) return
    const r = res && (keyed.hasKey || !cell.waiting) && rows.find((x) => x.key === cell.row)
    if (r && !cell.waiting) return
    if (r && res.columns.some((c) => c.name === cell.col)) return void openAt({ row: cell.row, col: cell.col, readOnly: !res.editable || r.state === 'deleted' })
    setCell(null)
    if (res) notify(GONE)
  }, [cell, stale, rows]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // the rows that Set value was opened for, as far as they are still there
    if (!toSet || stale || !res) return
    const left = toSet.filter((k) => rows.some((r) => r.key === k))
    if (left.length === toSet.length) return
    setToSet(left.length ? left : null)
    notify(left.length ? `Set value: ${toSet.length - left.length} of the ${toSet.length} rows are not on the page any more` : 'The rows for Set value are not on the page any more')
  }, [rows, stale]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickNow = useRef((_v: Val, _c: string) => {}) // a file or a question can take a while: the rows are the ones of now
  pickNow.current = (v, c) => { setToSet(null); toSet?.forEach((k) => onEdit(k, c, v)) }

  // every pending change as a diff line, so nothing is sent unseen
  type Mark = { id: string; kind: 'update' | 'delete' | 'insert'; where: string; col?: string; from?: string | null; to?: string | null; detail?: string; revert: () => void }
  const spatial = cfg<boolean>(meta, 'table', 'decodeSpatial', true) !== false // geometries show as text
  const marks: Mark[] = useMemo(() => {
    if (!res) return []
    const pkIdx = res.columns.map((c, i) => (c.pk ? i : -1)).filter((i) => i >= 0)
    const at = (key: string) => {
      const n = rowIdx(key)
      const cells = res.cells[n] ?? []
      return pkIdx.length ? pkIdx.map((i) => `${told(res.columns[i].name)} ${told(cells[i])}`).join(', ') : `row ${n + 1}`
    }
    const out: Mark[] = []
    for (const key of deletes) out.push({ id: 'd' + key, kind: 'delete', where: at(key), revert: () => setDeletes((s) => { const x = new Set(s); x.delete(key); return x }) })
    for (const [key, set] of Object.entries(edits)) {
      if (deletes.has(key)) continue
      const cells = res.cells[rowIdx(key)] ?? []
      for (const [col, v] of Object.entries(set)) {
        const ci = res.columns.findIndex((c) => c.name === col)
        out.push({
          id: `u${key}.${col}`, kind: 'update', where: at(key), col, from: (spatial && res.shown?.[rowIdx(key)]?.[ci]) || (cells[ci] ?? null), to: show(v, null),
          revert: () => setEdits((e) => { const { [col]: _gone, ...rest } = e[key]; const n = { ...e }; if (Object.keys(rest).length) n[key] = rest; else delete n[key]; return n }),
        })
      }
    }
    for (const n of inserts) {
      const vals = Object.entries(n.vals).map(([c, v]) => `${told(c)} = ${told(show(v, null))}`)
      out.push({ id: 'n' + n.id, kind: 'insert', where: 'new row', detail: vals.length ? vals.join(', ') : 'column defaults', revert: () => setInserts((l) => l.filter((x) => x.id !== n.id)) })
    }
    return out
  }, [res, keyed, edits, deletes, inserts, spatial])

  const onEdit = (key: string, col: string, to: Val) => {
    const v = overCell(rows.find((r) => r.key === key), col, to)
    if (key[0] !== 'n' && !keyedNow.current.byKey.has(key)) return notify('Not changed: that row is not on the page any more') // it was read again meanwhile
    const made = computedNote(res?.columns.find((c) => c.name === col)); if (made) return notify(made)
    if (typeof v === 'string' && isCut(v)) return notify('This is only the start of a large value: open it, or copy it again') // the server refuses it too
    record()
    if (key[0] === 'n') setInserts((l) => l.map((n) => ('n' + n.id === key ? { ...n, vals: { ...n.vals, [col]: v } } : n)))
    else setEdits((e) => ({ ...e, [key]: { ...e[key], [col]: v } }))
  }
  // overCell is v as it is staged on this cell: over a text that is not UTF-8, hex digits are the bytes of a text
  const overCell = (r: GridRow | undefined, col: string, v: Val) => { const ci = res?.columns.findIndex((c) => c.name === col) ?? -1; return r && ci >= 0 ? typedOver(heldValue(r, ci), v) : v }
  const step = (from: Step[], to: Step[], none: string) => {
    if (blocked()) return
    const p = takeStep(from, to, 't', now); if (!p) return notify(none)
    const above = rowAbove(rows, selected, p); if (above) goTo(above)
    const here = (k: string) => keyed.byKey.has(k) // a reload may have taken rows of an earlier state away
    setPend({ edits: Object.fromEntries(Object.entries(p.edits).filter(([k]) => here(k))), deletes: new Set([...p.deletes].filter(here)), inserts: p.inserts })
  }
  const onSort = (col: string, additive: boolean) => change<Sort[]>(setSortChosen)((() => {
    const cur = sort.find((s) => s.Column === col)
    const rest = additive ? sort.filter((s) => s.Column !== col) : []
    if (!cur) return [...rest, { Column: col, Desc: false }]
    return cur.Desc ? rest : [...rest, { Column: col, Desc: true }]
  })())

  // the cursor goes to a row as an arrow key takes it there: the grid shows the row and drops the shift-selected rectangle. setSelected alone does neither
  const goTo = (key: string, col = cc()) => { setSelected(key); setFocusCell({ row: key, col, n: ++focusN.current }) }
  const addRow = (under = selected) => { record(); const id = nextId.current++; setInserts((l) => addUnder(l, [{ id, vals: {} }], under)); goTo('n' + id, Math.max(0, res?.columns.findIndex((c) => !c.pk) ?? 0)) }
  // the row actions cover the shift-selected rows, else the cursor row
  useEffect(() => { setMarked((m) => (m.size ? new Set() : m)) }, [rowsQ.data])
  const picked = selectedRows(rows, cursor.range, selected, marked), keepRows = picked.length > 0 && picked.every((r) => r.state === 'deleted')
  const nMarked = marked.size ? rows.reduce((n, r) => n + (marked.has(r.key) ? 1 : 0), 0) : 0 // of the rows that are there: a new row that was taken back keeps no mark
  const duplicate = async () => {
    if (!picked.length || !res) return
    // with hidden or INVISIBLE columns, or without its documents, the page does not have the whole of a loaded row: it is read again, or the copy would lack
    // values or their types
    const get = await wholes(picked); if (!get) return
    const cellsOf = (r: GridRow) => r.cells.map((_, i) => get(r, i))
    const loaded = picked.filter((r) => r.state !== 'new'), whole = new Map<string, { vals: Insert['vals']; like?: string }>()
    const invisible = cols.data?.some((c) => c.Invisible && !derived(c)) // SELECT * leaves them out: they are read by name
    if ((hidden.length || invisible || res.docsLeft) && loaded.length) {
      try {
        const full = await api<ResultData>('POST', `${base}/rows`, { ref: obj, filters, sort, columns: invisible ? cols.data!.filter((c) => !derived(c)).map((c) => c.Name) : [], limit, offset, at: beside })
        if (full.resultId) beacon(`/sessions/${sid}/results/${full.resultId}`)
        const at = wholeRows(res.columns, loaded.map(cellsOf), full), rest = full.columns.map((c) => ({ ...c, auto: c.auto || res.columns.some((s) => s.name === c.name) })) // auto: not taken from here
        if (at.includes(-1)) return notify('Not duplicated: a row is not the same on the server any more. Reload the table')
        loaded.forEach((r, i) => whole.set(r.key, { vals: dupVals(rest, full.cells[at[i]], undefined, show, full.docs?.[at[i]], (c) => kindOf(info.caps.Dialect, { cells: full.cells[at[i]], notText: full.notText?.[at[i]], isText: full.isText?.[at[i]] }, c)), like: full.docs?.[at[i]] }))
      } catch (e) { return notify(`Not duplicated: the whole rows could not be read: ${e instanceof Error ? e.message : String(e)}`) }
    }
    record()
    const add = picked.map((r): Insert => {
      const w = whole.get(r.key)
      const { like, from } = r.state === 'new' ? inserts.find((n) => 'n' + n.id === r.key)! : { like: w?.like ?? res.docs?.[rowIdx(r.key)], from: r.key }
      return { id: nextId.current++, like, from, vals: r.state === 'new' ? { ...editedAll[r.key] } : { ...dupVals(res.columns, cellsOf(r), editedAll[r.key], show, like, (c) => kindOf(info.caps.Dialect, r, c, get(r, c))), ...w?.vals } }
    })
    setInserts((l) => addUnder(l, add, picked[picked.length - 1].key)); goTo('n' + add[0].id)
  }
  const del = () => {
    if (!picked.length || (picked.some((r) => r.state !== 'clean') && blocked())) return // a new row, or a mark that is taken back, may be on its way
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
  const body = ({ edits, deletes, inserts }: Pend) => ({
    resultId: res?.resultId,
    updates: Object.entries(edits).filter(([k]) => !deletes.has(k)).map(([k, set]) => ({ row: rowIdx(k), set, key: keyOfRow(k) })),
    deletes: [...deletes].map(rowIdx),
    deleteKeys: [...deletes].map(keyOfRow),
    ...insertsBody(inserts, rowIdx),
  })
  const makePlan = async (): Promise<Plan | null> => {
    sent.current = inPlace(now, rows)
    try { return await api<Plan>('POST', `${base}/plan`, body(sent.current)) } catch (e) { if (readAgain(e)) { setNonce((n) => n + 1); notify(READ_AGAIN) } else if (staleOf(e)) void offer(e); else notify(e instanceof Error ? e.message : String(e)); return null }
  }
  // offer: someone else changed a row since it was loaded, so the change was refused. The rows can be read again under the staged changes, or
  // without the refused one.
  const cellsNow = useRef(new Map<string, (string | null)[]>()); cellsNow.current = new Map(res ? keyed.keys.map((k, i) => [k, res.cells[i]]) : [])
  const before = useRef<Map<string, (string | null)[]> | null>(null) // the rows as they were when they were asked for again: what is new is told then
  const offer = async (e: unknown) => {
    const st = staleOf(e)!, was = cellsNow.current, part = savedPart(sent.current, [st.change - 1])
    const mine = Object.keys(part.edits).length ? 'change' : part.deletes.size ? 'delete' : ''
    const does = await choose(savedOf(e).length ? 'A part of the changes was saved' : 'Nothing was saved', `${st.message}.\n\nReload the rows to compare: your changes stay marked on top of the new values.`, 'Reload, keep my changes', mine && `Drop my ${mine} of this row`)
    if (!does) return
    if (does === 'alt') clearPending(leftOver(part, nowRef.current).p)
    before.current = was
    setNonce((n) => n + 1)
  }
  useEffect(() => {
    const was = before.current
    if (!was || !res || stale) return
    before.current = null
    notify(newerValues(nowRef.current, res.columns, (k) => was.get(k), (k) => cellsNow.current.get(k)) || (pending ? 'Reloaded. Your changes are still to be sent' : 'Reloaded'))
  }, [res, stale]) // eslint-disable-line react-hooks/exhaustive-deps
  // only the grid's own commit sends the staged edits; before a plan from a tool (bulk update, column edit, move column) they are asked about
  const tell = () => written({ sid, tables: [obj], from: own })
  const applied = (own: boolean) => {
    setPlan(null); setStructNote('')
    if (!own) dropPending() // agreed to (guard)
    // the draft was sent (nonce); the columns are asked for by the new name, so nothing is to be read again here
    if (!own && renamed.current) { setNonce((n) => n + 1); onRenamed?.(renamed.current); return notify(`Renamed to ${renamed.current}`) }
    setNonce((n) => n + 1); cols.refetch(); tell()
    if (own) {
      stored.current = sent.current.inserts
      const { p, late } = leftOver(sent.current, nowRef.current)
      clearPending(p) // what was changed while the rest was on its way is still to send
      return notify(late ? 'Changes sent. A new row was changed while it was being sent: that change is not in it' : pendCount(p) ? 'Changes sent, except what you changed since' : 'Changes sent')
    }
    notify('Change applied')
  }
  const previewSql = async () => { if (blocked()) return; const p = await makePlan(); if (p) ownPlan(p) }
  const commit = () => holdSend(send)
  const send = async () => {
    const p = await makePlan(); if (!p) return
    if (p.gate.confirm || p.gate.password) { ownPlan(p); return }
    try { await apply(p.planId) } catch (e) { return failed(e, true, p.statements) }
    applied(true)
  }
  // after a save that may have arrived the rows are read again, with the changes still staged: the two can be compared. What is known to be saved is not staged any more.
  const failed = (e: unknown, own: boolean, stmts?: Plan['statements']) => {
    if (own && savedOf(e).length) { const { p } = leftOver(savedPart(sent.current, savedOf(e)), nowRef.current); clearPending(p) }
    if (mayHaveSaved(e)) { setNonce((n) => n + 1); tell() }
    if (!own && view === 'structure' && mayHaveSaved(e)) { cols.refetch(); setStructNote(structureNote(e)) }
    if (own && staleOf(e)) { setPlan(null); return void offer(e) }
    if (stmts) notify(saveFailed(e, stmts))
  }

  const total = countQ.data
  const walked = stale ? undefined : res?.walked, first = walked?.offset ?? offset
  const from = res && res.cells.length ? first + 1 : 0
  const to = first + (res?.cells.length ?? 0)
  // the last page went away (its rows were deleted here or elsewhere): show the one before instead of "This table has no rows yet"
  useEffect(() => { if (res && !stale && !res.cells.length && offset > 0 && !inserts.length) setOffset(pageBefore(offset, page, total)) }, [res, stale]) // eslint-disable-line react-hooks/exhaustive-deps
  // a full page has a next one, unless the exact count says it ended here (the TUI's hasNextPage)
  const hasNext = walked ? walked.more : !!res && res.cells.length >= page && !(total?.exact && to >= total.n)
  const nextPage = () => { change(setPlace)({ offset: first + page, beside: stale ? undefined : res?.next }) }
  const prevPage = () => { change(setPlace)({ offset: Math.max(0, first - page), beside: stale ? undefined : res?.prev }) }
  const ops = meta.operators[info.caps.Dialect] ?? meta.operators.postgres

  // prefix-key actions, answered only while this tab is the visible one
  const selRow = rows.find((r) => r.key === selected)
  const cellValue = (r: GridRow, ci: number) => show(editedAll[r.key]?.[res!.columns[ci].name], r.cells[ci])
  const heldValue = (r: GridRow, ci: number, server = r.cells[ci]) => held(editedAll[r.key]?.[res!.columns[ci].name], server, kindOf(info.caps.Dialect, r, ci, server), show)
  // cellValue for copies and filters, which need the whole of a large value; a copy takes it as it is held
  const wholeHeld = async (list: GridRow[], cis?: number[]) => { const get = await wholes(list, cis); return get && ((r: GridRow, ci: number) => heldValue(r, ci, get(r, ci))) }
  const wholeValue = async (list: GridRow[], cis?: number[]) => { const get = await wholes(list, cis); return get && ((r: GridRow, ci: number) => show(editedAll[r.key]?.[res!.columns[ci].name], get(r, ci))) }
  const between = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
  const copyRows = async (f: CopyFormat) => { // the selected rows, else every row on the page
    if (!res) return
    const list = picked.length ? picked : rows.filter((r) => r.state !== 'new')
    const get = await wholeHeld(list); if (!get) return
    copyText(formatRows(f, res.columns, list.map((r) => res.columns.map((_, i) => get(r, i))), meta.config.csv, info.caps.Dialect, obj.Name)).then(() => notify(`Copied ${list.length} row${list.length === 1 ? '' : 's'}`), (e) => notify(String(e)))
  }
  const range = cursor.range
  // the rows the selection covers (the shift-selected rectangle, else the cursor row): Row detail edits and Set Value apply to all of them
  const selRows = picked.filter((r) => r.state !== 'deleted')
  const copyCell = async () => {
    if (!res || !selRow) return notify('Select a row first')
    if (range) { // the rectangle, tab separated like Copy rows
      const list = rows.slice(range.r0, range.r1 + 1), cis = between(range.c0, range.c1), get = await wholeHeld(list, cis); if (!get) return
      const text = plainText(list.map((r) => cis.map((c) => get(r, c))), cis.map((c) => res.columns[c].type), info.caps.Dialect)
      return copyText(text).then(() => notify(`Copied ${(range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1)} cells`), (e) => notify(String(e)))
    }
    const ci = cc(), get = await wholeHeld([selRow], [ci]); if (!get) return
    copyText(plainText([[get(selRow, ci)]])).then(() => notify('Copied the cell'), (e) => notify(String(e)))
  }
  // copy_cells_as: the selected rectangle (else the cursor cell) in one of the seven formats; copy_column: every value of a column, one per line
  const copyCellsAs = async (f: CopyFormat) => {
    if (!res || !selRow) return notify('Select a cell first')
    const rect = rectOf(range, rows.findIndex((r) => r.key === selRow.key), cc())
    const get = await wholeHeld(rows.slice(rect.r0, rect.r1 + 1), between(rect.c0, rect.c1)); if (!get) return
    copyText(cellsAs(f, rect, res.columns, (r, c) => get(rows[r], c), meta.config.csv, info.caps.Dialect, obj.Name)).then(() => notify(`Copied ${rectSize(rect)} cell${rectSize(rect) === 1 ? '' : 's'} as ${f}`), (e) => notify(String(e)))
  }
  const copyColumn = async (name?: string) => {
    if (!res) return
    const ci = name ? res.columns.findIndex((c) => c.name === name) : cc()
    if (ci < 0) return
    const get = await wholeHeld(rows, [ci]); if (!get) return
    const loaded = rows.filter((r) => r.state !== 'new'), n = loaded.length
    copyText(columnText(n, ci, (r, c) => get(loaded[r], c), res.columns[ci].type, info.caps.Dialect)).then(() => notify(copiedColumn(n, res.columns[ci].name, first > 0 || hasNext ? 'the table has more rows' : '')), (e) => notify(String(e)))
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
    const { r, c } = besideCell(res.columns, ri, ci, move)
    const row = rows[r]
    if (!row) return
    goTo(row.key, c)
    openAt({ row: row.key, col: res.columns[c].name, readOnly: !res.editable || row.state === 'deleted' })
  }
  const clipRows = async (csv?: Meta['config']['csv']) => { // clipboard text -> rows of cells
    try { return readClip(await navigator.clipboard.readText(), csv) } catch { notify('The browser did not allow reading the clipboard'); return [] }
  }
  async function pasteRows() {
    if (!res?.editable) return notify(readOnlyWhy)
    const lines = withoutHeader(await clipRows(res.columns.length > 1 ? meta.config.csv : undefined), res.columns.map((c) => c.name)); if (!lines.length) return
    record()
    const made = lines.map((cells) => { const id = nextId.current++; return { id, vals: Object.fromEntries(cells.slice(0, res.columns.length).flatMap((v, i) => (res.columns[i].computed ? [] : [[res.columns[i].name, pasted(info.caps.Dialect, res.columns[i].type, v)]]))) } })
    setInserts((l) => addUnder(l, made, selected)); goTo('n' + made[0].id)
    notify(`Pasted ${made.length} row${made.length === 1 ? '' : 's'}`)
  }
  async function pasteCells() {
    if (!res?.editable || !selRow) return notify(res?.editable ? 'Select a cell first' : readOnlyWhy)
    const lines = await clipRows(); if (!lines.length) return
    const at = range ? range.r0 : rows.findIndex((r) => r.key === selRow.key), c0 = range ? range.c0 : cc()
    lines.forEach((cells, dy) => { const r = rows[at + dy]; if (r && r.state !== 'deleted') cells.forEach((v, dx) => { const c = res.columns[c0 + dx]; if (c && (!c.computed || lines.length + cells.length === 2)) onEdit(r.key, c.name, pasted(info.caps.Dialect, c.type, v)) }) }) // a generated column is passed over; for one cell onEdit says why
  }
  async function quickFilter() {
    if (!selRow || !res) return notify('Select a cell first')
    const ci = cc(), get = await wholeValue([selRow], [ci]); if (!get) return
    const col = res.columns[ci].name, v = get(selRow, ci)
    const f: Filter = v === null ? { Column: col, Op: 'IS NULL', Value: '', Enabled: true } : { Column: col, Op: '=', Value: v, Enabled: true }
    setShowBar(true); change<FilterSet>(setFilters)({ Filters: [...filters.Filters.filter((x) => x.Column !== col), f], Or: false })
  }
  async function followFk() {
    const ci = cc(), name = res?.columns[ci]?.name, fk = cols.data?.find((c) => c.Name === name)?.FK
    if (!fk || !onFollow) return notify('This column has no foreign key')
    const get = selRow && await wholeValue([selRow], [ci]); if (selRow && !get) return
    const v = selRow && get!(selRow, ci)
    if (v === null || v === undefined) return notify('The value is NULL')
    onFollow({ Schema: fk.RefSchema, Name: fk.RefTable, Kind: 'table' }, { Filters: [{ Column: fk.RefColumns[Math.max(0, Math.min(fk.Columns?.indexOf(name!) ?? 0, fk.RefColumns.length - 1))], Op: '=', Value: v, Enabled: true }], Or: false }) // the referenced column at this column's place in a composite key, as the TUI
  }
  // find / replace over the loaded rows. The cursor moves to the match; replace edits through the same pending-change path as typing.
  const colNames2 = res?.columns.map((c) => c.name) ?? []
  const stepFind = (dir: 1 | -1, f = find) => {
    if (!f || !res) return
    if (!f.text) return notify('Type what to find')
    const at = Math.max(0, rows.findIndex((r) => r.key === selected))
    const hit = findNext((r, c) => cutStart(cellValue(rows[r], c)), rows.length, colNames2, f, { r: at, c: cc() }, dir)
    if (!hit) return notify(`"${f.text}" is not in the loaded rows${res.cutId ? ' (of a large binary value only the start was looked at)' : ''}`)
    goTo(rows[hit.r].key, hit.c)
  }
  const replaceCell = (r: GridRow, ci: number, f: FindState) => {
    if (r.state === 'deleted' || !res || res.columns[ci].computed) return false
    const v = cellValue(r, ci)
    if (isCut(v) || notUTF8(heldValue(r, ci))) return false // of these the page shows hex digits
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
    let n = 0, skipped = 0, large = 0, notText = 0
    for (const r of rows) res.columns.forEach((c, ci) => {
      if (!(find.col === '' || find.col === c.name)) return
      if (find.col === '' && c.pk) { if (r.state !== 'deleted' && cellMatches(cellValue(r, ci), find)) skipped++; return } // Any column leaves primary keys alone
      if (r.state !== 'deleted' && isCut(cellValue(r, ci))) large++
      if (r.state !== 'deleted' && !c.computed && notUTF8(heldValue(r, ci)) && cellMatches(cellValue(r, ci), find)) notText++
      if (replaceCell(r, ci, find)) n++
    })
    const left = [skipped && `${skipped} primary-key cell${skipped === 1 ? '' : 's'}`, large && `${large} large binary value${large === 1 ? '' : 's'}`, notText && `${notText} text${notText === 1 ? ' that is' : 's that are'} not UTF-8`].filter(Boolean).join(' and ')
    const sk = left ? ` (skipped ${left})` : ''
    notify(n ? `Replaced in ${n} cell${n === 1 ? '' : 's'}${sk}` : left ? `Nothing replaced${sk}` : `"${find.text}" is not in the loaded rows`)
  }
  const openFind = () => setFind((f) => f ?? newFind())
  const gridFind = (dir: 0 | 1 | -1) => (dir === 0 || !find ? openFind() : stepFind(dir))
  const best = bestField(res?.columns ?? [], fieldQ, meta.config.sidebar.Matching === 'contains')
  const previewStructure = () => (structCtl.current ? structCtl.current.preview() : notify('No structure changes'))
  const canChange = (f: () => void) => (res?.editable ? f() : notify(readOnlyWhy))
  const keyActions: Record<string, () => void> = {
    reload_tab: reload, filters: () => setShowBar(!showBar), columns: () => colsMenu.current?.toggle(),
    add_row: () => (view === 'structure' ? structCtl.current?.add() : canChange(() => addRow())), duplicate_rows: () => canChange(duplicate), delete_rows: () => (view === 'structure' ? structCtl.current?.del() : canChange(del)),
    // the keys act on the view that shows, like the terminal's: a structure draft is always previewed first, so commit opens the same dialog
    commit: () => (view === 'structure' ? previewStructure() : commit()), preview: () => (view === 'structure' ? previewStructure() : previewSql()), discard: () => (view === 'structure' ? structCtl.current?.discard() : discard()),
    undo: () => (view === 'structure' ? notify(NO_UNDO) : step(hist.current, undone.current, 'Nothing to undo')), redo: () => (view === 'structure' ? notify(NO_UNDO) : step(undone.current, hist.current, 'Nothing to redo')),
    set_value: () => { if (view === 'structure') return structCtl.current?.toggle(); if (!res?.editable || !selRows.length) return notify(res?.editable ? 'Select a row first' : 'This result is not editable'); const made = selected && computedNote(res.columns[cc()]); if (made) return notify(made); setToSet(selRows.map((r) => r.key)) },
    paste_rows: pasteRows, paste_cells: pasteCells, quick_filter: quickFilter, follow_fk: followFk,
    page_settings: () => setDlg('page'), sort_columns: () => setDlg('sort'),
    hide_column: () => { const c = res?.columns[cc()]?.name ?? ''; if (c) colAct('hide_column', c) },
    show_all_columns: () => change<string[]>(setHidden)([]),
    show_ddl: () => setView('ddl'), show_index: () => { setView('structure'); setSection('indexes') }, triggers: () => { setView('structure'); setSection('triggers') },
    show_tree: () => setView('tree'),
    next_page: () => { if (hasNext) nextPage() },
    prev_page: () => { if (first > 0) prevPage() },
    find: () => { if (view === 'data') openFind() }, find_next: () => stepFind(1), find_prev: () => stepFind(-1),
    first_row: () => rows[0] && goTo(rows[0].key), last_row: () => rows.length && goTo(rows[rows.length - 1].key),
    count_exact: () => setExact(true), show_data: () => setView('data'), show_structure: () => setView('structure'),
    show_json: () => setView('json'),
    bulk_update: () => { if (!rowsQ.data?.editable) return notify(readOnlyWhy); if (!hasActive) return notify('Add a filter first: a bulk update needs one'); setDlg('bulk') },
    toggle_row_detail: () => {
      if (view !== 'structure') return setDetail(!detail)
      const c = cols.data?.find((x) => x.Name === structCol)
      if (!c) return notify('Click a column in the structure first')
      if (obj.Kind !== 'table') return notify('Only a table can be altered')
      setColForm(c)
    },
    export: () => openExport(), import: () => (obj.Kind === 'table' ? setDlg('import') : notify('Only tables can be imported into')),
    copy_rows: () => copyRows('Plain'), copy_rows_as: () => setDlg('copyas'), copy_cells: copyCell, copy_cells_as: () => (selRow ? setDlg('cellsas') : notify('Select a cell first')), copy_column: () => copyColumn(),
    column_menu: () => { if (view === 'data' && res) headerAt(cc()) },
    quick_look: () => { if (selRow) openAt({ row: selRow.key, col: res!.columns[cc()]?.name ?? res!.columns[0].name, readOnly: true }) },
  }
  useEffect(() => { // manydb:cell: a plugin asks for the grid cursor's value (the TUI's Cell)
    if (!active) return
    const h = (e: Event) => { if (selRow && res && view === 'data') { const r = selRow, ci = cc(); (e as CustomEvent).detail.v = isCut(cellValue(r, ci)) ? wholeValue([r], [ci]).then((get) => get?.(r, ci) ?? '') : cellValue(r, ci) ?? '' } }
    window.addEventListener('manydb:cell', h)
    return () => window.removeEventListener('manydb:cell', h)
  })
  useEffect(() => {
    if (!active) return
    const h = (e: Event) => { if (e.defaultPrevented) return; const a = (e as CustomEvent).detail.action as string
      const why = view === 'data' || (view === 'structure' && STRUCT_ACTS.has(a)) ? '' : rowsAway(a, { structure: 'structure', ddl: 'DDL', json: 'JSON', tree: 'tree' }[view], 'View › Data', pendCount(now))
      if (why) { e.preventDefault(); return notify(why) }
      const f = keyActions[a]; if (f) { e.preventDefault(); f() } } // the sidebar answers first when it holds the marked tables
    window.addEventListener('manydb:action', h)
    return () => window.removeEventListener('manydb:action', h)
  })

  return (
    // the grid keeps room for its header and three rows; in a window too low for that and the bars (a page zoomed to 200%) the tab scrolls
    <div className="flex-1 min-h-0 flex flex-col overflow-x-hidden overflow-y-auto" ref={root} onFocusCapture={(e) => { undoAt.current = undos().indexOf(e.target); noteFocus(e) }}>
      {/* two halves, and each stays whole: where they do not fit side by side (a side panel is open, the pane is split) the second goes under the
          first with the row actions still at its right end, so no group ends up on a line by itself */}
      <div className="toolbar gap-x-4 bg-canvas" role="toolbar" aria-label="Table toolbar">
        <div className={HALF}>
        <div className="tool-group">
          <button onClick={reload} title="Reload the rows">Reload</button>
        </div>
        <div className="tool-group">
          {view === 'data' && <button className={showBar ? 'btn-on' : ''} aria-pressed={showBar} onClick={() => setShowBar(!showBar)} title={showBar ? 'Hide the filter bar' : 'Show the filter bar'}>Filters{nActive > 0 && <span className="ml-1.5 inline-block min-w-[16px] px-1 rounded-sm bg-accent text-on-accent font-mono text-caption leading-[15px] text-center font-semibold align-[1px]">{nActive}</span>}</button>}
          {view === 'data' && <ColumnsMenu all={gridCols} hidden={hidden} onChange={change<string[]>(setHidden)} ref={colsMenu} />}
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
          {nMarked > 0 && <button onClick={() => setToSet(selRows.map((r) => r.key))} title="Set one column of the marked rows to a value">Set value…</button>}
          {/* while rows are marked the group is about them, and short: it must not grow so much that marking the first row wraps the bar and pushes the grid down */}
          {nMarked === 0 && <button onClick={() => addRow()} title="Add a row (saved on Send changes)">Add row</button>}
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
      {showBar && view === 'data' && <FilterBar menu={meta.menus?.filter_bar} sid={sid} obj={obj} value={halted?.filters ?? filters} columns={meta.config.table.FilterColumnSort === 'name' ? [...colNames].sort((a, b) => a.localeCompare(b)) : colNames} operators={ops} onApply={change<FilterSet>(setFilters)} onExport={openExport} active={active} defaults={{ column: cfg<string>(meta, 'table', 'filterDefaultColumn', ''), operator: cfg<string>(meta, 'table', 'filterDefaultOperator', '') }} pk={cols.data?.find((c) => c.PK)?.Name} />}
      {find && view === 'data' && res && <FindBar value={find} columns={colNames2} editable={!!res.editable && !stale} onChange={setFind} onStep={stepFind} onReplace={replaceOne} onReplaceAll={replaceAll} onClose={() => setFind(null)} />}
      {(rowsQ.isFetching || cols.isLoading || reading > 0) && <div className="relative h-[2px] -mb-[2px] z-[4] overflow-hidden bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] after:absolute after:inset-0 after:w-[40%] after:bg-accent after:animate-slide motion-reduce:after:animate-none motion-reduce:after:w-full motion-reduce:after:opacity-60" role="progressbar" aria-label="Loading rows" />}
      {!res && !loadErr && <div className="px-4 py-3 text-ink-2">Loading rows…</div>}
      {loadErr && <div className="px-4 py-3" role="alert">
        {cancelled(loadErr) ? <p className="m-0 text-ink-2">The load was cancelled.</p> : <>
        {downHint(loadErr.message) && <p className="m-0 mb-1.5 text-ink">{downHint(loadErr.message)}</p>}
        <div className="font-mono text-small text-del whitespace-pre-wrap wrap-anywhere">{loadErr.message}</div></>}
        <button className="mt-2.5" onClick={reload}>{cancelled(loadErr) ? 'Load again' : 'Try again'}</button>
      </div>}
      {halted && !rowsQ.isFetching && view !== 'structure' && view !== 'ddl' && <div className="px-4 py-1.5 border-b border-rule text-small text-ink-2" role="status">The load was cancelled. These are the rows from before it. <button className="btn-ghost" onClick={loadHalted}>Load again</button></div>}
      {behind && view !== 'structure' && view !== 'ddl' && <div className="px-4 py-1.5 border-b border-rule text-small text-ink-2" role="status">The rows of this table changed meanwhile. Your unsent changes were made on the ones shown here. <button className="btn-ghost" onClick={reload}>Reload</button></div>}
      {view === 'data' && (
        <div className="flex-1 min-h-38 flex">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            <Boundary name="The grid" note={KEPT} of={res}>
            {res ? <Grid colRef={colRef} columns={res.columns} rows={rows} sort={sort} onSort={onSort} edited={editedAll} editable={res.editable} onOpen={openCell} pretty={!!meta.config.table.AutoPrettyJSON}
              empty={<div className="sticky left-0 py-14 px-8 max-w-[46ch] text-ink-2 text-title leading-normal font-sans">
                <p className="m-0">{hasActive ? 'No rows match these filters.' : res.editable ? 'This table has no rows yet.' : 'This table has no rows.'}</p>
                <p className="mt-3 mb-0 flex gap-2">{hasActive ? <button onClick={() => change<FilterSet>(setFilters)({ Filters: [], Or: false })}>Clear the filters</button> : res.editable ? <button className="btn-primary" onClick={() => addRow()}>Add a row</button> : null}</p>
              </div>}
              selected={selected} onSelect={setSelected} marked={marked} onMark={res.editable && !stale ? mark : undefined} onSpace={() => setDetail(!detail)} onHeaderMenu={(col, x, y) => setHmenu({ col, x, y })}
              zebra={!!cfg(meta, 'table', 'alternatingRows', false)} spatial={spatial} colTips={colTips} onCellMenu={(x, y) => setCmenu({ x, y })} onAddRow={() => res.editable && !stale && addRow(null)} onAddColumn={addColumn}
              widths={pxWidths} onResize={onResize} focusCell={focusCell} onCursor={(col, r) => setCursor((c) => (c.col === col && JSON.stringify(c.range) === JSON.stringify(r) ? c : { col, range: r }))} onFind={gridFind} /> : <div className="flex-1" />}
            </Boundary>
            {marks.length > 0 && (
              <div className="relative flex-none border-t border-rule bg-panel flex flex-col max-h-[clamp(96px,var(--tray-h,182px),70%)] motion-safe:animate-rise" role="region" aria-label="Staged changes">
                {trayOpen && <Splitter pane="tray" edge="top" label="Resize staged changes" />}
                <div className="@container flex-none"><div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
                  {/* the count and the list's toggle are one item, the three actions the other: in a narrow pane the actions go to a line of their own, together */}
                  <div className="flex flex-auto items-center gap-2">
                  <strong className="flex-none flex items-center gap-2 font-semibold"><b className="inline-grid place-items-center min-w-5 h-5 px-1.5 rounded-[5px] bg-edit text-on-edit font-mono font-bold text-caption">{marks.length}</b>staged change{marks.length === 1 ? '' : 's'}</strong>
                  <span className="min-w-0 text-ink-2 truncate hidden @min-[850px]:block">{sending || plan ? '' : 'Nothing is sent until you choose Send changes.'}</span>
                  <button className="btn-ghost ml-auto" onClick={() => setTrayOpen(!trayOpen)} aria-expanded={trayOpen}>{trayOpen ? 'Hide list' : 'Show list'}</button>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5 ml-auto">
                    {sending ? <button disabled={sending.stopping} onClick={stop}>{sending.stopping ? 'Cancelling…' : 'Cancel'}</button> : <>
                    <button onClick={previewSql}>Preview SQL</button>
                    <button onClick={discard}>Discard all</button></>}
                    <button className="btn-primary" disabled={!!sending} onClick={commit}>{sending ? 'Sending…' : 'Send changes'}</button>
                  </div>
                </div>
                <div role="status">{sending?.slow && <div className="px-2.5 pb-1.5 text-ink-2">{WAITING}</div>}</div></div>
                {trayOpen && (
                  <div className="flex-1 min-h-0 overflow-auto font-mono text-small">
                    {marks.map((m) => (
                      <div className="flex items-center gap-2.5 min-h-[30px] py-0.5 pl-[38px] pr-2.5 border-t border-hair hover:bg-hover max-[760px]:pl-2.5" key={m.id}>
                        <span className="flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis" title={m.kind === 'insert' ? m.detail : m.kind === 'update' ? `${told(m.from)}\n→ ${told(m.to)}` : undefined}>
                          {m.kind === 'insert' && <><span className="text-new font-bold">+ </span>{clip(m.detail ?? '', 160)}</>}
                          {m.kind === 'delete' && <del className="text-del decoration-1">remove {m.where}</del>}
                          {m.kind === 'update' && <><span className="text-ink-2">{told(m.col)} on {m.where}:  </span><del className="text-del decoration-1">{told(m.from, 80)}</del> <ins className="text-edit no-underline">{told(m.to, 80)}</ins></>}
                        </span>
                        <button data-undo className="btn-ghost font-sans text-body" onClick={removes(() => { if (blocked()) return; record(); m.revert() })} aria-label={`Undo change to ${m.where}${m.col ? `, column ${m.col}` : ''}`}>Undo</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="@container flex-none"><div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-8 px-2.5 py-[3px] border-t border-rule text-small text-ink-2">
              <button className="btn-ghost btn-icon" disabled={first === 0} onClick={prevPage} aria-label="Previous page" title="Previous page"><Icon n="left" /></button>
              <span className="font-mono">{res && !res.cells.length ? <span className="text-ink font-semibold">No rows</span> : <span className="text-ink font-semibold">{from.toLocaleString()}–{to.toLocaleString()}</span>}{total && !(res && !res.cells.length) ? <> of <span className="text-ink font-semibold" title={total.exact ? 'Exact count' : 'Estimated from the table statistics'}>{total.exact ? '' : '≈'}{total.n.toLocaleString()}</span></> : ''}</span>
              <button className="btn-ghost btn-icon" disabled={!hasNext} onClick={nextPage} aria-label="Next page" title="Next page"><Icon n="right" /></button>
              {(total ? !total.exact : countQ.isError && !exact) && <button className="btn-ghost" onClick={() => setExact(true)} title="Run a COUNT(*) instead of the estimate">Count exactly</button>}
              {total && page > 0 && total.n > page && <span>Page {Math.floor(first / page) + 1}{total.exact ? ` of ${Math.max(1, Math.ceil(total.n / page)).toLocaleString()}` : ''}</span>}
              {limit > page && <span className="text-ink-3" title="Set by [general] row_limit in the config">capped at {page.toLocaleString()} per page by row_limit</span>}
              <span className="flex-1 min-w-0" />
              {res?.editable && !stale && !!res.cells.length && <span className="mr-3 hidden @min-[640px]:inline" title="Double-click a cell, or select it and press Enter, to change its value. Changes are staged until you send them.">Double-click a cell to edit it</span>}
              {res?.unordered && <span className="chip border-edit text-edit" title={res.unordered}>no fixed order</span>}
              {res?.pageSort && <span className="chip border-edit text-edit" title={res.pageSort}>only this page sorted</span>}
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
          <Boundary name="Row details" dialog onClose={() => setDetail(false)}>
          {detail && res && <RowDetail columns={res.columns} cells={selRow?.cells ?? []} geom={spatial ? rowGeom(selRow, (i) => show(editedAll[selRow!.key]?.[res.columns[i].name], selRow!.cells[i])) : undefined} edited={selRow ? editedAll[selRow.key] : undefined} rows={selRows.length} editable={!!res.editable && !stale && !!selRow && selRow.state !== 'deleted'}
            cursorCol={cc()} fieldQ={fieldQ} onFieldQ={setFieldQ} best={best} pretty={!!meta.config.table.AutoPrettyJSON} row={selRow ? selRow.key : null} onLost={(c) => notify(notKept(c))}
            onSet={(col, v) => { const x = overCell(selRow, col, v); selRows.forEach((r) => onEdit(r.key, col, x)) }} onOpen={(col) => selRow && openAt({ row: selRow.key, col, readOnly: !res.editable || selRow.state === 'deleted' })} onClose={() => setDetail(false)} />}
          </Boundary>
        </div>
      )}
      <Boundary name="The editor of this cell" note={KEPT} dialog onClose={() => setCell(null)}>
      {cell && res && (() => {
        const r = rows.find((x) => x.key === cell.row); const ci = res.columns.findIndex((c) => c.name === cell.col)
        const value = r && ci >= 0 ? show(editedAll[r.key]?.[cell.col], cell.whole ?? r.cells[ci]) : null
        return r && ci >= 0 ? <CellEditor key={`${cell.row}:${cell.col}:${!!cell.waiting}`} col={cell.col} readOnly={cell.readOnly || cell.waiting || isCut(value)} note={cell.waiting ? 'The rows are being read again. The cell can be edited when they are there.' : res.editable ? computedNote(res.columns[ci]) : undefined} value={value}
          imagePreview={cfg<boolean>(meta, 'table', 'imagePreview', true) !== false} geom={spatial ? geomText(r, ci, value) : undefined}
          onDone={(v, move) => { opening.current++; setCell(null); if (v !== undefined) onEdit(cell.row, cell.col, v); if (move) nextCell(cell, move) }} /> : null
      })()}
      </Boundary>
      <Boundary name="This view" note={KEPT} of={view}>
      {docsQ.isError && (view === 'json' || view === 'tree') && <div className="p-3 text-del" role="alert">{cancelled(docsQ.error) ? <>The load was cancelled. <button className="btn-ghost" onClick={() => docsQ.refetch()}>Load again</button></> : docsQ.error.message}</div>}
      {docsQ.isFetching && <div className="p-3 text-ink-2" role="status">Reading the documents…</div>}
      {view === 'json' && <JsonView docs={docs} />}
      {view === 'tree' && <Tree docs={docs} />}
      {view === 'ddl' && <Ddl sid={sid} refQ={refQ} nonce={nonce} />}
      {view === 'structure' && obj.Kind === 'table' && designer && <StructureEditor sid={sid} caps={info.caps} obj={obj} notify={notify} onPlan={toolPlan} columns={cols.data ?? (cols.isSuccess ? NO_COLUMNS : undefined)} total={total} section={section} selected={structCol} onSelect={setStructCol} nonce={nonce} note={structNote} ctl={structCtl} onDirty={setStructDirty} onSql={onSql} />}
      {view === 'structure' && !(obj.Kind === 'table' && designer) && <Structure sid={sid} refQ={refQ} caps={info.caps} columns={cols.data ?? []} section={section} obj={obj} total={total} notify={notify} onPlan={toolPlan} selected={structCol} onSelect={setStructCol} onEdit={(c) => setColForm(c)} onSql={onSql} />}
      </Boundary>
      <Boundary name="This dialog" note={KEPT} dialog onClose={() => { setColForm(null); setPlan(null); setDlg(''); setToSet(null); setHmenu(null); setCmenu(null) }}>
      {colForm && <ColumnDialog sid={sid} obj={obj} col={colForm} onPlan={toolPlan} onClose={() => setColForm(null)} />}
      {plan && <PlanDialog sid={sid} plan={plan} staged={planOwn} onClose={() => setPlan(null)} before={planOwn ? undefined : guard} onApplied={() => applied(planOwn)} onFailed={(e) => failed(e, planOwn)} />}
      {dlg === 'export' && <ExportDialog sid={sid} dialect={info.caps.Dialect} notify={notify} onClose={() => setDlg('')} source={{ mode: 'table', ref: obj, filters: expFilters ?? filters, sort, columns: hidden.length ? visible : [], limit: expFilters ? 0 : limit, offset: expFilters ? 0 : offset, at: expFilters ? undefined : beside }} />}
      {dlg === 'import' && <ImportDialog sid={sid} table={obj} notify={notify} onClose={() => setDlg('')} before={guard} onDone={(agreed) => { if (agreed) dropPending(); setNonce((n) => n + 1) }} />}
      {hmenu && <ItemMenu x={hmenu.x} y={hmenu.y} label={`Column ${hmenu.col}`} onClose={() => setHmenu(null)} items={menuItems(listOf(meta.menus, 'header'), {}).filter((it) => it.action !== 'show_all_columns' || hidden.length > 0)} onPick={(it) => colAct(it.action, hmenu.col)} />}
      {cmenu && <ItemMenu x={cmenu.x} y={cmenu.y} label="Cell menu" onClose={() => setCmenu(null)} items={menuItems(listOf(meta.menus, 'grid'), { editable: !!res?.editable && !stale, caps: info.caps })} onPick={(it) => { const f = keyActions[it.action]; if (f) f(); else notify(`${it.label}: not available here`) }} />}
      {toSet && res && <SetValueDialog sid={sid} schema={obj.Schema} dialect={info.caps.Dialect} onClose={() => setToSet(null)}
        // the cursor's column when a row has the cursor; for rows that were only marked, the first column that is not the key
        col={(selected ? res.columns[cc()] : res.columns.find((c) => !c.pk && !c.computed) ?? res.columns[0]).name} columns={res.columns.filter((c) => !c.computed).map((c) => c.name)} rows={toSet.length}
        onPick={(v, c) => pickNow.current(v, c)} />}
      {dlg === 'bulk' && res && <BulkUpdateDialog sid={sid} obj={obj} filters={filters} columns={colNames} first={res.columns.find((c) => !c.pk)?.name} onPlan={toolPlan} onClose={() => setDlg('')} />}
      {dlg === 'sort' && <SortDialog columns={colNames} sort={sort} onClose={() => setDlg('')} onApply={(v) => { setDlg(''); change<Sort[]>(setSortChosen)(v) }} />}
      {dlg === 'page' && <PageDialog limit={limit} offset={first} onClose={() => setDlg('')} onApply={async (l, o) => { setDlg(''); if (await guard()) { dropPending(); setLimit(l); setOffset(o) } }} />}
      {dlg === 'copyas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyRows(f) }} />}
      {dlg === 'cellsas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyCellsAs(f) }} />}
      </Boundary>
    </div>
  )
}

// ColumnsMenu picks the columns to show. It is a popover in the shared Layer, so it closes on an outside click and Escape like every menu.
type ColumnsProps = { all: string[]; hidden: string[]; onChange: (h: string[]) => void }
function ColumnsMenu({ ref, ...p }: ColumnsProps & { ref?: React.Ref<{ toggle: () => void }> }) {
  const { all, hidden } = p
  const [open, setOpen] = useState<CSSProperties | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const toggle = () => { const r = btn.current?.getBoundingClientRect(); setOpen((o) => (o || !r ? null : place(r, { width: 256, height: 380 }))) }
  useImperativeHandle(ref, () => ({ toggle }))
  return (
    <>
      <button ref={btn} aria-haspopup="dialog" aria-expanded={!!open} title="Choose the columns to show" onClick={toggle}>Columns{hidden.length && all.length ? <span className="font-mono text-caption text-accent-ink"> {all.length - hidden.length}/{all.length}</span> : ''}</button>
      {open && <Layer onClose={() => setOpen(null)}><ColumnsPanel {...p} style={open} /></Layer>}
    </>
  )
}

// The panel has the focus while it is open, and gives it back to where it was opened from: the button, or the grid when a key opened it.
function ColumnsPanel({ all, hidden, onChange, style }: ColumnsProps & { style: CSSProperties }) {
  const [q, setQ] = useState('')
  useReturnFocus()
  const box = useKeepFocus<HTMLDivElement>(false) // Show all and Hide all grey themselves out
  const shown = q ? all.filter((c) => c.toLowerCase().includes(q.toLowerCase())) : all
  return (
      <div ref={box} tabIndex={-1} className={`${MENU} w-64 p-2 flex flex-col gap-1.5 focus:outline-none`} style={style} role="dialog" aria-label="Columns to show" onKeyDown={panelKeys}>
        {all.length > 8 ? <label className="flex flex-none items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input autoFocus className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" placeholder="Find a column" aria-label="Find a column" value={q} onChange={(e) => setQ(e.target.value)} /></label> : null}
        <div className="flex gap-1"><button className="btn-ghost" onClick={() => onChange([])} disabled={!hidden.length}>Show all</button><button className="btn-ghost" onClick={() => onChange(all.slice(1))} disabled={all.length < 2} title="Keep only the first column">Hide all</button></div>
        <div className="max-h-[300px] overflow-auto overscroll-contain">
          {shown.map((c, i) => (
            <label key={c} className="flex items-center gap-2 h-[26px] px-1.5 rounded-sm font-mono text-small hover:bg-soft-2 cursor-pointer"><input type="checkbox" autoFocus={i === 0 && all.length <= 8} checked={!hidden.includes(c)} disabled={!hidden.includes(c) && all.length - hidden.length <= 1} onChange={(e) => onChange(e.target.checked ? hidden.filter((h) => h !== c) : [...hidden, c])} /><span className="truncate">{c}</span></label>
          ))}
          {!shown.length && <div className="px-1.5 py-1 text-ink-2">No column matches.</div>}
        </div>
        <div className="text-caption text-ink-3 px-1.5">Hidden columns stay hidden next time you open this table.</div>
      </div>
  )
}

function Structure({ sid, refQ, caps, columns, section, obj, total, notify, onPlan, selected, onSelect, onEdit, onSql }: { sid: string; onSql?: (sql: string) => void; refQ: string; caps: SessionInfo['caps']; columns: Column[]; section: string; obj: ObjRef; total?: { n: number; exact: boolean }; notify: (m: string) => void; onPlan: (p: Plan) => void; selected: string; onSelect: (n: string) => void; onEdit: (c: Column) => void }) {
  const get = (what: string, on: boolean) => useQuery({ queryKey: ['obj', sid, what, refQ], queryFn: ({ signal }) => api<any[]>('GET', `/sessions/${sid}/object/${what}${refQ}`, undefined, signal), enabled: on, gcTime: 0 })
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
  const q = useQuery({ queryKey: ['ddl', sid, refQ, nonce], queryFn: ({ signal }) => api<{ text: string }>('GET', `/sessions/${sid}/object/ddl${refQ}`, undefined, signal), gcTime: 0 })
  return <pre className={`flex-1 overflow-auto m-0 px-5 py-[18px] text-small leading-[1.6] whitespace-pre-wrap ${q.error ? 'text-del' : ''}`} data-ctx="structure">{q.error ? q.error.message : q.data ? <Sql sid={sid} text={q.data.text} /> : 'Loading…'}</pre>
}
