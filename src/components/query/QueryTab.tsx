import { JsonView } from '../grid/JsonView'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import CodeMirror from '@uiw/react-codemirror'
import { MySQL, PostgreSQL, StandardSQL } from '@codemirror/lang-sql'
import { EditorSelection, EditorState, Prec } from '@codemirror/state'
import { LanguageSupport, indentUnit, foldEffect, foldedRanges, unfoldEffect } from '@codemirror/language'
import { EditorView as View, crosshairCursor, highlightWhitespace, keymap, rectangularSelection, type EditorView } from '@codemirror/view'
import { SearchQuery, findNext, findPrevious, getSearchQuery, openSearchPanel, selectNextOccurrence, selectSelectionMatches, setSearchQuery } from '@codemirror/search'
import { autocompletion, closeCompletion } from '@codemirror/autocomplete'
import { selectAll, toggleBlockComment, toggleComment } from '@codemirror/commands'
import { api, ApiError, beacon, download, encPath, findObjects, postQuery, qs, saveBlob, stream, troubled, type Column, type DbObject, type ExecItem, type Gate, type Meta, type Plan, type ResultData, type SavedRef, type SessionInfo, type Sort, type Val } from '../../utils/api'
import { BUILDER_KEYS, contextOf } from '../../utils/keys'
import { useFocusHome } from '../shell/Layer'
import { copiedColumn, copyText, formatRows, plainText, type CopyFormat } from '../../utils/copy'
import { ChartView } from '../parts'
import { useVim } from './useVim'
import { CopyAsDialog } from './CopyAsDialog'
import { ExportDialog } from '../tools/ExportDialog'
import { PARAM_FORMATS, VariablesDialog, type ParamTypes, type Params } from './VariablesDialog'
import { Dialog, GateFields, On, PlanDialog, ask, choose, confirm } from '../shell/Dialogs'
import { WAITING, useSend } from '../../hooks/useSend'
import { Icon } from '../shell/Icon'
import { Boundary } from '../shell/Boundary'
import { ACTIONS } from '../shell/ui'
import { Select, type SelectHandle } from '../shell/Select'
import { Grid, show, type GridRow, type Range } from '../grid/Grid'
import { useHeldResults } from '../grid/useHeldResults'
import { FindBar, newFind, type FindState } from '../grid/GridFind'
import { bestField, notKept, RowDetail } from '../grid/RowDetail'
import { SetValueDialog } from '../grid/SetValueDialog'
import { SortDialog } from '../grid/SortDialog'
import { runScope } from '../../utils/runscope'
import { cellsAs, columnText, columnIds, rectOf, rectSize } from '../../utils/selection'
import { listOf, menuItems } from '../../utils/contextmenu'
import { cfg } from '../../utils/config'
import { downHint, mayHaveSaved, READ_AGAIN, readAgain, savedOf, saveFailed, staleOf } from '../../utils/failure'
import { foldedIndexes, loadHashes, saveHashes, stmtHash } from '../../utils/folds'
import { sensitive } from '../../utils/workspaces'
import { ItemMenu } from '../grid/ItemMenu'
import { cellMatches, findNext as findCell, replaceIn } from '../../utils/gridfind'
import { addUnder, besideCell, deleteOrder, discardQuestion, dupVals, editedMap, emptyPend, inPlace, leftOver, lostSources, computedNote, newerValues, onNewRows, rowsMoved, pendCount, pendOf, planBody, rowAbove, rowNo, rowsAway, savedPart, setEdit, storedRow, toggleDelete, takeStep, selectedRows, rowsText, withNew, type Step, type Pend } from '../../utils/pending'
import { CellEditor, type CellTarget } from '../grid/CellEditor'
import { ExplainDialog } from './ExplainDialog'
import { atLimit } from '../../utils/cutlist'
import { OBJECTS, objectsChanged } from '../../utils/objects'
import { written } from '../../utils/written'
import { showing, whereIs, type Place } from '../../utils/showing'
import { keywordsFor, completionKeys, completionSource, openCompletion, preselect, type Env } from './Completion'
import { cmTheme } from './cmtheme'
import { addShown, copiedGeom, geomText, rowGeom } from '../../utils/geom'
import { held, kindOf, notUTF8, typedOver } from '../../utils/rawtext'
import { compareValues, normItem, pinIdOf, startsWith, stmtAt } from '../../utils/results'
import { Sql } from '../shell/Sql'
import { sqlBidi } from './bidi'

// parameter values are remembered per session, so running a statement again pre-fills the dialog
const savedVars: Record<string, Record<string, string>> = {}
const savedTypes: Record<string, ParamTypes> = {} // what was picked for them where the dialog asks
// by connection and by the text of a statement: the parameter format and the values, by the names it has alone, it last ran with. Explain starts from them
const savedRuns: Record<string, Record<string, { format: string; vals: Record<string, string> }>> = {}
const rememberRun = (sid: string, asked: Params, vals: Record<string, string>, format: string) => {
  for (const s of asked.statements ?? []) if (s.params.length) (savedRuns[sid] ??= {})[s.statement] = { format, vals: Object.fromEntries(s.params.map((n, i) => [format === 'question' ? String(i + 1) : n, vals[n] ?? ''])) }
}

type Pending = { body: Record<string, unknown>; gate: Gate; statements: string[]; label: string; error?: string; on?: Place } // on: where the tab's own connection is

// editor toggles are remembered for the browser, not per tab
const flag = (k: string) => { try { return localStorage.getItem(k) === '1' } catch { return false } }
const setFlag = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0') } catch { /* private mode */ } }

// the modifier of the run keys, by its name on this machine's keyboard (the symbols ⌘ and ⇧ are not in the mono face and came out too small to read)
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'

// the quiet buttons at the end of a toolbar, as tall as the filled ones beside them; the builder's tools use it too
export const QUIET = 'btn-ghost px-2.5! py-[3px]!'
// the editor's height until it is dragged: a statement of a few lines, and the rest of the window for its rows
const ED_H = 150
const RUN = 'inline-flex items-center gap-1.5'
// a quiet button in a bar of small text: beside the result tabs, over an editable result, in the footer
const SMALL = 'btn-ghost text-small px-2!'
const NO_EDIT = 'Not changed: this result cannot be edited any more'
const KEPT = 'Your SQL and your unsent changes are kept.'
// in a pane of two tabs side by side the toolbar takes two rows: what runs, and the tools (an open transaction, whose chip needs
// the room, gives each group a row). In a pane too narrow for the first row the groups dissolve, as at phone width
const TIGHT = { bar: '@max-[490px]:gap-x-1.5!', group: '@max-[490px]:contents', space: '@max-[490px]:hidden' }
// the one line under a result, as under a table
const FOOT = 'flex flex-none flex-wrap items-center gap-x-2 gap-y-1 min-h-8 px-2.5 border-t border-rule text-small text-ink-2'

// the text of a result tab: the statement on one line, without the comments in front of it (a chart directive or a
// note is not what tells two results apart)
const tabText = (stmt: string) => { const code = stmt.replace(/^(?:\s*(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/))+/, '').trim(); return (code || stmt).replace(/\s+/g, ' ') }

// built is the query builder's: its statement runs here in place of the editor's, and its controls stand where the editor does
export type Built = { sql: string; write: () => Promise<string>; above: ReactNode; tools: ReactNode }

// [editor] indent and indent_width: what Tab and a new line after a bracket write
const indents = (indent: string, width: number) => [indentUnit.of(indent === 'tabs' ? '\t' : ' '.repeat(width || 4)), EditorState.tabSize.of(width || 4)]

export function QueryTab({ built, onBuild, sid, info, meta, initial, initSecond, onSecond, notify, shown, autorun, fresh, tabKey, saved: savedTo, onText, onCancel, onDirty, onTx, onClose, onSaved, onSql }: { built?: Built; onBuild?: () => void; sid: string; info: SessionInfo; meta: Meta; initial: string; initSecond?: string; onSecond?: (t?: string) => void; tabKey: string; notify: (m: string) => void; shown?: boolean; autorun?: boolean; fresh?: boolean; saved?: SavedRef; onText?: (t: string) => void; onCancel?: () => void; onDirty?: (dirty: boolean, lost?: number) => void; onTx?: (open: boolean) => void; onClose?: () => void; onSaved?: (q?: SavedRef) => void; onSql?: (text: string) => void }) {
  const [vimOn, setVimOn] = useState(() => flag('manydb-vim'))
  const vim = useVim(vimOn, () => { setVimOn(false); notify('The Vim keys could not be loaded, so this editor works without them. Check that manydb is running and switch them on again, or reload the page.') })
  const vimWait = vimOn && !vim // what is typed before the keys are there would land in the text
  const [invis, setInvis] = useState(() => flag('manydb-invisibles'))
  const ed = meta.config.editor
  const [edH, setEdH] = useState(() => { try { return Math.max(80, Math.min(900, Number(localStorage.getItem('manydb-editor-h')) || ED_H)) } catch { return ED_H } })
  const shownH = (e: React.SyntheticEvent) => Math.min(edH, e.currentTarget.parentElement!.clientHeight) // a low window shows it smaller than it was set
  const dragH = (e: React.MouseEvent) => {
    e.preventDefault()
    const y0 = e.clientY, h0 = shownH(e)
    let h = h0
    const move = (m: MouseEvent) => { h = Math.max(80, Math.min(900, h0 + m.clientY - y0)); setEdH(h) }
    const off = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); dragOff.current = null }
    const up = () => { off(); try { localStorage.setItem('manydb-editor-h', String(h)) } catch { /* private mode */ } }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
    dragOff.current = off
  }
  const dragOff = useRef<(() => void) | null>(null) // a tab closed mid-drag takes its window listeners with it
  useEffect(() => () => dragOff.current?.(), [])
  const [wrap, setWrap] = useState(() => { try { const v = localStorage.getItem('manydb-wrap'); return v === null ? !!ed.Wrap : v === '1' } catch { return !!ed.Wrap } })
  const [text, setTextState] = useState(initial)
  const setText = (t: string) => { setTextState(t); onText?.(t) }
  const [showRes, setShowRes] = useState(true)
  // the message and the chart take the place of the rows, one at a time
  const [resView, setResView] = useState<'rows' | 'message' | 'chart'>('rows')
  const msgView = resView === 'message', chart = resView === 'chart'
  const setMsgView = (on: boolean) => setResView((v) => (on ? 'message' : v === 'message' ? 'rows' : v))
  const setChart = (on: boolean) => setResView((v) => (on ? 'chart' : v === 'chart' ? 'rows' : v))
  const uid = useId() // ties each result tab to the result panel for screen readers
  const [results, setResults] = useState<ExecItem[]>([])
  const resultNo = useRef(0) // the last ExecItem.n
  useHeldResults(sid, results.flatMap((r) => r.resultId ?? []))
  const [active, setActive] = useState(0)
  useEffect(() => { setMsgView(false); setChart(false); setJson(false) }, [active]) // the view toggles belong to one result: another tab starts on its rows
  // a run opens on the statement that failed, and next/previous result move by key: the strip scrolls to the active tab
  useEffect(() => { document.getElementById(`${uid}-tab-${active}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [active, results.length, uid])
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [limit, setLimit] = useState(0)
  const [gate, setGate] = useState<Pending | null>(null)
  const [password, setPassword] = useState('')
  const [json, setJson] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  // what is open on rows: of = the result (ExecItem.n), and the keys follow the rows when they are read again (takeRows)
  const [cell, setCell] = useState<(CellTarget & { of?: number; id: number }) | null>(null)
  const cellId = useRef(0)
  const openCell = (t: CellTarget) => setCell({ ...t, of: cur?.n, id: ++cellId.current })
  const [toSet, setToSet] = useState<{ of?: number; rows: string[]; col: number } | null>(null) // the rows and the column Set value was opened for
  const shownFor = useRef<{ row: string | null; id: number }>({ row: null, id: 0 }) // a number for the row the cursor is on: it stays when the row gets another key
  if (shownFor.current.row !== sel) shownFor.current = { row: sel, id: shownFor.current.id + 1 }
  const [detail, setDetail] = useState(false), [fieldQ, setFieldQ] = useState('') // the row details of the result, and their field search
  const [vars, setVars] = useState<{ asked: Params; body: Record<string, unknown>; format?: string; explain?: boolean; refused?: string; agreed?: boolean } | null>(null)
  const [dlg, setDlg] = useState<'' | 'export' | 'copyas' | 'cellsas' | 'sort'>('')
  const [cmenu, setCmenu] = useState<{ x: number; y: number } | null>(null) // the result cell menu
  const [hmenu, setHmenu] = useState<{ x: number; y: number; col: string } | null>(null) // the column header menu
  const [cursor, setCursor] = useState<{ col: number; range: Range | null }>({ col: 0, range: null })
  const [rsort, setRsort] = useState<Sort[]>([]) // client-side sort of the loaded rows
  const root = useRef<HTMLDivElement>(null)
  const noteFocus = useFocusHome(() => root.current?.querySelector<HTMLElement>('[data-ctx=results][tabindex]')) // the rows, or the chart in their place
  const savedAs = useRef(savedTo) // the saved query this tab writes to: [editor] auto_save_queries saves on every change. A shared one is read-only: it only gives the tab its name
  const savedName = () => (savedAs.current ? (savedAs.current.Folder ? savedAs.current.Folder + '/' : '') + savedAs.current.Name : '')
  const writable = () => !!savedAs.current && !savedAs.current.Shared
  const lastSaved = useRef(initial)
  const [syntax, setSyntaxState] = useState(() => { try { return localStorage.getItem('manydb-mongo-syntax') === 'command' ? 'command' : 'shell' } catch { return 'shell' } }) // Mongo: shell JavaScript or a command document
  const setSyntax = (v: string) => { setSyntaxState(v); try { localStorage.setItem('manydb-mongo-syntax', v) } catch { /* private mode */ } }
  const [slow, setSlow] = useState(false) // the query ran past [general] query_timeout_secs: keep waiting or cancel
  const [slowTick, setSlowTick] = useState(0)
  const timeoutSecs = Number(meta.config.general.QueryTimeoutSecs) || 0
  const [find, setFind] = useState<FindState | null>(null) // the results find / replace bar; null = closed
  const [focusCell, setFocusCell] = useState<{ row: string; col: number; n: number } | null>(null)
  const focusN = useRef(0)
  const goTo = (key: string, col = Math.max(0, Math.min(colRef.current, ids.length - 1))) => { setSel(key); setFocusCell({ row: key, col, n: ++focusN.current }) } // the grid shows the row and drops the shift-selected rectangle, as for an arrow key
  // pending changes of the editable results, by resultId (a re-run gets a new id). hist is the undo stack: the state before each change; undone is the redo stack.
  const [pends, setPends] = useState<Record<string, Pend>>({})
  const hist = useRef<Step[]>([]), undone = useRef<Step[]>([])
  const pendsNow = useRef(pends); pendsNow.current = pends
  const resultsNow = useRef(results); resultsNow.current = results
  const sent = useRef<{ item?: ExecItem; p: Pend }>({ p: emptyPend() }) // the changes the last plan was made from, and their result
  const nextId = useRef(1)
  const [plan, setPlan] = useState<Plan | null>(null)
  const { send: apply, stop: stopApply, hold, blocked, sending } = useSend(sid, notify)
  const pendingTotal = Object.values(pends).reduce((n, p) => n + pendCount(p), 0)
  useEffect(() => { onDirty?.(pendingTotal > 0, pendingTotal) }, [pendingTotal]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDirty?.(false), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [explain, setExplain] = useState<Record<string, unknown> | null>(null)
  const [pinId] = useState(() => pinIdOf(tabKey)) // kept when the connection is renamed: an open transaction is under this id
  const [pinned, setPinned] = useState(false) // this tab keeps one dedicated connection (BEGIN, SET and temp tables carry over)
  const pinnedRef = useRef(false); pinnedRef.current = pinned
  const [inTx, setInTx] = useState(false) // a transaction is open on the pinned connection (the server says, after each run)
  useEffect(() => { onTx?.(inTx) }, [inTx]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onTx?.(false), []) // eslint-disable-line react-hooks/exhaustive-deps
  // the statements that wrote: the open tabs of their tables read the rows again, in a transaction once it has ended
  const writes = useRef<string[]>([])
  const tellWrites = (d: { inTx?: boolean; wrote?: string[]; undone?: boolean }) => {
    if (d.undone) writes.current = []
    writes.current.push(...(d.wrote ?? []))
    if (d.inTx || !writes.current.length) return
    written({ sid, tables: null, texts: writes.current }); writes.current = []
  }
  // the server pins a tab whose run starts with BEGIN and releases that pin at COMMIT / ROLLBACK (session.autoPin)
  const txState = (d: { pinned?: boolean; inTx?: boolean; autoPinned?: boolean; objects?: boolean; wrote?: string[]; undone?: boolean }) => {
    if (d.objects) objectsChanged(qc, sid)
    tellWrites(d)
    if (d.pinned === undefined) return
    if (d.autoPinned && !pinnedRef.current) notify('This tab now keeps one connection until COMMIT or ROLLBACK')
    setPinned(!!d.pinned); setInTx(!!d.inTx)
  }
  // an error that may have ended the tab's open transaction (rolled back after 10 idle minutes, or by a save that failed) carries the tab's state
  const txLost = (e: unknown) => { if (e instanceof ApiError && e.body) txState(e.body) }
  useEffect(() => {
    const gone = () => { if (pinnedRef.current) beacon(`/sessions/${sid}/pin/${pinId}`) } // the server also sweeps pins idle for 10 minutes
    window.addEventListener('pagehide', gone)
    return () => { window.removeEventListener('pagehide', gone); if (pinnedRef.current) api('DELETE', `/sessions/${sid}/pin/${pinId}`).catch(() => {}) }
  }, [])
  // a cut result may stay open on the server for Load more (its cursor): closing the tab ends it. The server also ends one that is idle for a minute.
  const cursorsRef = useRef(false); cursorsRef.current = running || results.some((r) => r.cursor)
  useEffect(() => {
    const gone = () => { if (cursorsRef.current) beacon(`/sessions/${sid}/cursors/${pinId}`) }
    window.addEventListener('pagehide', gone)
    return () => { window.removeEventListener('pagehide', gone); gone() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const qc = useQueryClient()
  const colCache = useRef(new Map<string, Promise<string[]>>()), schemaCache = useRef(new Map<string, Promise<DbObject[]>>())
  useEffect(() => { // what the completion knows is of one database, and until a statement changes it
    const forget = () => { colCache.current.clear(); schemaCache.current.clear() }
    const h = (e: Event) => { if ((e as CustomEvent).detail.sid === sid) forget() }
    forget()
    window.addEventListener(OBJECTS, h)
    return () => window.removeEventListener(OBJECTS, h)
  }, [sid, info.database])
  const objs = useQuery({ queryKey: ['acobjects', sid, info.database, info.schema], queryFn: () => api<DbObject[]>('GET', `/sessions/${sid}/objects` + (info.schema ? `?schema=${encodeURIComponent(info.schema)}` : '')), gcTime: 0 })
  const saved = useQuery({ queryKey: ['acqueries'], queryFn: () => api<{ Name: string; SQL: string; Keywords: string[] | null }[]>('GET', '/queries'), gcTime: 0 })
  const colRef = useRef(0)
  const view = useRef<EditorView | null>(null) // the editor that has the focus
  // split_down: a second editor stacked under the first. shortcut: a reload brings its text back, auto_save_tabs does not; a run sends the focused editor's text
  const [second, setSecondState] = useState<string | null>(initSecond ?? null)
  const setSecond = (t: string | null) => { setSecondState(t); onSecond?.(t ?? undefined) }
  const views = useRef<(EditorView | null)[]>([null, null])
  const [pane, setPane] = useState(0)
  const [textPicked, setTextPicked] = useState(false) // text is selected: both run buttons run that, and say so
  // block_select: a rectangle grown from the cursor with the arrows (or Shift-Alt-arrows at any time)
  const [blockOn, setBlockOn] = useState(false)
  const blockOnRef = useRef(false); blockOnRef.current = blockOn
  const blk = useRef<{ a: { line: number; col: number }; h: { line: number; col: number }; head: number } | null>(null)
  const ctrl = useRef<AbortController | null>(null)

  // an editor of this tab begins with `-- sensitive`: what it runs is not written to the history
  const secret = () => views.current.some((v) => v && sensitive(v.state.doc.line(1).text)) || undefined
  // agreed: the user has said yes to losing the changes in the results, before a dialog sent the run back here
  const send = async (body: Record<string, unknown>, agreed = false) => {
    if (running || blocked()) return
    if (pendingTotal > 0 && !agreed && !(await confirm('Discard pending changes in the result tabs?', undefined, 'Discard'))) return
    let gone = false // they go when the new results take the place of the old ones: safe mode, a parameter to fill in or the server may still stop the run
    const over = () => { if (!gone) { gone = true; setPends({}); hist.current = []; undone.current = [] } }
    // like the terminal: with [editor] query_params off, variables the Variables dialog knows are sent unbound, so say how to bind them
    if (!ed.QueryParams && body.vars === undefined && Object.keys(savedVars[sid] ?? {}).some((k) => new RegExp(`:${k.replace(/\W/g, '')}\\b`).test(String(body.text ?? '')))) notify('Parameters are off: set [editor] query_params = true to bind :name on every run')
    const mine = ctrl.current = new AbortController()
    setRunning(true); setError(''); setGate(null)
    let refused = false // safe mode sent it back: the dialog opens again with what was typed
    const t0 = performance.now(), run = `${pinId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` // a cancelled run asks for its own answer, not for the next run's
    try {
      const keep = new Set(results.filter((r) => r.pinned || meta.config.editor.ResultMode === 'append').map((r) => r.n)) // append: earlier result tabs stay; a pinned one always does
      const put = (items: ExecItem[]) => { over(); setResults((all) => [...all.filter((x) => keep.has(x.n)), ...items]) } // the ones on the page now: their rows may have been read again since
      const req = { ...body, sensitive: secret(), run, limit, pin: pinned ? pinId : undefined, tab: pinId, syntax: info.caps.Editor === 'mongo' ? syntax : undefined }
      // a big result streams in, so the first rows show while the rest arrives; small ones keep the one-shot path
      let items: ExecItem[], ranOn: string | undefined = showing(sid)?.database
      const schema = showing(sid)?.schema // the server refuses the run when it is on another one
      if (limit < 0 || (limit || info.rowLimit || -1) > 1000) items = await runStream(req, mine.signal, put, keep.size, (db) => { ranOn = db })
      else { const r = await api<{ results: ExecItem[]; pinned?: boolean; inTx?: boolean; autoPinned?: boolean; objects?: boolean; database?: string }>('POST', `/sessions/${sid}/exec`, req, mine.signal); txState(r); items = r.results.map((x) => ({ ...normItem(x), n: ++resultNo.current })); ranOn = r.database }
      if (!pinnedRef.current) items = items.map((x) => ({ ...x, db: ranOn, schema }))
      const at = items.findIndex((x) => x.error)
      put(items); setJson(false); setChart(false); setFind(null); setFocusCell(null); setRsort([]); setSel(null); setActive(items.length ? keep.size + Math.max(0, at) : Math.max(0, keep.size - 1))
      if (!items.length) setError('Nothing ran. Type a statement first.')
    } catch (e) {
      txLost(e)
      refused = e instanceof ApiError && e.status === 409 && !!e.body.gate
      if (e instanceof DOMException && e.name === 'AbortError') {
        const said = `Cancelled after ${Math.round(performance.now() - t0)} ms.`
        setError(said)
        // the closed request brings no answer any more: ask what was saved before the cancel reached the server
        api<{ note: string }>('GET', `/sessions/${sid}/exec/late?run=${encodeURIComponent(run)}`).then((r) => { if (r.note) setError((now) => (now === said ? `${said} ${r.note}` : now)) }, () => {})
      }
      else if (e instanceof ApiError && e.status === 422 && e.body.params) {
        setVars({ asked: e.body as Params, body, agreed: true })
      } else if (e instanceof ApiError && refused) {
        setGate({ body, gate: e.body.gate, statements: e.body.statements ?? [], on: e.body.on, label: e.body.level ?? '', error: password ? e.message : undefined })
      } else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
      if (!refused) setPassword('') // the run it was typed for is over, however it ended: the next one asks again
    }
  }
  // Run and Cancel are disabled in turn, which drops the focus from the one that was pressed: when the run is over the editor takes it
  const ran = useRef(false)
  useEffect(() => {
    if (running) { ran.current = true; return }
    if (!ran.current) return
    ran.current = false
    const on = document.activeElement as HTMLButtonElement | null, v = view.current // a disabled button keeps the focus until the next frame
    if ((!on || on === document.body || on.disabled) && shown && v?.dom.checkVisibility()) v.focus()
  }, [running])
  // POST .../exec/stream: columns, then rows in batches, then done per statement. A cancel keeps the rows that arrived.
  const runStream = async (req: Record<string, unknown>, signal: AbortSignal, put: (items: ExecItem[]) => void, kept: number, ranOn: (db: string) => void) => {
    const items: ExecItem[] = []
    let last = 0
    const show = (force = false) => { if (force || performance.now() - last > 120) { last = performance.now(); put(items.map((x) => ({ ...x }))) } }
    try {
      await stream('POST', `/sessions/${sid}/exec/stream`, req, (ev, d) => {
        if (ev === 'columns') { items[d.i] = { n: ++resultNo.current, stmt: d.stmt, label: d.label || undefined, columns: d.columns ?? [], cells: [], affected: 0, hasRows: true, durationMs: 0, truncated: false, editable: false }; if (d.i === 0) { setActive(kept); setRsort([]); setSel(null) } show(true) }
        else if (ev === 'rows') { items[d.i].shown = addShown(items[d.i].shown, items[d.i].cells.length, d.shown); items[d.i].notText = addShown(items[d.i].notText, items[d.i].cells.length, d.notText); items[d.i].isText = addShown(items[d.i].isText, items[d.i].cells.length, d.isText); items[d.i].cells.push(...d.cells); show() }
        else if (ev === 'done') {
          const it = items[d.i] ?? { n: ++resultNo.current, stmt: d.stmt, columns: [], cells: [], affected: 0, hasRows: false, durationMs: 0, truncated: false, editable: false }
          items[d.i] = { ...it, label: d.label || it.label, error: d.error || undefined, affected: d.affected, message: d.message, noticeId: d.noticeId || undefined, durationMs: d.durationMs, truncated: d.truncated, hasRows: d.hasRows, docs: d.docs ?? undefined, editable: !!d.editable, table: d.table ?? undefined, resultId: d.resultId || undefined, cursor: d.cursor || undefined }
          show(true)
        } else if (ev === 'end') { txState(d); troubled(d); if (d.database) ranOn(d.database) }
      }, signal)
    } catch (e) { if (items.length) show(true); throw e } // refused before anything ran: the results stay
    return items
  }
  useEffect(() => {
    if (!running) return setSlow(false)
    if (!timeoutSecs) return
    const t = setTimeout(() => setSlow(true), timeoutSecs * 1000)
    return () => clearTimeout(t)
  }, [running, timeoutSecs, slowTick])
  const cancel = () => { if (running) { ctrl.current?.abort(); onCancel?.() } }
  const togglePin = async () => {
    if (pinned && inTx && !(await confirm('This tab has an open transaction. Release the connection and roll back?', 'Everything since BEGIN is rolled back. COMMIT first to keep it.', 'Roll back and release'))) return
    try {
      if (pinned) await api('DELETE', `/sessions/${sid}/pin/${pinId}`)
      else await api('POST', `/sessions/${sid}/pin/${pinId}`)
      setPinned(!pinned); setInTx(false); notify(pinned ? 'Connection released' : 'This tab now keeps one connection: BEGIN and SET carry over. Pin again to release it.')
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  useEffect(() => () => ctrl.current?.abort(), [])
  useEffect(() => { if (autorun) setTimeout(() => runRef.current(true)) }, []) // the assistant's Run: through the normal path, so safe mode applies

  // the body of a run: the selection, else the whole text (all) or the statement at the cursor. Run, the dialog for parameters and Explain all start here
  const scope = (v: EditorView, all: boolean): Record<string, unknown> => runScope(v.state.doc.toString(), v.state.selection.main, all)
  const closeList = () => { if (view.current) closeCompletion(view.current) } // the list belongs to the typing before; the terminal closes it at every action too
  const run = (all: boolean) => {
    closeList() // the focus stays in the editor, and the list would lie over the result and take its wheel
    if (built) return void built.write().then((t) => send({ text: t, vars: {} }), (e) => notify(e instanceof Error ? e.message : String(e))) // its values are final: a :name in one is not a parameter
    if (view.current) send(scope(view.current, all))
  }
  const runRef = useRef(run); runRef.current = run
  const closeGate = () => { setGate(null); setPassword('') } // a password typed for a run that was called off must not wait in the box for the next one
  useEffect(() => { if (built) setTextState(built.sql) }, [built?.sql]) // what Save query saves
  const limitBox = useRef<SelectHandle>(null)
  // Fold by statement: statement offsets come from the server's db.Split so indexes match the terminal's. The hidden part starts at the end of the statement's first line.
  // The server keeps the folded indexes ([]int, /api/state/folds); the client also keeps the FNV-1a hash of each folded statement's trimmed text (folds.ts),
  // so after an edit above, or when the tab opens again, the fold goes back on the same statement. Identical statements share a hash, like the terminal's.
  // shortcut: a gutter click is saved by the next edit or fold command, not at once.
  const stmtRanges = async (v: EditorView) => {
    const doc = v.state.doc
    return (await api<[number, number][]>('POST', '/split', { text: doc.toString(), dialect: info.caps.Dialect })).map(([a, b]) => ({ from: doc.lineAt(a).to, to: b, text: doc.sliceString(a, b) })) // one-line statements get an empty range (from >= to) to keep indexes aligned
  }
  const foldKeyQ = qs({ key: tabKey, session: sid })
  const saveFolds = (v: EditorView, rs: { from: number; to: number; text: string }[]) => {
    const idx: number[] = [], hashes: string[] = []
    rs.forEach((x, k) => foldedRanges(v.state).between(x.from, x.from, (a) => { if (a === x.from) { idx.push(k); hashes.push(stmtHash(x.text)) } }))
    saveHashes(tabKey, secret() ? [] : hashes)
    api('PUT', '/state/folds' + foldKeyQ, idx).catch(() => {})
  }
  const foldStatement = async () => {
    const v = view.current; if (!v) return
    const doc = v.state.doc, rs = await stmtRanges(v), head = v.state.selection.main.head
    if (!v.state.doc.eq(doc)) return
    const r = rs.find((x) => head >= v.state.doc.lineAt(x.from).from && head <= x.to)
    if (!r || r.from >= r.to) { notify('No multi-line statement here to fold'); return }
    const was = (() => { let f = false; foldedRanges(v.state).between(r.from, r.from, (a) => { f = a === r.from }); return f })()
    v.dispatch({ effects: (was ? unfoldEffect : foldEffect).of({ from: r.from, to: r.to }) })
    saveFolds(v, rs)
  }
  const restoreFolds = async (v: EditorView) => {
    try {
      const doc = v.state.doc, [idx, rs] = await Promise.all([api<number[]>('GET', '/state/folds' + foldKeyQ), stmtRanges(v)])
      if (!v.state.doc.eq(doc)) return // typed in already: the places are other ones
      const hashes = loadHashes(tabKey)
      const want = hashes ? foldedIndexes(hashes, rs.map((x) => x.text)) : idx
      const effects = want.flatMap((k) => rs[k] && rs[k].from < rs[k].to ? [foldEffect.of({ from: rs[k].from, to: rs[k].to })] : [])
      if (effects.length) v.dispatch({ effects })
      if (hashes && JSON.stringify(want) !== JSON.stringify(idx)) saveFolds(v, rs) // the statements moved: the server's indexes follow
    } catch { /* folds are a convenience */ }
  }
  const foldTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const syncFolds = () => { // after an edit: the folded statements may have moved, so the saved indexes are derived again from what is folded now
    clearTimeout(foldTimer.current)
    foldTimer.current = setTimeout(async () => {
      const v = views.current[0]
      if (!v || (!foldedRanges(v.state).size && !loadHashes(tabKey)?.length)) return
      try { const doc = v.state.doc, rs = await stmtRanges(v); if (v.state.doc.eq(doc)) saveFolds(v, rs) } catch { /* a convenience */ }
    }, 1200)
  }
  useEffect(() => () => clearTimeout(foldTimer.current), [])
  useEffect(() => {
    if (!shown) return
    // answered only while the focus is in an editable result grid (the editor keeps undo, add_row etc. otherwise)
    const resActs: Record<string, () => void> = { add_row: addRow, duplicate_rows: duplicate, delete_rows: delRows, commit, preview, discard, undo, redo, set_value: setValue }
    const acts: Record<string, () => void> = {
      run_current: () => run(false), run_all: () => run(true), cancel_query: cancel, explain: explainNow, pin_connection: () => (info.pinnable ? togglePin() : notify(`${info.driver} cannot pin a connection to a tab`)),
      toggle_results: () => setShowRes((v) => !v),
      wrap_lines: () => { setFlag('manydb-wrap', !wrap); setWrap(!wrap) },
      cleanup_variables: () => { delete savedVars[sid]; delete savedTypes[sid]; delete savedRuns[sid]; notify('Forgot the remembered variables') },
      toggle_comment: () => view.current && toggleComment(view.current), block_comment: () => view.current && toggleBlockComment(view.current),
      upper_case: () => mapSel((t) => t.toUpperCase()), lower_case: () => mapSel((t) => t.toLowerCase()),
      capitalize: () => mapSel((t) => t.toLowerCase().replace(/(^|[^\p{L}\p{N}_])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())),
      use_selection_find: useSelectionFind, jump_to_selection: () => { const v = view.current; if (v) { v.focus(); v.dispatch({ effects: View.scrollIntoView(v.state.selection.main.head, { y: 'center' }) }) } },
      complete: () => { if (view.current) { view.current.focus(); openCompletion(view.current) } },
      save_sql_as: saveSqlAs,
      add_to_queries: () => { if (text.trim()) void save() }, set_limit: () => limitBox.current?.open(),
      beautify: () => reformat('beautify'), uglify: () => reformat('uglify'), variables: askVars,
      find: () => { if (contextOf() === 'results' && cur?.hasRows) setFind((f) => f ?? newFind()); else findInEditor() }, find_replace: findInEditor,
      export: () => { if (cur?.hasRows && !cur.error) setDlg('export'); else notify('Run a query first, then export its result') },
      copy_rows: () => copyRows('Plain'), copy_rows_as: () => { if (cur?.hasRows) setDlg('copyas') }, copy_cells: copyCell,
      copy_cells_as: () => { if (cur?.hasRows) setDlg('cellsas') }, copy_column: () => copyColumn(), column_menu: () => { if (cur?.hasRows && !chart) headerAt(Math.min(colRef.current, cur.columns.length - 1)) },
      toggle_row_detail: () => { if (detail || (cur?.hasRows && !cur.error)) setDetail(!detail); else notify('Run a query first: the row details show a row of its result') },
      chart: () => { if (cur?.hasRows) setChart(!chart) }, load_more: loadMore, quick_look: quickLook,
      // select_next_occurrence ADDS a caret (CodeMirror keeps the earlier ranges; allowMultipleSelections is on in ext below), unlike the terminal's single jumping cursor
      select_next_occurrence: () => view.current && selectNextOccurrence(view.current), select_all_occurrences: () => view.current && selectSelectionMatches(view.current),
      select_word: selectWord, select_all: () => { const v = view.current; if (v) { v.focus(); selectAll(v) } },
      vim_mode: () => { setFlag('manydb-vim', !vimOn); setVimOn(!vimOn); notify(`Vim keys ${vimOn ? 'off' : 'on'}`) },
      fold: foldStatement,
      split_down: toggleSecond, block_select: toggleBlock,
      find_next: () => (contextOf() === 'results' && find ? stepRes(1) : stepFind(findNext)), find_prev: () => (contextOf() === 'results' && find ? stepRes(-1) : stepFind(findPrevious)),
      ...(second !== null ? { next_pane: () => focusPane(1 - pane), prev_pane: () => focusPane(1 - pane) } : {}),
      invisibles: () => { setFlag('manydb-invisibles', !invis); setInvis(!invis) },
    }
    const away = !cur?.hasRows || cur.error ? '' : msgView ? 'message' : json && cur.docs ? 'JSON' : chart ? 'chart' : ''
    const h = (e: Event) => { if (e.defaultPrevented) return; const a = (e as CustomEvent).detail.action
      closeList() // "complete" opens it again
      const on = a === 'toggle_row_detail' && !detail ? 'quick_look' : a // it shows a row, as quick look does
      const why = contextOf() === 'results' || /^copy_|^(column_menu|quick_look)$/.test(on) ? rowsAway(on, away, { message: 'Message', JSON: 'Rows', chart: 'Chart', '': '' }[away], pendCount(P)) : ''
      if (why) { e.preventDefault(); return notify(why) }
      const f = acts[a] ?? (canEdit && contextOf() === 'results' ? resActs[a] : undefined); if (f) { e.preventDefault(); f() } }
    // plugin output of type sql lands in the editor of the visible query tab
    const ins = (e: Event) => { const v = view.current; if (v) { e.preventDefault(); v.dispatch(v.state.replaceSelection((e as CustomEvent).detail.text)) } }
    // :w saves the query (asks for a name the first time), :q closes the tab unless the text changed since the last write, :q! and :wq as in vim
    const vx = async (e: Event) => {
      const n = (e as CustomEvent).detail.name as string
      if (n === 'w' || n === 'wq') { if (!(await writeQuery())) return }
      if (n === 'q' && text !== lastSaved.current) return notify('No write since the last change (add ! to override)')
      if (n === 'q' || n === 'q!' || n === 'wq') { if (onClose) onClose(); else window.dispatchEvent(new CustomEvent('manydb:global', { detail: { action: 'close_tab' } })) }
    }
    window.addEventListener('manydb:action', h)
    window.addEventListener('manydb:insert', ins)
    window.addEventListener('manydb:vim-ex', vx)
    return () => { window.removeEventListener('manydb:action', h); window.removeEventListener('manydb:insert', ins); window.removeEventListener('manydb:vim-ex', vx) }
  })

  const selectWord = () => { // alt+D: the word under each caret
    const v = view.current; if (!v) return
    v.focus()
    v.dispatch({ selection: EditorSelection.create(v.state.selection.ranges.map((r) => v.state.wordAt(r.head) ?? r), v.state.selection.mainIndex) })
  }
  const focusPane = (k: number) => { const v = views.current[k]; if (v) { view.current = v; setPane(k); v.focus() } }
  const toggleSecond = async () => {
    if (second?.trim() && !(await confirm('Close the lower editor?', 'Its text is dropped.', 'Close editor'))) return
    if (second === null) { setSecond(''); setTimeout(() => focusPane(1), 50) } else { setSecond(null); views.current[1] = null; view.current = views.current[0]; setPane(0); views.current[0]?.focus() }
  }
  const stepFind = (f: (v: EditorView) => boolean) => {
    const v = view.current; if (!v) return
    if (!getSearchQuery(v.state).search) { openSearchPanel(v); return notify('Type what to find first, then find next / find previous') }
    f(v)
  }
  const toggleBlock = () => { blk.current = null; setBlockOn(!blockOn); if (view.current) view.current.focus(); notify(blockOn ? 'Block selection off' : 'Block selection on: the arrows grow the rectangle, Esc leaves') }
  // blockStep moves the rectangle's moving corner by (dl lines, dc columns). shortcut: columns count characters, so tabs and wide characters shift the rectangle
  const blockStep = (dl: number, dc: number) => {
    const v = view.current; if (!v) return false
    const doc = v.state.doc, sel = v.state.selection.main
    if (!blk.current || blk.current.head !== sel.head) { const l = doc.lineAt(sel.head), c = sel.head - l.from; blk.current = { a: { line: l.number, col: c }, h: { line: l.number, col: c }, head: sel.head } }
    const b = blk.current
    b.h = { line: Math.max(1, Math.min(doc.lines, b.h.line + dl)), col: Math.max(0, b.h.col + dc) }
    const lo = Math.min(b.a.col, b.h.col), hi = Math.max(b.a.col, b.h.col), l0 = Math.min(b.a.line, b.h.line), l1 = Math.max(b.a.line, b.h.line)
    const ranges = []
    for (let n = l0; n <= l1; n++) { const L = doc.line(n); ranges.push(EditorSelection.range(L.from + Math.min(lo, L.length), L.from + Math.min(hi, L.length))) }
    const main = b.h.line - l0
    b.head = ranges[main].head
    v.dispatch({ selection: EditorSelection.create(ranges, main), scrollIntoView: true })
    return true
  }
  const mapSel = (f: (t: string) => string) => {
    const v = view.current; if (!v) return
    if (v.state.selection.main.empty) return notify('Select some text first')
    v.dispatch(v.state.changeByRange((r) => { const n = f(v.state.sliceDoc(r.from, r.to)); return { changes: { from: r.from, to: r.to, insert: n }, range: EditorSelection.range(r.from, r.from + n.length) } }))
  }
  const useSelectionFind = () => {
    const v = view.current; if (!v) return
    const t = v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)
    if (!t) return notify('Select some text first')
    v.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: t })) }); findNext(v)
  }
  const saveSqlAs = async () => {
    const name = await ask('Save SQL as', 'query.sql'); if (!name) return
    saveBlob(new Blob([lower ? second : text], { type: 'text/plain;charset=utf-8' }), /\.\w+$/.test(name) ? name : name + '.sql')
  }
  // beautify / uglify: the selection, else the statement under the cursor (trimmed), else the whole text, like the terminal's reformat
  const stmtTarget = async (v: EditorView) => {
    const sel = v.state.selection.main, doc = v.state.doc.toString()
    if (!sel.empty) return { from: sel.from, to: sel.to }
    const r = stmtAt(await api<[number, number][]>('POST', '/split', { text: doc, dialect: info.caps.Dialect }), sel.head)
    if (r) {
      const s = doc.slice(r[0], r[1]), from = r[0] + s.length - s.trimStart().length, to = from + s.trim().length
      if (to > from) return { from, to }
    }
    return { from: 0, to: v.state.doc.length }
  }
  const reformat = async (mode: 'beautify' | 'uglify') => {
    const v = view.current; if (!v) return
    if (info.caps.Editor !== 'sql') return notify('beautify works on SQL editors only') // JavaScript and Redis commands: another case or blank is another statement
    const doc = v.state.doc
    try {
      const { from, to } = await stmtTarget(v)
      const r = await api<{ text: string }>('POST', '/format', { text: v.state.sliceDoc(from, to), mode, dialect: info.caps.Dialect, session: sid, IndentType: ed.IndentType })
      if (!v.state.doc.eq(doc)) return notify('The text was changed meanwhile, so it was left as it is. Try once more') // the place of the answer is another one now
      v.dispatch({ changes: { from, to, insert: r.text } })
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  const lastRun = (asked?: Params) => savedRuns[sid]?.[asked?.statements?.[0]?.statement ?? '']
  const explainNow = async () => {
    const v = view.current; if (!v) return
    const body = scope(v, false)
    const last = savedRuns[sid] && lastRun(await paramsOf(body).catch(() => undefined)) // the server cuts the statement out of the text
    setExplain(last ? { ...body, paramFormat: last.format } : body)
  }
  const findInEditor = () => { if (view.current) { view.current.focus(); openSearchPanel(view.current) } }
  const paramsOf = async (body: Record<string, unknown>, format?: string) => api<Params>('POST', '/params', { text: body.text, current: body.current, offset: body.offset, dialect: info.caps.Dialect, session: sid, tab: pinId, paramFormat: format })
  const askVars = async () => {
    const v = view.current; if (!v) return
    const body = scope(v, ed.RunDefault === 'all') // what is asked for is what runs
    try {
      for (const format of new Set([String(ed.ParamFormat || 'colon'), ...PARAM_FORMATS.map(([f]) => f)])) { // the format of the settings first, else whichever finds some, as the terminal does
        const asked = await paramsOf(body, format)
        if (asked.params.length) return setVars({ asked, body, format })
      }
      notify(body.current ? 'No query parameters in the statement at the cursor' : 'No query parameters in the text')
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  // Load more (POST .../exec/page) reads on in the result's open cursor. Without one the server runs the statement
  // again with a larger limit. An editable result only ever gets rows below the ones it has, here and in the server's copy behind
  // resultId, so its pending changes, undo history and row numbers stay; any other result is answered whole (replace), because the second run
  // may come in another order.
  const loadingMore = useRef(false)
  const dropPend = (id: string) => { for (const st of [hist, undone]) st.current = st.current.filter((h) => h.id !== id); setPends((m) => ({ ...m, [id]: emptyPend() })) }
  // moreOf returns the result x with up to size more rows, or why there are none; replace: these are all rows anew, not the ones of x and more
  const moreOf = async (x: ExecItem, size: number, signal?: AbortSignal): Promise<{ next?: ExecItem; replace?: boolean; notes: string[] }> => {
    const p = await api<{ supported: boolean; reason?: string; notice?: string; replace?: boolean; result?: ExecItem; more?: boolean }>('POST', `/sessions/${sid}/exec/page`, { text: x.stmt, limit: size, offset: x.cells.length, cursor: x.cursor, resultId: x.resultId, schema: x.schema, sensitive: secret(), tab: pinId, pin: pinned ? pinId : undefined }, signal)
    if (!p.supported || !p.result) return { notes: [p.reason ?? 'Nothing more to load'] } // running the statement again would write
    const add = normItem(p.result), pageSize = x.pageSize ?? x.cells.length, notes = p.notice ? [p.notice] : []
    if (p.replace && !startsWith(add.cells, x.cells)) notes.splice(0, p.notice ? 1 : 0, 'The statement ran again and its rows came in another order, so the whole result was replaced') // in place of the notice, which says the first half
    return { replace: p.replace, notes, next: p.replace ? { ...add, label: x.label, pinned: x.pinned, db: x.db, schema: x.schema, pageSize } : { ...x, cells: [...x.cells, ...add.cells], shown: addShown(x.shown && { ...x.shown }, x.cells.length, add.shown), notText: addShown(x.notText && { ...x.notText }, x.cells.length, add.notText), isText: addShown(x.isText && { ...x.isText }, x.cells.length, add.isText), docs: x.docs && add.docs ? [...x.docs, ...add.docs] : x.docs, truncated: !!p.more, cursor: add.cursor, pageSize, durationMs: x.durationMs + add.durationMs } }
  }
  const loadMore = async () => {
    if (!cur?.truncated) return notify('Nothing more to load')
    if (loadingMore.current || blocked()) return // an answer without the server's copy replaces the result
    loadingMore.current = true
    try {
      const { next, replace, notes } = await moreOf(cur, cur.pageSize ?? cur.cells.length)
      // the rows tell the result this answer belongs to: a new run meanwhile, or the rows read again after a commit, must not get them
      if (!resultsNow.current.some((x) => x.cells === cur.cells)) return
      if (next && replace) return takeRows(cur.n, next, undefined, notes)
      if (notes.length) notify(notes.join('. '))
      if (next) setResults((all) => all.map((x) => (x.cells === cur.cells ? { ...next, pinned: x.pinned } : x)))
    } catch (e) { txLost(e); if (resultsNow.current.some((x) => x.cells === cur.cells)) notify(e instanceof ApiError && e.status === 409 ? 'This statement needs confirmation, so it cannot be re-run to load more' : e instanceof Error ? e.message : String(e)) } finally { loadingMore.current = false }
  }
  const copyRows = (f: CopyFormat) => {
    if (!cur?.hasRows) return
    if (!gridRows.length) return notify('Nothing to copy')
    const rows = (picked.length ? picked : gridRows.filter((r) => r.state !== 'new')).map(shownRow) // the selected rows, else all of them, in the order on screen
    copyText(formatRows(f, cur.columns, rows, meta.config.csv, info.caps.Dialect, cur.table?.name)).then(() => notify(`Copied ${rows.length} row${rows.length === 1 ? '' : 's'}`), (e) => notify(String(e)))
  }
  const shownRow = (r: GridRow) => cur!.columns.map((_, i) => heldVal(r, i, r.state === 'new' ? null : r.cells[i])) // with the staged values (an added row's cell not typed yet is NULL)
  const copyCell = () => {
    const row = cur?.hasRows ? gridRows.find((r) => r.key === sel) : undefined, range = cursor.range
    if (!row) return notify('Select a row first')
    if (range) { // the rectangle, tab separated, as in the table tab
      const text = plainText(gridRows.slice(range.r0, range.r1 + 1).map((r) => shownRow(r).slice(range.c0, range.c1 + 1)), cur!.columns.slice(range.c0, range.c1 + 1).map((c) => c.type), info.caps.Dialect)
      return copyText(text).then(() => notify(`Copied ${(range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1)} cells`), (e) => notify(String(e)))
    }
    copyText(plainText([[shownRow(row)[colRef.current] ?? null]])).then(() => notify('Copied the cell'), (e) => notify(String(e)))
  }

  // copy_cells_as / copy_column and the header menu for result grids
  const copyCellsAs = (f: CopyFormat) => {
    if (!cur?.hasRows) return
    const at = gridRows.findIndex((r) => r.key === sel)
    if (at < 0) return notify('Select a cell first')
    const rect = rectOf(cursor.range, at, Math.min(colRef.current, cur.columns.length - 1))
    copyText(cellsAs(f, rect, cur.columns, (r, c) => heldVal(gridRows[r], c), meta.config.csv, info.caps.Dialect, cur.table?.name)).then(() => notify(`Copied ${rectSize(rect)} cell${rectSize(rect) === 1 ? '' : 's'} as ${f}`), (e) => notify(String(e)))
  }
  const copyColumn = (name?: string) => {
    if (!cur?.hasRows) return
    if (!sortedRows.length) return notify('Nothing to copy')
    const ci = name ? ids.indexOf(name) : Math.min(colRef.current, cur.columns.length - 1)
    if (ci < 0) return
    copyText(columnText(sortedRows.length, ci, (r, c) => heldVal(sortedRows[r], c), cur.columns[ci].type, info.caps.Dialect)).then(() => notify(copiedColumn(sortedRows.length, ids[ci], cur.truncated ? 'the query returns more' : '')), (e) => notify(String(e)))
  }
  const colAct = (action: string, col: string) => {
    switch (action) {
      case 'sort_asc': return setRsort([{ Column: col, Desc: false }])
      case 'sort_desc': return setRsort([{ Column: col, Desc: true }])
      case 'sort_none': return setRsort((l) => l.filter((x) => x.Column !== col))
      case 'sort_columns': return setDlg('sort')
      case 'copy_name': return void copyText(cur?.columns[ids.indexOf(col)]?.name ?? col).then(() => notify('Copied the column name'), (e) => notify(String(e)))
      case 'copy_column': return copyColumn(col)
      case 'copy_definition': { const c = curCols[ids.indexOf(col)]; return void copyText(c ? `${c.name} ${c.type}${c.pk ? ' PRIMARY KEY' : ''}` : col).then(() => notify('Copied the column definition'), (e) => notify(String(e))) }
    }
    notify(`${action}: not available here`)
  }
  const headerAt = (col: number) => {
    const r = root.current?.querySelector<HTMLElement>(`[data-h="${col}"]`)?.getBoundingClientRect()
    if (cur?.columns[col]) setHmenu({ col: ids[col], x: r ? r.left : 40, y: r ? r.bottom : 120 })
  }
  const quickLook = () => {
    if (!cur?.hasRows || !gridRows.length) return notify('Nothing to look at: this result has no rows')
    const r = gridRows.find((x) => x.key === sel); if (!r) return notify('Select a cell first')
    openCell({ row: r.key, col: ids[Math.min(colRef.current, ids.length - 1)], readOnly: true })
  }
  // result grid cell menu actions: the grid's keymap actions, answered here
  const cellActs = (): Record<string, () => void> => ({
    quick_look: quickLook,
    add_row: addRow, duplicate_rows: duplicate, delete_rows: delRows, set_value: setValue,
    copy_rows: () => copyRows('Plain'), copy_rows_as: () => setDlg('copyas'), copy_cells: copyCell, copy_cells_as: () => setDlg('cellsas'), copy_column: () => copyColumn(),
    chart: () => setChart(!chart), load_more: loadMore, pin: () => cur && setResults((all) => all.map((x, i) => (i === active ? { ...x, pinned: !x.pinned } : x))), export: () => (cur?.hasRows && !cur.error ? setDlg('export') : notify('Run a query first, then export its result')),
  })
  const nextCell = (from: CellTarget, move: 1 | -1) => { // Tab while editing: save and edit the neighbouring cell
    if (!cur) return
    const ri = gridRows.findIndex((r) => r.key === from.row), ci = ids.indexOf(from.col)
    if (ri < 0 || ci < 0) return
    const { r, c } = besideCell(cur.columns, ri, ci, move)
    const row = gridRows[r]
    if (!row) return
    goTo(row.key, c)
    openCell({ row: row.key, col: ids[c], readOnly: !canEdit || row.state === 'deleted' })
  }

  const exportAll = async () => {
    const list = results.flatMap((r, i) => (r.hasRows && !r.error ? [[r, i] as const] : []))
    let cut = 0
    for (const [r, i] of list) {
      try { const f = await download(`/sessions/${sid}/export`, { mode: 'query', format: 'csv', gzip: false, columns: [], text: r.stmt, limit, resultId: r.resultId, loaded: r.cells.length }); saveBlob(f.blob, `result-${i + 1}${f.cut ? `-first-${f.cut}-rows` : ''}.csv`); if (f.cut) cut++ } catch (e) { return notify(e instanceof Error ? e.message : String(e)) }
    }
    notify(`Exported ${list.length} result tab${list.length === 1 ? '' : 's'}${cut ? `. Only the loaded rows: ${cut} of ${list.length} queries return more` : ''}`)
  }
  // Save query asks for a name each time; :w writes to the name this tab already has (asking the first time); [editor] auto_save_queries keeps writing it on every change
  const writing = useRef<Promise<unknown>>(Promise.resolve()) // one write at a time: each says what the one before it left in the file
  const writeAs = (name: string, auto = false): Promise<boolean> => { const w = writing.current.then(() => writeNow(name, auto)); writing.current = w; return w }
  const writeNow = async (name: string, auto: boolean): Promise<boolean> => {
    const own = writable() && savedName() === name ? savedAs.current! : undefined
    if (auto && !own) return false // it stopped writing there while this one waited
    const stop = () => { savedAs.current = undefined; onSaved?.() }
    try {
      if (own) { // the update keeps the file's keywords
        const put = (was?: string) => api('PUT', '/queries/' + encPath(own.Path), { SQL: text, Was: was })
        try { await put(lastSaved.current) } catch (e) {
          if (!(e instanceof ApiError && e.body?.changed)) throw e
          if (!(await confirm(`The saved query ${name} has another text now. Overwrite it?`, 'It is not the text this tab opened or saved last: something else changed it. Overwriting it replaces that text with the text of this tab.', 'Overwrite'))) {
            if (autoSave) { stop(); notify(`This tab no longer writes to ${name}: use Save query to keep its text`) } // or the next change would ask again
            return false
          }
          await put()
        }
      } else { const q: SavedRef = await postQuery('/queries', { Name: name, SQL: text }); savedAs.current = { Path: q.Path, Name: q.Name, Folder: q.Folder }; onSaved?.(savedAs.current) }
      lastSaved.current = text; return true
    } catch (e) {
      if (own && e instanceof ApiError) { // the file was renamed, moved or deleted: say it once instead of after every change
        stop()
        notify(`Could not save to ${name}: ${e.message}. This tab no longer writes to it: use Save query to keep the text`)
      } else notify(String(e))
      return false
    }
  }
  // saving from the lower editor of a split stores its text, and leaves the query this tab writes to alone
  const lower = pane === 1 && second !== null
  const writeLower = (name: string) => postQuery('/queries', { Name: name, SQL: second }).then(() => true, (e) => { notify(String(e)); return false })
  const save = async () => {
    const name = await ask('Save query as', (!lower && savedName()) || undefined); if (!name) return false
    const ok = await (lower ? writeLower(name) : writeAs(name)); if (ok) notify('Saved to Queries')
    return ok
  }
  const writeQuery = async () => { if (lower || !writable()) return save(); const ok = await writeAs(savedName()); if (ok) notify('Saved to Queries'); return ok }
  const autoSave = !!cfg(meta, 'editor', 'autoSaveQueries', false)
  useEffect(() => {
    if (!autoSave || !writable() || text === lastSaved.current) return
    const t = setTimeout(() => { writeAs(savedName(), true) }, 1000)
    return () => clearTimeout(t)
  }, [text, autoSave]) // eslint-disable-line react-hooks/exhaustive-deps

  const dialect = info.caps.Dialect
  // Autocomplete: one source (Completion.ts) that ranks like the terminal's queryTab.complete. [editor] complete_tables / complete_functions /
  // complete_keywords / prefix_schema / add_space / uppercase_keywords shape the candidates, complete_key the accept keys, close_braces the brackets.
  const d = dialect === 'postgres' ? PostgreSQL : dialect === 'mysql' ? MySQL : StandardSQL
  const envRef = useRef<Env>(null as unknown as Env)
  envRef.current = {
    kind: info.caps.Editor === 'mongo' ? 'mongo' : info.caps.Editor === 'redis' ? 'redis' : 'sql',
    objects: objs.data ?? [], saved: saved.data ?? [], keywords: keywordsFor(info.caps.Editor, d.spec.keywords),
    opts: { tables: ed.CompleteTables !== false, functions: ed.CompleteFunctions !== false, keywords: ed.CompleteKeywords !== false, prefixSchema: !!ed.PrefixSchema, addSpace: !!ed.AddSpace, upper: !!ed.UppercaseKeywords },
    findKeys: atLimit(info.caps, objs.data) ? (text, signal) => findObjects(sid, '^' + text, 50, signal).then((f) => f.Objects, () => []) : undefined,
    colsOf: (schema, table) => {
      // a table of another schema (shop.customers c) is not in objs: ask for it by name
      const o = (objs.data ?? []).find((x) => x.Name.toLowerCase() === table && (!schema || x.Schema.toLowerCase() === schema) && ['table', 'view', 'matview'].includes(x.Kind)) ?? (schema ? { Schema: schema, Name: table, Kind: 'table' } : null)
      if (!o) return Promise.resolve([])
      const k = (o.Schema ?? '') + '.' + o.Name
      if (!colCache.current.has(k)) colCache.current.set(k, api<Column[]>('GET', `/sessions/${sid}/object/columns` + qs({ schema: o.Schema, name: o.Name, kind: o.Kind })).then((l) => l.map((c) => c.Name), () => { colCache.current.delete(k); return [] }))
      return colCache.current.get(k)!
    },
    schemaObjects: (schema) => { // schema.table for a schema other than the current one
      if (!schemaCache.current.has(schema)) schemaCache.current.set(schema, api<DbObject[]>('GET', `/sessions/${sid}/objects` + qs({ schema })).catch(() => []))
      return schemaCache.current.get(schema)!
    },
  }
  const completion = useMemo(() => {
    const src = completionSource(() => envRef.current)
    const completeKey = String(cfg(meta, 'editor', 'completeKey', 'enter_or_tab'))
    return [
      autocompletion({ defaultKeymap: false, selectOnOpen: preselect(completeKey), activateOnTyping: cfg<boolean>(meta, 'editor', 'autocomplete', true) !== false }),
      completionKeys(completeKey),
      // closeOnBlur skips a completion still loading (async objects), which then opened over Run's result or a dialog;
      // closeCompletion also drops the pending query. A click into the popup itself keeps it.
      View.domEventHandlers({ blur: (e, v) => { if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('.cm-tooltip-autocomplete'))) closeCompletion(v); return false } }),
      info.caps.Editor === 'sql' ? new LanguageSupport(d.language, [d.language.data.of({ autocomplete: src })]) : EditorState.languageData.of(() => [{ autocomplete: src }]),
    ]
  }, [d, info.caps.Editor, meta])
  // the extension list is memoised: a new array makes the editor reconfigure itself, which on every keystroke is what made typing lag
  const blockStepRef = useRef(blockStep); blockStepRef.current = blockStep
  const ext = useMemo(() => [
    ...(vim ? [Prec.high(vim.vim())] : []),
    EditorState.allowMultipleSelections.of(true), // select_next_occurrence adds carets
    ...(invis ? [highlightWhitespace()] : []),
    Prec.highest(keymap.of([
      { key: 'Mod-Enter', run: () => { runRef.current(false); return true } },
      { key: 'Mod-Shift-Enter', run: () => { runRef.current(true); return true } },
      { key: 'Shift-Alt-ArrowUp', run: () => blockStepRef.current(-1, 0) }, { key: 'Shift-Alt-ArrowDown', run: () => blockStepRef.current(1, 0) },
      { key: 'Shift-Alt-ArrowLeft', run: () => blockStepRef.current(0, -1) }, { key: 'Shift-Alt-ArrowRight', run: () => blockStepRef.current(0, 1) },
      { key: 'ArrowUp', run: () => blockOnRef.current && blockStepRef.current(-1, 0) }, { key: 'ArrowDown', run: () => blockOnRef.current && blockStepRef.current(1, 0) },
      { key: 'ArrowLeft', run: () => blockOnRef.current && blockStepRef.current(0, -1) }, { key: 'ArrowRight', run: () => blockOnRef.current && blockStepRef.current(0, 1) },
      { key: 'Escape', run: (v) => { if (!blockOnRef.current) return false; setBlockOn(false); blk.current = null; v.dispatch({ selection: EditorSelection.cursor(v.state.selection.main.head) }); return true } },
    ])),
    rectangularSelection(), crosshairCursor(), // Alt-drag with the mouse
    ...(wrap ? [View.lineWrapping] : []),
    ...indents(cfg(meta, 'editor', 'indent', 'spaces'), Number(cfg(meta, 'editor', 'indentWidth', 4))),
    sqlBidi,
    completion,
    View.updateListener.of((u) => {
      if ((u.selectionSet || u.docChanged || u.focusChanged) && (u.view.hasFocus || u.view === view.current)) {
        const s = u.state.selection.main
        setTextPicked(!s.empty && !!u.state.sliceDoc(s.from, s.to).trim())
      }
    }),
  ], [vim, invis, wrap, completion, meta]) // eslint-disable-line react-hooks/exhaustive-deps
  const setup = useMemo(() => ({ lineNumbers: true, foldGutter: true, autocompletion: false, closeBrackets: cfg<boolean>(meta, 'editor', 'closeBraces', true) !== false, highlightActiveLine: cfg<boolean>(meta, 'editor', 'highlightCurrent', true) !== false, highlightActiveLineGutter: cfg<boolean>(meta, 'editor', 'highlightCurrent', true) !== false }), [meta])
  // a result of the database before a switch stays to read: an edit or the next rows would come from the table of the same name here
  const cur = useMemo(() => {
    const r = results[active]
    return r?.db !== undefined && !pinned && r.db !== info.database ? { ...r, editable: false, truncated: false, cursor: undefined } : r
  }, [results, active, pinned, info.database])
  // ---- editable results: a single-table SELECT with its whole primary key. Edits go through POST .../plan like a table tab's.
  const canEdit = !!(cur?.editable && cur.resultId && !cur.error && cur.hasRows && !running)
  const rid = cur?.resultId ?? ''
  const P: Pend = pendOf(pends, rid)
  const ids = useMemo(() => columnIds((cur?.columns ?? []).map((c) => c.name)), [cur?.columns])
  const curCols = useMemo(() => (cur?.columns ?? []).map((c, i) => ({ ...c, id: ids[i], pk: cur!.table ? cur!.table.pk.includes(c.name) : c.pk })), [cur?.columns, cur?.table]) // eslint-disable-line react-hooks/exhaustive-deps
  const edited = useMemo(() => editedMap(P), [pends, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRsort([]); setSel(null) }, [active]) // a sort and a selected row belong to one result; a run that ends on the same tab drops them itself (send, runStream)
  // header menu sort: the loaded rows are sorted here (NULL first, numbers by value, whatever the column is declared as); keys stay 'r<original index>', so pending changes keep their rows
  const sortedRows = useMemo((): GridRow[] => {
    if (!cur) return []
    const rows = (cur.cells ?? []).map((cells, i): GridRow => ({ key: 'r' + i, cells, state: P.deletes.has('r' + i) ? 'deleted' : 'clean', geom: cur.shown?.[i], notText: cur.notText?.[i], isText: cur.isText?.[i] }))
    if (!rsort.length) return rows
    const idx = rsort.map((x) => ({ i: ids.indexOf(x.Column), desc: x.Desc })).filter((x) => x.i >= 0)
    return rows.sort((a, b) => {
      for (let k = 0; k < idx.length; k++) {
        const d = compareValues(a.cells[idx[k].i], b.cells[idx[k].i])
        if (d) return idx[k].desc ? -d : d
      }
      return 0
    })
  }, [cur?.cells, cur?.cells?.length, cur?.columns, rsort, P.deletes]) // eslint-disable-line react-hooks/exhaustive-deps
  // the same array from render to render while nothing changed: the grid keeps what it worked out for it (a cursor key
  // re-renders this tab, and a copy of 100,000 rows per key is felt)
  const spatial = cfg<boolean>(meta, 'table', 'decodeSpatial', true) !== false // geometries show as text
  const gridRows: GridRow[] = useMemo(() => !cur ? [] : withNew(sortedRows, P.inserts, (n) => ({ key: 'n' + n.id, cells: cur.columns.map(() => ''), state: 'new', geom: cur.shown && n.from ? copiedGeom(cur.columns, n.vals, { cells: cur.cells[rowNo(n.from)] ?? [], geom: cur.shown[rowNo(n.from)] }) : undefined })), [sortedRows, P.inserts.length ? P.inserts : null, cur?.columns]) // eslint-disable-line react-hooks/exhaustive-deps
  const onSortCol = (col: string, additive: boolean) => setRsort((cur0) => {
    const c = cur0.find((x) => x.Column === col), rest = additive ? cur0.filter((x) => x.Column !== col) : []
    return !c ? [...rest, { Column: col, Desc: false }] : c.Desc ? rest : [...rest, { Column: col, Desc: true }]
  })
  const record = () => { hist.current.push({ id: rid, p: pendOf(pendsNow.current, rid) }); undone.current = undone.current.filter((h) => h.id !== rid) } // a new change ends the redo chain
  const change = (f: (p: Pend) => Pend) => { record(); setPends((m) => ({ ...m, [rid]: f(m[rid] ?? emptyPend()) })) }
  const onEditCell = (key: string, col: string, v: Val) => change((p) => setEdit(p, key, col, overCell(gridRows.find((r) => r.key === key), col, v)))
  // over a text that is not UTF-8, hex digits are the bytes of a text
  const overCell = (r: GridRow | undefined, col: string, v: Val) => { const ci = cur?.columns.findIndex((c) => c.name === col) ?? -1; return r && ci >= 0 ? typedOver(heldVal(r, ci), v) : v }
  const addRow = (under = sel) => { if (!canEdit) return; const id = nextId.current++; change((p) => ({ ...p, inserts: addUnder(p.inserts, [{ id, vals: {} }], under) })); goTo('n' + id) }
  // the row actions cover the shift-selected rows, else the cursor row; each is one undo step
  const selRow = gridRows.find((r) => r.key === sel)
  const picked = selectedRows(gridRows, cursor.range, sel), live = picked.filter((r) => r.state !== 'deleted')
  const keepRows = picked.length > 0 && !live.length
  const duplicate = async () => {
    if (!canEdit || !picked.length) return notify('Select a row first')
    // columns the statement did not select: the rows are read with them first, or the copy would lack their values and nobody would see it
    const loaded = picked.filter((r) => r.state !== 'new'), whole = new Map<string, { vals: Record<string, Val>; like?: string }>(), more = new Set<string>()
    if (cur?.table?.rest && loaded.length) {
      try {
        const full = await api<ResultData>('POST', `/sessions/${sid}/results/${rid}/whole`, { rows: loaded.map((r) => rowNo(r.key)) }), rest = full.columns.map((c) => ({ ...c, auto: c.auto || curCols.some((s) => s.name === c.name) })) // auto: not taken from here
        loaded.forEach((r, i) => { const vals = dupVals(rest, full.cells[i], undefined, show, full.docs?.[i], (c) => kindOf(info.caps.Dialect, { cells: full.cells[i], notText: full.notText?.[i], isText: full.isText?.[i] }, c)); Object.keys(vals).forEach((n) => more.add(n)); whole.set(r.key, { vals, like: full.docs?.[i] }) })
      } catch (e) { txLost(e); return notify(`Not duplicated: ${e instanceof Error ? e.message : String(e)}`) }
      if (!resultsNow.current.some((r) => r.resultId === rid)) return notify('Not duplicated: the rows were read again meanwhile. Try once more') // or another statement was run
    }
    const add = picked.map((r) => {
      const w = whole.get(r.key), { like, from } = r.state === 'new' ? P.inserts.find((n) => 'n' + n.id === r.key)! : { like: w?.like ?? cur?.docs?.[rowNo(r.key)], from: r.key }
      return { id: nextId.current++, like, from, vals: r.state === 'new' ? { ...edited[r.key] } : { ...dupVals(curCols, r.cells, edited[r.key], show, like, (c) => kindOf(info.caps.Dialect, r, c)), ...w?.vals } }
    })
    change((p) => ({ ...p, inserts: addUnder(p.inserts, add, picked[picked.length - 1].key) })); goTo('n' + add[0].id)
    if (more.size) notify(`Duplicated with ${[...more].join(', ')}, which the result does not show`)
  }
  const delRows = () => {
    if (!canEdit || !picked.length) return notify('Select a row first')
    if (picked.some((r) => r.state !== 'clean') && blocked()) return // a new row, or a mark that is taken back, may be on its way
    change((p) => toggleDelete(p, ...picked.map((r) => r.key))); if (sel?.[0] === 'n') setSel(null)
  }
  const setValue = () => { if (!canEdit || !live.length) return notify('Select a row first'); const made = computedNote(cur?.columns[Math.min(colRef.current, ids.length - 1)]); if (made) return notify(made); setToSet({ of: cur?.n, rows: live.map((r) => r.key), col: Math.min(colRef.current, ids.length - 1) }) }
  const step = (from: Step[], to: Step[], none: string) => { if (blocked()) return; const p = takeStep(from, to, rid, P); if (!p) return notify(none); const above = rowAbove(gridRows, sel, p); if (above) goTo(above); setPends((m) => ({ ...m, [rid]: p })) }
  const undo = () => step(hist.current, undone.current, 'Nothing to undo')
  const redo = () => step(undone.current, hist.current, 'Nothing to redo')
  const discard = async () => { if (blocked()) return; const q = discardQuestion(pendCount(P)); if (!q || (await confirm(q, undefined, 'Discard'))) dropPend(rid) }
  const makePlan = async (): Promise<Plan | null> => {
    const item = cur!
    const p = inPlace(P, gridRows)
    sent.current = { item, p }
    try { return await api<Plan>('POST', `/sessions/${sid}/plan`, planBody(rid, curCols, item.cells, p)) } catch (e) { txLost(e); if (readAgain(e)) { notify(READ_AGAIN); if (!reads.current.has(item.n!)) void refresh(item, 0) } else if (staleOf(e)) void offer(e); else notify(e instanceof Error ? e.message : String(e)); return null }
  }
  // offer: as in the table tab (DataTab)
  const offer = async (e: unknown) => {
    const st = staleOf(e)!, { item, p: all } = sent.current, id = item?.resultId ?? '', part = savedPart(all, [st.change - 1], deleteOrder(all))
    const mine = Object.keys(part.edits).length ? 'change' : part.deletes.size ? 'delete' : ''
    const does = await choose('Nothing was saved', `${st.message}.\n\nReload the rows to compare: your changes stay marked on top of the new values.`, 'Reload, keep my changes', mine && `Drop my ${mine} of this row`)
    if (!does || !item) return
    if (does === 'alt') { const { p } = leftOver(part, pendsNow.current[id] ?? emptyPend()); setPends((m) => ({ ...m, [id]: p })) }
    compare.current = item.n
    void refresh(item, 0)
  }
  const compare = useRef<number | undefined>(undefined) // the result that is read again for offer: takeRows says what is new in it
  // after a commit the statement runs again for the fresh rows (and a fresh resultId); the other result tabs stay
  // reads: the ones on their way, by result. One that is asked for again, or whose result a new run has replaced, is called off: its answer is not wanted any more
  const reads = useRef(new Map<number, AbortController>())
  useEffect(() => { for (const [n, c] of reads.current) if (!results.some((x) => x.n === n)) c.abort() }, [results])
  useEffect(() => () => reads.current.forEach((c) => c.abort()), [])
  const refresh = async (item: ExecItem, added: number, saved?: Pend) => {
    const n = item.n!, mine = new AbortController()
    reads.current.get(n)?.abort(); reads.current.set(n, mine)
    const want = Math.max(item.cells.length + added, 1) // the new rows on top of what was loaded
    const moved = !!item.table?.named && item.schema !== undefined && item.schema !== info.schema // a bare name is another table now
    try {
      const r = await api<{ results: ExecItem[] }>('POST', `/sessions/${sid}/exec`, { text: moved ? item.table!.named : item.stmt, limit: want, vars: {}, sensitive: secret(), tab: pinId, pin: pinned ? pinId : undefined }, mine.signal)
      if (!r.results[0] || r.results[0].error) return notify(r.results[0]?.error ?? 'Could not reload the result')
      let next: ExecItem = { ...normItem(r.results[0]), pageSize: item.pageSize, db: item.db, schema: item.schema }
      while (next.truncated && next.cells.length < want) { // the server caps one run at the row limit: load the rest of a grown result
        const more = (await moreOf(next, want - next.cells.length, mine.signal)).next
        if (!more || more.cells.length <= next.cells.length) break
        next = more
      }
      if (!mine.signal.aborted) takeRows(n, next, saved && { of: item.resultId, p: saved })
    } catch (e) { if (mine.signal.aborted) return; txLost(e); notify(e instanceof Error ? e.message : String(e)) } finally { if (reads.current.get(n) === mine) reads.current.delete(n) }
  }
  // takeRows puts next, all rows of result n read anew, in the place of the ones on the page. A row is its primary key, never its place: the
  // staged changes, the open cell, the rows of Set value and the cursor go to where their row is now, and what was on a row that is gone is
  // dropped with a message. saved: what was stored between the two reads, by the row numbers of the result of.
  const takeRows = (n: number | undefined, next: ExecItem, saved?: { of?: string; p: Pend }, notes: string[] = []) => {
    const here = resultsNow.current.find((x) => x.n === n)
    if (!here) return
    const old = here.resultId ?? '', late = pendsNow.current[old], was = saved?.of === here.resultId ? saved?.p : undefined, said = [...notes]
    if (pendCount(late) && (next.table?.schema !== here.table?.schema || next.table?.name !== here.table?.name)) return notify('The statement reads another table now, so your changes were not moved to its rows')
    if (pendCount(late)) { // edited while the changes were on their way, or the server dropped the rows they were made on
      const { p, lost, uncopied } = onNewRows(late, here.columns, here.cells, next.cells, was)
      dropPend(old)
      if (next.resultId) setPends((m) => ({ ...m, [next.resultId!]: p }))
      if (lost || !next.resultId) said.push('Changes to rows that moved or are gone were dropped')
      if (uncopied) said.push(lostSources(uncopied))
      if (compare.current === n) {
        const from = rowsMoved(here.columns, here.cells, next.cells), old = new Map(here.cells.map((c, i) => [from('r' + i), c]))
        said.push(newerValues(p, here.columns, (k) => old.get(k), (k) => next.cells[rowNo(k)]) || 'Reloaded. Your changes are still to be sent')
      }
    }
    if (curNow.current?.n === n) {
      const move = rowsMoved(here.columns, here.cells, next.cells, was), same = !was && startsWith(next.cells, here.cells)
      const to = (k: string) => (k[0] === 'n' ? k : move(k) ?? (same ? k : undefined))
      const mine = was?.inserts.find((x) => 'n' + x.id === shownFor.current.row), row = mine ? storedRow(mine, here.columns, next.cells) : -1
      const at = row < 0 && mine ? mine.under : shownFor.current.row, now = row < 0 ? (at && to(at)) ?? null : 'r' + row // a new row that was sent: where it is now, or the one it stood under
      if (now) shownFor.current.row = now
      if (mine && now) goTo(now); else setSel(now)
      setCell((c) => c && { ...c, row: to(c.row) ?? '' }) // '': the effect below closes it
      const set = toSetNow.current
      if (set?.of === n) {
        const rows = set!.rows.flatMap((k) => to(k) ?? []), gone = set!.rows.length - rows.length
        setToSet({ ...set!, rows })
        if (gone && rows.length) said.push(`Set value: ${gone} of the ${set!.rows.length} rows ${gone === 1 ? 'is' : 'are'} not in the result any more`)
      }
      if (cursorNow.current.range) { // the grid drops the rectangle: what was opened for its cells would take others
        setCmenu(null)
        if (dlgNow.current === 'copyas' || dlgNow.current === 'cellsas') setDlg('')
        said.push('The rows were read again: select the cells once more')
      }
    }
    if (compare.current === n) compare.current = undefined
    if (said.length) notify(said.join('. '))
    setResults((all) => all.map((x) => (x.n === n ? { ...next, n, pinned: x.pinned } : x)))
  }
  const curNow = useRef(cur); curNow.current = cur
  const toSetNow = useRef(toSet); toSetNow.current = toSet
  const cursorNow = useRef(cursor); cursorNow.current = cursor
  const dlgNow = useRef(dlg); dlgNow.current = dlg
  useEffect(() => { setDlg(''); setCmenu(null); setHmenu(null) }, [cur?.n]) // opened for the result that was here
  const there = (of: number | undefined, keys: string[]) => of === cur?.n && gridRows.some((r) => keys.includes(r.key))
  useEffect(() => { if (cell && !there(cell.of, [cell.row])) { setCell(null); notify('The row of that cell is not in the result any more') } }, [cell, gridRows]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toSet && !there(toSet.of, toSet.rows)) { setToSet(null); notify('The rows for Set value are not in the result any more') } }, [toSet, gridRows]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickValue = (v: Val) => { // a file or a question can take a while: the rows are the ones of now
    if (!toSet) return
    if (!canEdit) { setToSet(null); return notify(NO_EDIT) }
    const c = cur!.columns[toSet.col].name, keys = new Set(toSet.rows)
    setToSet(null); change((p) => gridRows.reduce((q, r) => (keys.has(r.key) && r.state !== 'deleted' ? setEdit(q, r.key, c, overCell(r, c, v)) : q), p))
  }
  const pickNow = useRef(pickValue); pickNow.current = pickValue
  const applied = () => {
    const { item, p: was } = sent.current, id = item?.resultId ?? '', { p, late } = leftOver(was, pendsNow.current[id] ?? emptyPend())
    setPlan(null); dropPend(id)
    if (pendCount(p)) setPends((m) => ({ ...m, [id]: p })) // changed since: still to send
    notify(late ? 'Changes sent. A new row was changed while it was being sent: that change is not in it' : pendCount(p) ? 'Changes sent, except what you changed since' : 'Changes sent')
    tellWrites({ inTx, wrote: [item!.stmt] })
    refresh(item!, was.inserts.length, was)
  }
  // a commit that broke off half way: what it saved is not pending any more, the rest moves to the rows of the reloaded result
  const failed = (e: unknown) => {
    txLost(e)
    if (staleOf(e) && !mayHaveSaved(e)) { setPlan(null); return void offer(e) }
    if (mayHaveSaved(e)) tellWrites({ inTx, wrote: [sent.current.item!.stmt] })
    if (!savedOf(e).length) return
    const { item, p: all } = sent.current, id = item?.resultId ?? '', part = savedPart(all, savedOf(e), deleteOrder(all))
    const { p } = leftOver(part, pendsNow.current[id] ?? emptyPend())
    dropPend(id)
    setPends((m) => ({ ...m, [id]: p }))
    refresh(item!, part.inserts.length, part)
  }
  // Load more may bring all rows anew, and then the row numbers of a plan are not theirs any more
  const loading = () => { if (loadingMore.current) notify('More rows are still being loaded. Try again when they are there'); return loadingMore.current }
  const preview = async () => { if (blocked() || loading()) return; if (!canEdit || !pendCount(P)) return notify('No pending changes'); const p = await makePlan(); if (p) setPlan(p) }
  const commit = async () => {
    if (!canEdit || !pendCount(P)) return notify('No pending changes')
    if (loading()) return
    await hold(async () => {
      const p = await makePlan(); if (!p) return
      if (p.gate.confirm || p.gate.password) return setPlan(p)
      try { await apply(p.planId) } catch (e) { failed(e); return staleOf(e) && !mayHaveSaved(e) ? undefined : notify(saveFailed(e, p.statements)) }
      applied()
    })
  }
  // find / replace over the result's rows; replace edits through the pending changes, so it is offered only when the result is editable
  const cellVal = (r: GridRow, ci: number) => show(edited[r.key]?.[cur!.columns[ci].name], r.cells[ci])
  const heldVal = (r: GridRow, ci: number, server = r.cells[ci]) => held(edited[r.key]?.[cur!.columns[ci].name], server, kindOf(info.caps.Dialect, r, ci, server), show) // for a copy
  const stepRes = (dir: 1 | -1, f = find) => {
    if (!f || !cur) return
    if (!f.text) return notify('Type what to find')
    const at = Math.max(0, gridRows.findIndex((r) => r.key === sel))
    const hit = findCell((r, c) => cellVal(gridRows[r], c), gridRows.length, ids, f, { r: at, c: Math.min(colRef.current, ids.length - 1) }, dir)
    if (!hit) return notify(`"${f.text}" is not in the loaded rows`)
    goTo(gridRows[hit.r].key, hit.c)
  }
  const replaceCell = (r: GridRow, ci: number, f: FindState, into: Pend) => {
    if (r.state === 'deleted' || cur!.columns[ci].computed || notUTF8(heldVal(r, ci))) return null
    const v = cellVal(r, ci), out = v === null ? null : replaceIn(v, f, f.replace)
    return out === null ? null : setEdit(into, r.key, cur!.columns[ci].name, out)
  }
  const replaceOne = () => {
    const r = gridRows.find((x) => x.key === sel); if (!find || !canEdit || !r) return
    const ci = Math.min(colRef.current, ids.length - 1)
    const next = find.col === '' || find.col === ids[ci] ? replaceCell(r, ci, find, P) : null
    if (next) { record(); setPends((m) => ({ ...m, [rid]: next })) }
    stepRes(1)
  }
  const replaceAll = () => {
    if (!find || !canEdit) return
    let p = P, n = 0, skipped = 0, notText = 0
    const pk = cur?.table?.pk ?? []
    for (const r of gridRows) ids.forEach((c, ci) => {
      if (!(find.col === '' || find.col === c)) return
      if (find.col === '' && pk.includes(cur!.columns[ci].name)) { if (r.state !== 'deleted' && cellMatches(cellVal(r, ci), find)) skipped++; return } // Any column leaves primary keys alone
      if (r.state !== 'deleted' && !cur!.columns[ci].computed && notUTF8(heldVal(r, ci)) && cellMatches(cellVal(r, ci), find)) notText++
      const q = replaceCell(r, ci, find, p); if (q) { p = q; n++ }
    })
    if (n) { record(); setPends((m) => ({ ...m, [rid]: p })) }
    const left = [skipped && `${skipped} primary-key cell${skipped === 1 ? '' : 's'}`, notText && `${notText} text${notText === 1 ? ' that is' : 's that are'} not UTF-8`].filter(Boolean).join(' and ')
    const sk = left ? ` (skipped ${left})` : ''
    notify(n ? `Replaced in ${n} cell${n === 1 ? '' : 's'}${sk}` : left ? `Nothing replaced${sk}` : `"${find.text}" is not in the loaded rows`)
  }
  // RESULTS: the body under the result tabs (rows, JSON, message, error). The editable results grid mounts here in place of the read-only Grid.
  const resultsView = () => cur && (msgView && !cur.error ? <MessageView sid={sid} item={cur} notify={notify} /> : cur.error ? <div className="flex-1 min-h-30 overflow-auto" role="alert">{downHint(cur.error) && <p className="m-0 px-4 pt-3 text-body">{downHint(cur.error)}</p>}<pre className="m-0 px-4 py-3 text-small leading-relaxed max-w-[100ch] whitespace-pre-wrap text-del">{cur.error}</pre></div>
        : cur.hasRows ? (
          json && cur.docs ? <JsonView docs={cur.docs} /> : <>
            {find && <FindBar value={find} columns={ids} editable={canEdit} onChange={setFind} onStep={stepRes} onReplace={replaceOne} onReplaceAll={replaceAll} onClose={() => setFind(null)} />}
            {chart ? <div className="flex-1 min-h-30 flex flex-col outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--accent)]" data-ctx="results" tabIndex={0} role="group" aria-label="Chart"><ChartView sid={sid} notify={notify} stmt={cur.stmt} columns={cur.columns.map((c) => c.name)} cells={cur.cells} /></div>
              : <div key="rows" /* not the chart's element: it had the focus, which goes to the rows when it is gone */ className="flex-1 min-h-30 min-w-0 flex"><Grid colRef={colRef} ctx="results" onSpace={() => setDetail(!detail)} columns={curCols} rows={gridRows} edited={edited} editable={canEdit} selected={sel} onSelect={setSel} onOpen={openCell} of={cur.resultId} focusCell={focusCell}
                  sort={rsort} onSort={onSortCol} onHeaderMenu={(col, x, y) => setHmenu({ col, x, y })} onCellMenu={(x, y) => setCmenu({ x, y })} zebra={!!cfg(meta, 'table', 'alternatingRows', false)} spatial={spatial}
                  onCursor={(col, r) => setCursor((c) => (c.col === col && JSON.stringify(c.range) === JSON.stringify(r) ? c : { col, range: r }))} onAddRow={canEdit ? () => addRow(null) : undefined}
                  empty={<p className="sticky left-0 m-0 py-14 px-8 max-w-[46ch] text-ink-2 text-title leading-normal font-sans">The query returned no rows.</p>}
                  onFind={(d) => (d === 0 || !find ? setFind((f) => f ?? newFind()) : stepRes(d))} />
                <Boundary name="Row details" dialog onClose={() => setDetail(false)}>
                {detail && <RowDetail columns={curCols} cells={selRow?.cells ?? []} geom={spatial ? rowGeom(selRow, (i) => show(edited[selRow!.key]?.[curCols[i].name], selRow!.cells[i])) : undefined} edited={selRow ? edited[selRow.key] : undefined} row={selRow ? shownFor.current.id : null} onLost={(c) => notify(notKept(c))} rows={live.length} editable={canEdit && !!selRow && selRow.state !== 'deleted'}
                  cursorCol={Math.min(cursor.col, ids.length - 1)} fieldQ={fieldQ} onFieldQ={setFieldQ} best={bestField(curCols, fieldQ, meta.config.sidebar.Matching === 'contains')} pretty={!!meta.config.table.AutoPrettyJSON}
                  onSet={(col, to) => { const v = overCell(selRow, col, to); change((p) => live.reduce((q, r) => setEdit(q, r.key, col, overCell(r, col, v)), p)) }} onOpen={(col) => selRow && openCell({ row: selRow.key, col, readOnly: !canEdit || selRow.state === 'deleted' })} onClose={() => setDetail(false)} />}
                </Boundary></div>}
            <Boundary name="The editor of this cell" note={KEPT} dialog onClose={() => setCell(null)}>
            {cell && (() => {
              const r = gridRows.find((x) => x.key === cell.row), ci = ids.indexOf(cell.col), name = cur.columns[ci]?.name
              return r && ci >= 0 ? <CellEditor key={cell.id} col={name} readOnly={cell.readOnly || !canEdit || cur.columns[ci].computed} note={canEdit ? computedNote(cur.columns[ci]) : undefined} value={show(edited[r.key]?.[name], r.cells[ci])}
                imagePreview={cfg<boolean>(meta, 'table', 'imagePreview', true) !== false} geom={spatial ? geomText(r, ci, show(edited[r.key]?.[name], r.cells[ci])) : undefined}
                onDone={(v, move) => { setCell(null); if (v !== undefined) { if (canEdit) onEditCell(cell.row, name, v); else notify(NO_EDIT) } if (move && canEdit) nextCell(cell, move) }} /> : null
            })()}
            </Boundary>
            <div className={FOOT}><span className="font-mono"><span className="text-ink font-semibold">{cur.cells.length.toLocaleString()}</span> row{cur.cells.length === 1 ? '' : 's'} in <span className="text-ink font-semibold">{cur.durationMs.toLocaleString()}</span> ms</span>{cur.truncated && <span className="chip border-edit text-edit">stopped at the row limit</span>}{cur.truncated && <button className={SMALL} onClick={loadMore}>Load more</button>}<span className="flex-1" />{cur.editable && <span title="A single-table SELECT with its primary key: cells can be edited">editable</span>}</div>
          </>
        ) : <MessageView sid={sid} item={cur} notify={notify} />)

  const edPx = second === null ? edH : Math.max(100, Math.round(edH * 0.64)) // each of two stacked editors is lower
  // one filled button a view: while the result shown has unsent changes it is Send changes, and Run steps back
  const staged = canEdit && !chart && !msgView && pendCount(P) > 0
  const runAllLabel = textPicked ? 'Run selection' : 'Run all'
  const runTitle = (all: boolean) => `${textPicked ? 'Run the selection' : all ? 'Run all' : 'Run the current statement'} (Ctrl/Cmd+${all ? 'Shift+' : ''}Enter)`
  return (
    // in a low window (a page zoomed to 200%) the editor gives way first, down to 80px; the result keeps room for a few rows, and then the tab scrolls
    <div className="flex-1 min-h-0 flex flex-col overflow-x-hidden overflow-y-auto" ref={root}>
      <div className="@container flex-none">
      <div className={`toolbar bg-canvas ${TIGHT.bar}`} role="toolbar" aria-label="Query toolbar">
        {/* [editor] run_default decides what the primary button runs */}
        <div className={`tool-group ${TIGHT.group}`}>
        {built ? <button className={`${RUN} ${staged ? '' : 'btn-primary'}`} disabled={running || !built.sql} onClick={() => run(true)} title="Run the query (Ctrl/Cmd+Enter)"><Icon n="play" />Run</button> : <>
        <button className={`${RUN} ${staged ? '' : 'btn-primary'}`} disabled={running} onClick={() => run(ed.RunDefault === 'all')} title={runTitle(ed.RunDefault === 'all')}><Icon n="play" />{ed.RunDefault === 'all' ? runAllLabel : 'Run'}</button>
        <button disabled={running} onClick={() => run(ed.RunDefault !== 'all')} title={runTitle(ed.RunDefault !== 'all')}>{ed.RunDefault === 'all' ? 'Run current' : runAllLabel}</button></>}
        <button disabled={!running} onClick={cancel}>Cancel</button>
        </div>
        <div className={`tool-group ${TIGHT.group}`}>
        {info.caps.Editor === 'mongo' && <Select look="bar" className="px-2.5" title="What the editor holds" aria-label="Mongo syntax" value={syntax} onChange={setSyntax} options={[{ value: 'shell', label: 'Shell JavaScript' }, { value: 'command', label: 'Command document' }]} />}
        {info.caps.Editor === 'sql' && !info.refused?.explain && !built && <button onClick={explainNow} title="Explain the statement at the cursor (or the selection) as a tree">Explain</button>}
        {info.pinnable && <button className={pinned ? 'btn-on' : ''} aria-pressed={pinned} onClick={togglePin} title="Keep one connection for this tab, so BEGIN, SET and temp tables carry over">{pinned ? 'Pinned' : 'Pin'}</button>}
        {inTx && <span className="chip self-center" role="status" title="BEGIN without COMMIT or ROLLBACK yet: closing or unpinning the tab rolls it back">transaction open</span>}
        <Select ref={limitBox} look="bar" className="px-2.5" title={info.rowLimit > 0 ? `Row limit. ${info.rowLimit} is the most the settings allow` : 'Row limit'} aria-label="Row limit" value={String(limit)} onChange={(v) => setLimit(Number(v))}
          options={info.rowLimit > 0 // the server caps every run at [general] row_limit, so larger choices would not take effect
            ? [{ value: '0', label: `Limit ${info.rowLimit}` }, ...['100', '1000', '10000'].filter((n) => Number(n) < info.rowLimit)]
            : [{ value: '0', label: 'No limit' }, '100', '1000', '10000']} />
        </div>
        <span className={`flex-1 min-w-0 ${TIGHT.space}`} />
        {built ? built.tools : <div className={`tool-group ${TIGHT.group}`}>
        {info.caps.QueryBuilder && <button className={QUIET} onClick={onBuild} aria-label="Query builder" title="Query builder: pick tables, columns and filters without writing SQL">Builder</button>}
        {info.caps.Editor === 'sql' && <>
        <button className={QUIET} onClick={() => reformat('beautify')} title="Beautify SQL (the selection, else the statement at the cursor)">Beautify</button>
        <button className={QUIET} onClick={() => reformat('uglify')} title="Uglify SQL (the selection, else the statement at the cursor)">Uglify</button>
        </>}
        <button onClick={toggleSecond} className={`${QUIET} ${second !== null ? 'btn-on' : ''}`} aria-pressed={second !== null} title="Stack a second editor under this one">Split down</button>
        <button onClick={save} disabled={!text.trim()}>Save query</button>
        </div>}
      </div>
      </div>
      {built ? <div data-ctx="editor" data-offers={BUILDER_KEYS} onKeyDown={(e) => { if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || !e.currentTarget.contains(e.target as Node)) return; e.preventDefault(); setTimeout(() => runRef.current(true)) /* after the field has taken its text */ }}
        className={showRes && (results.length > 0 || running || error) ? 'h-1/2 flex-none border-b border-rule' : 'flex-1 min-h-0'}>{built.above}</div> : <div className="relative border-b border-rule shrink min-h-20" style={{ height: edPx + 1 }} data-ctx="editor" onFocusCapture={() => { if (views.current[0]) { view.current = views.current[0]; setPane(0) } }}>
        {/* over the editor, not in the toolbar: a chip there pushes the buttons into a second line */}
        {blockOn && <span className="absolute right-2 top-1 z-[3] px-2 border border-rule-2 rounded-sm bg-panel text-caption text-ink-2 pointer-events-none" role="status">Block selection</span>}
        <CodeMirror value={text} className="h-full" height="100%" theme={cmTheme} extensions={ext} onChange={(t) => { setText(t); syncFolds() }} onCreateEditor={(v) => { views.current[0] = v; view.current = v; restoreFolds(v); if (fresh && !matchMedia('(pointer: coarse)').matches) setTimeout(() => v.focus()) }} basicSetup={setup} readOnly={vimWait} />
        {second === null && <div role="separator" aria-orientation="horizontal" aria-label="Resize the editor" aria-valuenow={edH} aria-valuemin={80} aria-valuemax={900} tabIndex={0} title="Drag to resize the editor (or focus it and use the up and down arrows)"
          onKeyDown={(e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); e.stopPropagation(); const h = Math.max(80, Math.min(900, shownH(e) + (e.key === 'ArrowDown' ? 20 : -20))); setEdH(h); try { localStorage.setItem('manydb-editor-h', String(h)) } catch { /* private mode */ } }}
          className="absolute left-0 right-0 -bottom-[3px] h-[6px] z-[3] cursor-row-resize hover:bg-accent/40 active:bg-accent/60" onMouseDown={dragH} onDoubleClick={() => { setEdH(ED_H); try { localStorage.removeItem('manydb-editor-h') } catch { /* private mode */ } }} />}
      </div>}
      {second !== null && (
        <div className="border-b border-rule shrink min-h-20" style={{ height: edPx + 1 }} data-ctx="editor" onFocusCapture={() => { if (views.current[1]) { view.current = views.current[1]; setPane(1) } }}>
          <CodeMirror value={second} className="h-full" height="100%" theme={cmTheme} extensions={ext} onChange={setSecond} onCreateEditor={(v) => { views.current[1] = v }} basicSetup={setup} readOnly={vimWait} />
        </div>
      )}
      {showRes && (!built || results.length > 0 || running || error) && <>
      {/* the result tabs scroll on their own; the actions beside them never leave the row */}
      <div className={`@container border-b border-rule bg-panel text-small ${results.length ? '' : 'hidden'}`}>
      <div className="flex min-h-8 @max-[640px]:flex-col">
      <div role="tablist" aria-label="Results" className="flex flex-1 min-w-0 @max-[640px]:flex-none @max-[640px]:h-8 overflow-x-auto [scrollbar-width:none]">
        {results.map((r, i) => (
          <div key={i} role="tab" id={`${uid}-tab-${i}`} aria-controls={`${uid}-panel`} aria-selected={i === active} tabIndex={i === active ? 0 : -1} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActive(i) } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = (i + (e.key === 'ArrowRight' ? 1 : results.length - 1)) % results.length; setActive(n); (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus() } }} className={`flex items-center gap-2 pl-3 pr-3.5 font-mono cursor-pointer whitespace-nowrap border-r border-rule ${i === active ? 'text-ink bg-canvas shadow-[inset_0_-2px_0_var(--accent)]' : 'text-ink-2 hover:text-ink hover:bg-hover'}`} onClick={() => setActive(i)} title={r.stmt}>
            <span role="img" className={r.error ? 'text-del' : 'text-new'} aria-label={r.error ? 'failed' : 'ok'}><Icon n={r.error ? 'x' : 'check'} /></span>{pendCount(pends[r.resultId ?? '']) > 0 && <span className="text-edit" title="Pending changes">●</span>}{r.pinned && <span className="font-sans text-accent-ink text-caption" title="Pinned: stays when you run again">pin</span>}<span className="text-ink-2">{i + 1}</span><span className="max-w-[28ch] truncate">{r.label ?? <Sql sid={sid} text={tabText(r.stmt)} />}</span>
          </div>
        ))}
      </div>
      <div className={`flex flex-none flex-wrap items-center gap-0.5 px-1.5 ${results.length > 1 ? 'border-l' : ''} border-rule empty:hidden @max-[640px]:border-l-0 @max-[640px]:border-t @max-[640px]:py-1`}>
        {cur && <button className={`${SMALL} ${cur.pinned ? 'btn-on' : ''}`} aria-pressed={!!cur.pinned} title="A pinned result tab stays when you run again" onClick={() => setResults((all) => all.map((x, i) => (i === active ? { ...x, pinned: !x.pinned } : x)))}>{cur.pinned ? 'Unpin result' : 'Pin result'}</button>}
        {cur && !cur.error && <div className="flex flex-wrap items-center gap-0.5">
          {cur.docs?.length ? <button className={`${SMALL} ${json ? 'btn-on' : ''}`} aria-pressed={json} onClick={() => setJson(!json)}>{json ? 'Rows' : 'JSON'}</button> : null}
          <button className={`${SMALL} ${msgView ? 'btn-on' : ''}`} aria-pressed={msgView} onClick={() => setMsgView(!msgView)}>Message</button>
          {cur.hasRows && <button className={`${SMALL} ${chart ? 'btn-on' : ''}`} aria-pressed={chart} onClick={() => setChart(!chart)}>Chart</button>}
        </div>}
        {results.some((r) => r.hasRows && !r.error) && <button className={SMALL} onClick={exportAll} title="One CSV file per result tab">Export all tabs</button>}
      </div>
      </div>
      </div>
      {/* editing has a row of its own: beside the tabs it pushed Send changes out of the window */}
      {canEdit && !chart && !msgView && <div className="toolbar bg-canvas text-small px-1.5! py-1!" role="toolbar" aria-label="Edit the result" onFocusCapture={noteFocus}>
        <div className="tool-group">
          <button className={SMALL} onClick={() => addRow()}>Add row</button>
          <button className={SMALL} onClick={duplicate} disabled={!picked.length}>Duplicate {rowsText(picked.length)}</button>
          <button className={SMALL} onClick={delRows} disabled={!picked.length}>{keepRows ? 'Keep' : 'Delete'} {rowsText(picked.length)}</button>
          <button className={SMALL} onClick={setValue} disabled={!live.length}>Set value</button>
        </div>
        <div className="tool-group">
          <button className={SMALL} onClick={undo} disabled={!hist.current.some((h) => h.id === rid)}>Undo</button>
          <button className={SMALL} onClick={redo} disabled={!undone.current.some((h) => h.id === rid)}>Redo</button>
        </div>
        <span className="flex-1" />
        <div className="tool-group">
          {sending ? <>{sending.slow && <span className="text-ink-2 text-small" role="status">{WAITING}</span>}<button className={SMALL} disabled={sending.stopping} onClick={stopApply}>{sending.stopping ? 'Cancelling…' : 'Cancel'}</button></> : <>
          <button className={SMALL} onClick={preview} disabled={!pendCount(P)}>Preview SQL</button>
          <button className={SMALL} onClick={discard} disabled={!pendCount(P)}>Discard</button></>}
          <button className={pendCount(P) ? 'btn-primary text-small px-2! py-px!' : SMALL} onClick={commit} disabled={!pendCount(P) || !!sending}>{sending ? 'Sending…' : 'Send changes'}{pendCount(P) && !sending ? ` (${pendCount(P)} pending)` : ''}</button>
        </div>
      </div>}
      {error && <div className="px-3 py-2.5 text-body text-del border-b border-rule bg-[color-mix(in_srgb,var(--del)_8%,transparent)]" role="alert">{downHint(error) && <p className="m-0 mb-1 text-ink">{downHint(error)}</p>}{error}</div>}
      {!results.length && !running && !error && <div className="px-8 py-10 max-w-[90ch] leading-normal">
        <p className="m-0 text-title">Type a statement and run it. The results show here, one tab per statement.</p>
        <p className="mt-3 mb-0 flex flex-wrap gap-x-4 gap-y-1.5 text-body text-ink-2"><span><kbd>{MOD}</kbd> <kbd>Enter</kbd> run at the cursor</span><span><kbd>{MOD}</kbd> <kbd>Shift</kbd> <kbd>Enter</kbd> run all</span><span><kbd>Tab</kbd> complete</span></p>
      </div>}
      {running && <><div className="relative h-[2px] -mb-[2px] z-[4] overflow-hidden bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] after:absolute after:inset-0 after:w-[40%] after:bg-accent after:animate-slide motion-reduce:after:animate-none motion-reduce:after:w-full motion-reduce:after:opacity-60" role="progressbar" aria-label="Running" /><div className="p-2.5 text-body text-ink-2">Running…</div></>}
      {cur && <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${active}`} className="contents" onFocusCapture={noteFocus}><Boundary name="The result" note={KEPT} of={`${active} ${cur.resultId} ${json} ${chart} ${msgView}`}>{resultsView()}</Boundary></div>}
      </>}
      <Boundary name="This dialog" note={KEPT} dialog onClose={() => { setVars(null); setExplain(null); setDlg(''); setToSet(null); setPlan(null); setHmenu(null); setCmenu(null) }}>
      {vars && <VariablesDialog sid={sid} asked={vars.asked} verb={vars.explain ? 'Explain' : 'Run'} initTypes={savedTypes[sid] ?? {}} init={vars.explain ? { ...savedVars[sid], ...lastRun(vars.asked)?.vals } : savedVars[sid] ?? {}} format={vars.format ?? String(ed.ParamFormat || 'colon')} onClose={() => { if (vars.refused) notify(vars.refused); setVars(null) }}
        onFormat={(f) => paramsOf(vars.body, f)}
        onRun={(v, types, f, asked) => { savedVars[sid] = { ...savedVars[sid], ...v }; savedTypes[sid] = { ...savedTypes[sid], ...types }; rememberRun(sid, asked, v, f); const b = vars.body; setVars(null); const filled = { ...b, vars: v, varTypes: types, paramFormat: f }; if (vars.explain) setExplain(filled); else send(filled, vars.agreed) }} />}
      {explain && <ExplainDialog sid={sid} body={explain} onParams={(e) => { setExplain(null); setVars({ asked: e.body, body: explain, format: explain.paramFormat as string | undefined, explain: true, refused: e.body.refused ? e.message : undefined }) }} onSql={onSql} notify={notify} onClose={() => setExplain(null)} />}
      {dlg === 'export' && cur && <ExportDialog sid={sid} dialect={info.caps.Dialect} notify={notify} onClose={() => setDlg('')} source={{ mode: 'query', text: cur.stmt, columns: [], limit, resultId: cur.resultId, loaded: cur.cells.length, cut: cur.truncated }} />}
      {toSet && toSet.of === cur?.n && cur?.table && <SetValueDialog sid={sid} schema={cur.table.schema} col={cur.columns[toSet.col].name} dialect={info.caps.Dialect} onClose={() => setToSet(null)} onPick={(v) => pickNow.current(v)} />}
      {plan && <PlanDialog sid={sid} plan={plan} staged onClose={() => setPlan(null)} onApplied={applied} onFailed={failed} />}
      {dlg === 'copyas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyRows(f) }} />}
      {dlg === 'cellsas' && <CopyAsDialog onClose={() => setDlg('')} onPick={(f) => { setDlg(''); copyCellsAs(f) }} />}
      {dlg === 'sort' && cur && <SortDialog columns={ids} sort={rsort} onClose={() => setDlg('')} onApply={(v) => { setDlg(''); setRsort(v) }} />}
      {hmenu && <ItemMenu x={hmenu.x} y={hmenu.y} label={`Column ${hmenu.col}`} onClose={() => setHmenu(null)} onPick={(it) => colAct(it.action, hmenu.col)}
        items={menuItems(listOf(meta.menus, 'header'), {}).map((it) => (it.action === 'filter_column' ? { ...it, disabled: true, why: 'Filters belong to table tabs: add a WHERE to the query' } : it.action === 'hide_column' || it.action === 'show_all_columns' ? { ...it, disabled: true, why: 'Hiding columns applies to table tabs: select fewer columns in the query' } : it))} />}
      {cmenu && <ItemMenu x={cmenu.x} y={cmenu.y} label="Result cell menu" onClose={() => setCmenu(null)} items={menuItems(listOf(meta.menus, 'result'), { editable: canEdit, caps: info.caps })}
        onPick={(it) => { const f = cellActs()[it.action]; if (f) f(); else notify(`${it.label}: not available here`) }} />}
      </Boundary>
      {slow && (
        <Dialog title={`The server is taking too long (over ${timeoutSecs}s)`} onClose={() => { setSlow(false); setSlowTick((n) => n + 1) }}>
          <div className="text-ink-2">The query is still running.</div>
          <div className={ACTIONS}>
            <button onClick={() => { setSlow(false); cancel() }}>Cancel the query</button>
            <button className="btn-primary" autoFocus onClick={() => { setSlow(false); setSlowTick((n) => n + 1) }}>Keep waiting</button>
          </div>
        </Dialog>
      )}
      {gate && (
        <Dialog title="Run these statements?" onClose={closeGate}>
          <form onSubmit={(e) => { e.preventDefault(); send({ ...gate.body, confirmed: true, password }, true) }}>
          <On sid={sid} text={gate.on && `On ${whereIs(sid, undefined, gate.on)}, the connection of this tab`} />
          <pre><Sql sid={sid} text={gate.statements.join('\n')} /></pre>
          <GateFields gate={gate.gate} label={gate.label} password={password} setPassword={setPassword} onEnter={() => send({ ...gate.body, confirmed: true, password }, true)} />
          {gate.error && <div className="text-del" style={{ marginTop: 8 }}>{gate.error}</div>}
          <div className={ACTIONS}>
            <button type="button" onClick={closeGate}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={gate.gate.password && !password}>Run</button>
          </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}


// The Message view: the command tag or row count, the server notices (PostgreSQL RAISE NOTICE) and the time; it can be saved as text.
function MessageView({ sid, item, notify }: { sid: string; item: ExecItem; notify: (m: string) => void }) {
  const q = useQuery({ queryKey: ['notices', sid, item.noticeId], queryFn: () => api<{ message: string; notices: { severity: string; message: string }[] }>('GET', `/sessions/${sid}/notices/${item.noticeId}`), enabled: !!item.noticeId, gcTime: 0 })
  const head = q.data?.message || (item.message && !item.noticeId ? item.message : item.hasRows ? `${item.cells.length} rows` : `${item.affected} rows affected`)
  const text = [head, ...(q.data?.notices ?? []).map((n) => `${n.severity}: ${n.message}`), `${item.durationMs} ms`].join('\n')
  return (
    <div className="flex-1 min-h-38 flex flex-col">
      <pre className="flex-1 min-h-0 overflow-auto m-0 px-4 py-3 text-small leading-relaxed whitespace-pre-wrap" data-ctx="results">{text}</pre>
      <div className={FOOT}><button className={SMALL} onClick={() => saveBlob(new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }), 'message.txt')}>Save as text</button><button className={SMALL} onClick={() => copyText(text).then(() => notify('Copied the message'), (e) => notify(String(e)))}>Copy</button></div>
    </div>
  )
}
