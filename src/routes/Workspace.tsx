import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { saver } from '../utils/draft'
import { named, onPlace, show, showing, type Place } from '../utils/showing'
import { api, ApiError, cancelInflight, clip, download, encPath, inflightCount, openWindow, signOut, postQuery, qs, RAN, recentKey, sameRef, saveBlob, statementRuns, switchSchema, type Connection, type FilterSet, type Meta, type ObjRef, type Plan, type SavedRef, type SessionInfo } from '../utils/api'
import { DataTab } from '../components/grid/DataTab'
import { Dialog, PlanDialog, ask, askMatch, closeSession, confirm, openAgain, openSession } from '../components/shell/Dialogs'
import { ACTIONS } from '../components/shell/ui'
import { FakeDataDialog } from '../components/tools/FakeDataDialog'
import { ConsolePane } from '../components/shell/ConsolePane'
import { DetailsDialog } from '../components/shell/DetailsDialog'
import { Palette, type PaletteItem } from '../components/shell/Palette'
import { RecentDialog } from '../components/shell/RecentDialog'
import { SafeModeDialog } from '../components/shell/SafeModeDialog'
import { TabMenu } from '../components/shell/TabMenu'
import { WhichKey } from '../components/shell/WhichKey'
import { JobsDrawer, useJobs } from '../components/admin/JobsDrawer'
import { LOCK_EVENT } from '../components/shell/Lock'
import { ImportDialog } from '../components/tools/ImportDialog'
import { filterMenu, whyNot } from '../utils/menus'
import { stillRuns, type ProcRow } from '../utils/processes'
import { DATA_FILES, importable, useDropped } from '../utils/dropped'
import { openRecentFile, openSqlFile, revealPath, sqlText } from '../utils/files'
import { QueryTab } from '../components/query/QueryTab'
import type { Query } from '../utils/querybuild'
import { Splitter } from '../components/shell/Splitter'
import { Boundary } from '../components/shell/Boundary'
import { Sidebar } from '../components/sidebar/Sidebar'
import type { ScheduleList } from '../components/admin/SchedulesDialog'
import { NotebookDialog } from '../components/admin/NotebookDialog'
import type { Publishing } from '../components/admin/SharedDialog'
import type { PluginCtx } from '../components/admin/PluginsDialog'
import { SearchDialog } from '../components/tools/SearchDialog'
import { AssistantTab, AuditDialog, BackupDialog, BuilderTab, DataDiffDialog, DiagramTab, McpDialog, MetricsTab, PluginsDialog, ProcessDialog, PublishDialog, SchedulesDialog, SchemaDiffDialog, SettingsDialog, SharedDialog, UsersDialog } from '../components/parts'
import { Logo } from '../components/shell/Logo'
import { Select } from '../components/shell/Select'
import { Sql } from '../components/shell/Sql'
import { Layer, MENU, at as place, menuKeys, removes, useReturnFocus } from '../components/shell/Layer'
import { copyText } from '../utils/copy'
import { choose } from '../utils/going'
import { followed, queryLink, refOfKey, reloaded, tableLink } from '../utils/links'
import { MODAL, Machine, canon, contextOf, display, focusTab, inTextField, keyForModal, keysLocked, modalOpen, moveFocus, noteFocus, offered } from '../utils/keys'
import { SENDING, SendTab, isSending, stopSends } from '../hooks/useSend'
import { carriedOf, hold, otherServer, reconnectText, stopsText, type Carried } from '../utils/carry'
import { DROP_ROW_EDITS, pendCount } from '../utils/pending'
import { autosave, dropWorkspace, forget, loadTabs, markReopened, noteAutosaved, noteWorkspace, openSessions, remember, saveTabs, tabsFor, toAutosave, type OpenTab } from '../utils/workspaces'
import { useCutList } from '../hooks/useCutList'
import { objectsChanged } from '../utils/objects'
import { mayHaveSaved } from '../utils/failure'
import { planWritten } from '../utils/written'
import { dropPrompt } from '../utils/prompts'
import { Icon, type IconName } from '../components/shell/Icon'
import { Favicon } from '../components/shell/Mark'
import { themed, themedHex, onAccent } from '../utils/theme'
import { visible } from '../utils/visible'

// a deep link: /s/<sid>/t/<schema>/<table>?db=…&filter=… opens that table, /s/<sid>/q/<saved query> opens that query
export type Target = { kind: 't'; schema: string; table: string; database?: string; filter?: FilterSet } | { kind: 'q'; path: string }

// Actions the web UI answers (its own plus the ones tabs and the sidebar handle via the manydb:action event).
// Everything else in the keymap is listed as "not in the web UI" so the help screen stays identical to the terminal's.
export const SUPPORTED = new Set(['help', 'new_query_tab', 'new_tab', 'close_tab', 'next_tab', 'prev_tab', 'toggle_sidebar', 'disconnect', 'reload', 'open_connection', 'new_session', 'switch_session', 'quit',
  'reload_tab', 'filters', 'columns', 'add_row', 'duplicate_rows', 'delete_rows', 'commit', 'preview', 'discard', 'undo', 'next_page', 'prev_page', 'first_row', 'last_row', 'count_exact',
  'show_data', 'show_structure', 'show_json', 'toggle_row_detail', 'quick_look', 'run_current', 'run_all', 'cancel_query', 'add_to_queries', 'set_limit', 'sidebar_search', 'apply_filters',
  'export', 'import', 'search_in_database', 'process_list', 'beautify', 'uglify', 'find', 'find_replace', 'variables', 'copy_rows', 'copy_rows_as', 'copy_cells', 'chart', 'load_more',
  'users', 'diagram', 'query_builder', 'metrics', 'backup', 'restore', 'assistant', 'plugins', 'go_back', 'go_forward', 'split_right', 'next_pane', 'prev_pane', 'workspaces',
  'fold', 'select_next_occurrence', 'select_all_occurrences', 'vim_mode', 'invisibles',
  'redo', 'reconnect', 'safe_mode', 'toggle_console', 'toggle_results', 'set_value', 'paste_rows', 'paste_cells', 'quick_filter', 'follow_fk', 'page_settings', 'show_index', 'show_ddl', 'show_tree', 'triggers',
  'truncate', 'delete_item', 'open_anything', 'open_database', 'next_workspace', 'prev_workspace', 'toggle_comment', 'block_comment', 'save_sql_as', 'focus_left', 'focus_right', 'focus_up', 'focus_down',
  'close_other_tabs', 'close_tabs_right', 'close_all_tabs', 'rename_tab', 'cancel_queries', 'connection_details', 'wrap_lines', 'cleanup_variables', 'upper_case', 'lower_case', 'capitalize', 'use_selection_find',
  'split_down', 'close_other_connections', 'open_file', 'open_recent', 'settings', 'find_next', 'find_prev', 'block_select', 'filter_sql', 'filter_clear_all', 'filter_export', 'filter_add_copy', 'mark', 'new_schema',
  'jump_to_selection', 'complete', 'hide_column', 'show_all_columns', 'sort_columns', 'bulk_update', 'explain',
  'close_pane', 'toggle_panels', 'move_tab_left', 'move_tab_right', 'jobs', 'lock', 'assistant_new', 'assistant_clear', 'assistant_history', 'copy_cells_as', 'copy_column', 'column_menu', 'select_word', 'select_all',
  'console_find', 'console_next', 'console_prev', 'console_copy', 'console_errors', 'console_menu',
  ...Array.from({ length: 9 }, (_, i) => `tab_${i + 1}`)])
// plugin shortcuts are bindings named plugin:<plugin name> (config.KeymapWith); the web runs them through POST /plugins/run
const supported = (a: string) => SUPPORTED.has(a) || a.startsWith('plugin:')

type Body = { kind: 'table'; obj: ObjRef; filters?: FilterSet; from?: FilterSet; again?: boolean; view?: 'structure' | 'ddl'; carry?: string } | { kind: 'query'; n: number; text: string; second?: string; autorun?: boolean; saved?: SavedRef; fresh?: boolean; back?: boolean } | { kind: 'diagram'; focus?: ObjRef } | { kind: 'metrics' } | { kind: 'assistant'; first?: string } | { kind: 'builder'; first?: ObjRef; query?: Query }
// a table tab: filters = the ones it starts with, from = the ones of the link, foreign key or search hit that opened it, again = it comes back, with the filters it had
type Tab = Body & { id: number; pane: number; name?: string } // pane 0 = left group, 1 = right group; name is a rename
const PAGES = { builder: 'Query builder', diagram: 'Diagram', metrics: 'Metrics', assistant: 'Assistant' }
const tabText = (t: Tab): string => (t.name ? t.name : t.kind === 'table' ? t.obj.Name : t.kind === 'query' ? `Query ${t.n}` : String(PAGES[t.kind])) // tabLabel as plain text, for accessible names
const tabLabel = (t: Tab) => (t.name ? t.name : t.kind === 'table' ? t.obj.Name : t.kind === 'query' ? <>Query <span className="font-mono text-caption text-ink-3">{t.n}</span></> : PAGES[t.kind])

let byKey = false // the keys for the next and the previous workspace were pressed: the one that comes takes the focus

export function Workspace({ sid, target }: { sid: string; target?: Target }) {
  const qc = useQueryClient()
  const nav = useNavigate()
  // the server refuses a session whose connection was edited or deleted since (410), but not to the page that shows it already (open=1)
  const shows = useRef(false) // not whether the cache has it: a metrics board reads other sessions too
  const info = useQuery({ queryKey: ['session', sid], queryFn: () => api<SessionInfo>('GET', `/sessions/${sid}${shows.current ? '?open=1' : ''}`).then((r) => { shows.current = true; return r }), retry: false, gcTime: 0 })
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity })
  const dbs = useQuery({ queryKey: ['dbs', sid, info.data?.database], queryFn: () => api<{ databases: string[] }>('GET', `/sessions/${sid}/databases`), enabled: !!info.data, gcTime: 0 })

  const [tabs, setTabs] = useState<Tab[]>([])
  const tabsNow = useRef(tabs); tabsNow.current = tabs
  const [actives, setActives] = useState<[number, number]>([0, 0]) // the shown tab of each pane
  const activesNow = useRef(actives); activesNow.current = actives
  // A table opens on the first click, in the place of the clean table tab that was showing (openObj). That tab is not dropped at once: it
  // waits out of sight, still mounted, for as long as a double click takes. If the click was the first of a double click it comes back as it
  // was (its page, sort and place) and the table gets a tab of its own; if not, it goes. Before, every click waited 200 ms to find out.
  const [ghost, setGhost] = useState<{ tab: Tab; by: number } | null>(null) // by: the tab that took its place
  const ghostTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const lastOpen = useRef<{ id: number; how: 'added' } | { id: number; how: 'replaced'; was: Tab } | null>(null) // what the last open of a table did, for the double click that may follow
  useEffect(() => () => clearTimeout(ghostTimer.current), [])
  const [split, setSplit] = useState(false)
  const [focus, setFocus] = useState(0)
  // One pane is active: the one with the keyboard focus. The focus arriving in a pane (a click, Tab, a focus key) makes it the active one,
  // and an action that goes to a pane (toPane) takes the focus there once it is drawn, also after the palette it came from has closed.
  const goPane = useRef(false) // set alone: to the tab that shows next in the active pane, after an action that hides or closes the one with the focus. Not after a click in the sidebar, whose keys stay there
  const toPane = (pn: number) => { goPane.current = true; setFocus(pn) }
  const enterPane = (pn: number) => { // a press of the mouse. What it lands on may not take the focus, and the other pane must not keep it then
    const at = document.activeElement?.closest<HTMLElement>('[data-pane]')
    if (at && Number(at.dataset.pane) !== pn) (document.activeElement as HTMLElement).blur()
    setFocus(pn)
  }
  useEffect(() => {
    if (!goPane.current) return
    goPane.current = false
    const el = document.querySelector<HTMLElement>(`[data-pane="${split ? focus : 0}"]:not([hidden])`)
    if (el) focusTab(el)
  })
  const trail = useRef<{ list: ObjRef[]; i: number }>({ list: [], i: -1 }) // go back / forward over opened tables
  const [plan, setPlan] = useState<Plan | null>(null)
  const [drawer, setDrawer] = useState<'' | 'history' | 'queries' | 'jobs'>('')
  const [zen, setZen] = useState(false) // sidebar, console, row detail and status bar hidden
  const jobs = useJobs(sid, drawer === 'jobs')
  const [dragTab, setDragTab] = useState<number | null>(null)
  const [dbMenuAt, setDbMenuAt] = useState<{ x: number; y: number; db: string } | null>(null)
  const [dropImport, setDropImport] = useState<{ obj: ObjRef; file: File } | null>(null)
  const [side, setSide] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const phone = usePhone()
  const [help, setHelp] = useState(false)
  const [switcher, setSwitcher] = useState(false)
  const [dbMenu, setDbMenu] = useState(false)
  const swBtn = useRef<HTMLButtonElement>(null), dbBtn = useRef<HTMLButtonElement>(null) // the menus hang under these
  const [consoleOn, setConsoleOn] = useState(false)
  const [safeDlg, setSafeDlg] = useState(false)
  const [palette, setPalette] = useState(false)
  const [infoDlg, setInfoDlg] = useState(false)
  const [settingsDlg, setSettingsDlg] = useState(false)
  const [recentDlg, setRecentDlg] = useState(false)
  const [tmenu, setTmenu] = useState<{ x: number; y: number; id: number } | null>(null)
  const [tool, setTool] = useState<'' | 'search' | 'procs' | 'users' | 'backup' | 'restore' | 'plugins' | 'mcp' | 'schemadiff' | 'datadiff' | 'schedules' | 'audit' | 'shared'>('')
  const [publishing, setPublishing] = useState<Publishing | null>(null)
  const [notebook, setNotebook] = useState<{ text: string; title: string } | null>(null)
  // schedule alerts: the server queues each change (an alert starting or clearing) until a page fetches it
  const schedAlerts = useQuery({ queryKey: ['schedulealerts'], queryFn: () => api<ScheduleList>('GET', '/schedules?alerts=1'), refetchInterval: (q) => (q.state.data?.configured ? 30000 : false), gcTime: 0 })
  const [fake, setFake] = useState<ObjRef | null>(null)
  const [pluginCtx, setPluginCtx] = useState<PluginCtx>({ context: '', selection: '', cell: '' })
  // This page shows one database; the session may move to another one: a second browser tab switched it, or a statement here ran USE.
  // Table tabs belong to the database they were opened on, so they are closed, but only after a question: until then every request
  // still names the old database and the server refuses it.
  if (info.data && !showing(sid)) show(sid, info.data)
  useEffect(() => { if (info.data && !showing(sid)) show(sid, info.data); return () => { show(sid, null); dropPrompt() } }, [sid]) // eslint-disable-line react-hooks/exhaustive-deps
  const moving = useRef(false), moved = useRef<(p: Place) => void>(() => {})
  useEffect(() => { if (info.data) moved.current(info.data) }, [info.data?.database, info.data?.schema]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d.sid === sid) moved.current(d.place) }
    window.addEventListener('manydb:moved', h)
    return () => window.removeEventListener('manydb:moved', h)
  }, [sid])
  const setAskDb = (from: string | null) => { try { from ? sessionStorage.setItem(ASK_DB, from) : sessionStorage.removeItem(ASK_DB) } catch { /* private mode */ } }
  const nDbs = dbs.data?.databases.length
  const conflictsShown = useRef(false)
  useEffect(() => { // plugins whose shortcuts clash with a built-in binding, and numbers of config.toml the server had to change: say so once
    const c = meta.data?.pluginConflicts, w = configSaid ? undefined : meta.data?.configWarnings
    const lines = [...(w?.length ? [...w, 'Saving the settings writes the numbers used now.'] : []), ...(c?.length && !conflictsShown.current ? [`Plugin shortcut conflicts: ${c.join('; ')}`] : [])]
    if (c?.length) conflictsShown.current = true
    if (w?.length) configSaid = true
    if (lines.length) notify(lines.join('\n'))
  }, [meta.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // new_session: once the workspace we switched to has its database list, offer it
    let from: string | null = null
    try { from = sessionStorage.getItem(ASK_DB) } catch { /* private mode */ }
    if (!from || from === sid || nDbs === undefined) return
    setAskDb(null)
    if (nDbs > 1) setDbMenu(true)
  }, [sid, nDbs])
  const conns = useQuery({ queryKey: ['conns'], queryFn: () => api<Connection[]>('GET', '/connections'), enabled: switcher })
  // workspaces: every open session with the database it is on
  const opens = useQuery({ queryKey: ['opens', switcher], enabled: switcher, gcTime: 0, queryFn: async () => Object.fromEntries(await Promise.all(Object.entries(openSessions()).map(async ([n, id]) => [n, (await api<SessionInfo>('GET', `/sessions/${id}`).catch(() => null))?.database ?? '']))) as Record<string, string> })
  const [pending, setPending] = useState<string | null>(null) // context the prefix was pressed in, for which-key
  const machine = useRef<Machine | null>(null)
  const act = useRef<(a: string) => void>(() => {})
  const [toast, setToast] = useState(''), [said, setSaid] = useState(0) // said counts the messages: one that is said again is new, also for a screen reader
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [details, setDetails] = useState('') // the full text behind a clipped toast
  const seq = useRef(1)
  const queries = useRef(0)
  // auto_save_tabs: the open tabs are saved (debounced) and restored once per workspace; texts holds each editor's current content
  const texts = useRef<Record<number, string>>({})
  const seconds = useRef<Record<number, string | undefined>>({}) // the lower editors (Split down): undefined = none
  const built = useRef<Record<number, Query>>({}) // what the query builder tabs hold, so a reload of the page brings it back
  const saveReady = useRef(false), saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined), saveNow = useRef<() => void>(() => {}), tabsUnsaved = useRef(false)
  const autoSave: string = meta.data?.config.editor.AutoSaveTabs || 'none'
  const schedule = () => { if (!saveReady.current || autoSave === 'none') return; clearTimeout(saveTimer.current); saveTimer.current = setTimeout(() => saveNow.current(), 800) }
  // a reload comes back to the tabs this browser tab had open (per session, editor text included); only a fresh session reads auto_save_tabs
  const restored = useRef(false), [tabsBack, setTabsBack] = useState(false) // tabsBack: they are in tabs
  useEffect(() => {
    if (!info.data || !meta.data || restored.current) return
    restored.current = true; setTabsBack(true)
    if (byKey) { byKey = false; goPane.current = true }
    const was = loadTabs(sid)
    if (!was?.tabs.length) return
    const { v: sv, gone } = tabsFor(was, info.data.database)
    if (gone) notify(`${gone === 1 ? 'A tab' : `${gone} tabs`} of ${was.database} ${gone === 1 ? 'was' : 'were'} closed: this workspace is on ${info.data.database} now`)
    const ts = sv.tabs.map((t) => ({ ...t, id: seq.current++ }) as unknown as Tab)
    for (const t of ts) if (t.kind === 'query') { texts.current[t.id] = t.text; seconds.current[t.id] = t.second; queries.current = Math.max(queries.current, t.n) }
    setTabs(ts); setSplit(sv.split && ts.some((t) => t.pane === 1)); setActives([ts[sv.active[0]]?.id ?? 0, ts[sv.active[1]]?.id ?? 0])
    saveReady.current = true; openedTarget.current = true
  }, [info.data, meta.data])
  // keep the browser tab's copy current: tabs and editor text (read from texts), also when the page is reloaded or left right after a change
  const persistTabs = useRef<(carry?: Record<number, string>) => void>(() => {})
  const draft = useRef(saver(() => { if (restored.current && !ended.current) persistTabs.current() }, 300)), ended = useRef(false) // ended: the session was closed, its copy is gone
  useEffect(() => { if (restored.current) draft.current.touch() }, [tabs, actives, split])
  useEffect(() => {
    const flush = () => draft.current.flush()
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  const openRef = useRef<(o: ObjRef, record?: boolean, view?: 'structure' | 'ddl', newTab?: boolean, second?: boolean) => void>(() => {})
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.obj) { e.preventDefault(); openRef.current(d.obj, true, d.view, !!d.newTab, !!d.second) } }
    window.addEventListener('manydb:open', h)
    return () => window.removeEventListener('manydb:open', h)
  }, [])
  const pluginRun = useRef<(name: string) => void>(() => {})
  useEffect(() => { // manydb:plugin {name}: another component asks for a plugin to run
    const h = (e: Event) => { const n = (e as CustomEvent).detail?.name; if (n) pluginRun.current(n) }
    window.addEventListener('manydb:plugin', h)
    return () => window.removeEventListener('manydb:plugin', h)
  }, [])
  const deepRun = useRef<() => void>(() => {})
  const deepDone = useRef(false)
  useEffect(() => { // the route named a table or a saved query: open it once the workspace is up
    if (!target || deepDone.current || !tabsBack) return // not before the restored tabs are there: the link's can be one of them
    deepDone.current = true
    if (!(reloaded() && loadTabs(sid)?.tabs.length)) deepRun.current() // a reload shows what was in front
  }, [tabsBack]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!info.data || !meta.data || saveReady.current) return
    if (restored.current && loadTabs(sid)?.tabs.length) return
    if (autoSave === 'none') { saveReady.current = true; return }
    api<OpenTab[]>('GET', '/state/tabs' + qs({ conn: info.data.name })).then(async (list) => {
      // only a name with two dots needs the schemas, to tell where its schema ends
      const schemas = info.data!.caps.Schemas && list.some((t) => t.kind === 'table' && t.name!.split('.').length > 2) ? (await api<{ schemas: string[] | null }>('GET', `/sessions/${sid}/schemas`)).schemas ?? [] : []
      const here = info.data!.database, away = list.filter((t) => t.kind === 'table' && t.database !== undefined && t.database !== here)
      if (autoSave !== 'first' && away.length) notify(`Not opened again: ${away.map((t) => t.name).join(', ')} of ${away[0].database}. This workspace is on ${here}`)
      noteAutosaved(info.data!.name, list.map((t) => (t.kind === 'sql' ? { kind: t.kind, text: t.text ?? '' } : { kind: t.kind, name: t.name, database: t.database })))
      const front = tabsNow.current.length ? activesNow.current : null // what a link or the user opened before this answer came
      for (const t of autoSave === 'first' ? list.filter((x) => x.kind === 'sql') : list) {
        if (t.kind === 'sql') newQuery(t.text ?? '', false, undefined, true)
        else if (t.kind === 'table' && t.name && !away.includes(t)) openObj({ ...refOfKey(t.name, schemas), Kind: 'table' }, false)
      }
      if (front) setActives(front)
      saveReady.current = true // only after a good read: saving over tabs that failed to load would store []
    }).catch(() => {})
  }, [info.data, meta.data])
  useEffect(() => { schedule() }, [tabs])
  const shownAt = actives.map((id) => tabs.findIndex((t) => t.id === id)).join() // a double click in the sidebar and the keys that move a tab change its place, not which one is shown
  useEffect(() => { // the shown tab stays in view in a tab bar that scrolls (phones, many tabs), also when a side panel or a split takes room from the bar
    document.querySelectorAll('[data-tabbar] > [aria-selected=true]').forEach((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
  }, [actives, shownAt, drawer, split, collapsed, zen])
  // a connection URL that named a table (schema, table, column, operation, value, condition) opens it right after the connect
  const openedTarget = useRef(false)
  const dirty = useRef<Record<number, boolean>>({}) // table tabs with pending edits, reported by DataTab
  const liveFilters = useRef<Record<number, FilterSet>>({}) // each table tab's applied filters, reported by DataTab (Copy link)
  const [dirtyIds, setDirtyIds] = useState<Set<number>>(new Set())
  const lost = useRef<Record<number, number>>({}) // unsent changes per tab that a reconnect cannot keep
  const holds = useRef<Record<number, () => Carried | null>>({}) // and how to get at the ones it can (table tabs)
  const markDirty = (id: number, d: boolean, n = 0) => { lost.current[id] = n; if (!!dirty.current[id] === d) return; dirty.current[id] = d; setDirtyIds((x) => { const n = new Set(x); d ? n.add(id) : n.delete(id); return n }) }
  const [mobileMenu, setMobileMenu] = useState<{ x: number; y: number } | null>(null) // the top bar's ⋯ menu on phones
  const txOpen = useRef<Record<number, boolean>>({}) // query tabs holding an open transaction, reported by QueryTab
  // what is kept by tab id goes when the tab does: a hold keeps the rows its table tab last drew, a text the SQL of a closed editor
  useEffect(() => {
    const here = new Set([...tabs, ...(ghost ? [ghost.tab] : [])].map((t) => t.id))
    for (const kept of [holds.current, texts.current, seconds.current, built.current]) for (const id of Object.keys(kept)) if (!here.has(Number(id))) delete kept[Number(id)]
  }, [tabs, ghost])
  // Leaving keeps the tabs with the text of both editors; closing one drops it. The terminal asks the same (askClose in internal/ui/tab_close.go).
  const okToDrop = async (ts: Tab[], leaving = false) => {
    const edits = ts.some((t) => dirty.current[t.id]), lower = leaving ? 0 : ts.filter((t) => seconds.current[t.id]?.trim()).length
    const dropped = lower === 0 ? undefined : ts.length === 1 ? 'The text of its second editor will be lost.' : `The text of the second editor of ${lower} tab${lower === 1 ? '' : 's'} will be lost.`
    return !(isSending(sid, ts.map((t) => t.id)) && (notify(SENDING), true)) &&
    (!ts.some((t) => txOpen.current[t.id]) || await confirm(leaving ? 'A tab has an open transaction. Leave and roll back?' : 'This tab has an open transaction. Close it and roll back?', 'Everything since BEGIN is rolled back. COMMIT first to keep it.', leaving ? 'Roll back and leave' : 'Roll back and close')) &&
    (!(edits || lower) || await (leaving ? confirm('Leave without sending the changes?', 'The staged changes of this workspace are dropped. Its tabs and the SQL in them are kept.', 'Discard and leave', 'Stay') : edits ? confirm('Discard pending changes in the tab(s) being closed?', dropped, 'Discard') : confirm(ts.length === 1 ? `Close ${tabText(ts[0])}?` : 'Close the tabs?', dropped, 'Close')))
  }
  // every way out of the workspace inside the app (another workspace, All connections, the browser's Back) takes the tabs down, so it asks first
  useBlocker({ enableBeforeUnload: false, shouldBlockFn: async () => !ended.current && !(await okToDrop(tabs, true)) })
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if ([...Object.values(dirty.current), ...Object.values(txOpen.current)].some(Boolean) || statementRuns()) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  useEffect(() => {
    const o = info.data?.open
    if (!info.data || !meta.data || openedTarget.current || !o?.Table) return
    openedTarget.current = true
    const ref: ObjRef = { Schema: o.Schema || (info.data.caps.Schemas ? info.data.schema : ''), Name: o.Table, Kind: 'table' }
    if (info.data.caps.Schemas && ref.Schema !== info.data.schema) switchSchema(sid, ref.Schema).then((x) => qc.setQueryData(['session', sid], x), () => {}) // the sidebar and status bar show the URL's schema
    if (!o.Column) return void openObj(ref)
    const want = (OPEN_OPS[(o.Operation || '=').toLowerCase()] ?? o.Operation) || '='
    const op = (meta.data.operators[info.data.caps.Dialect] ?? []).find((x) => x.toLowerCase() === want.toLowerCase()) ?? want
    openHit(ref, { Filters: [{ Column: o.Column, Op: op, Value: o.Value, Enabled: true }], Or: (o.Condition || '').toLowerCase() === 'or' })
  }, [info.data, meta.data])

  // A toast is one short line, and up to three for the reason below it; a server error can run to pages, so the rest waits behind "Details" and the toast stays until dismissed.
  const notify = useCallback((m: string) => { clearTimeout(toastTimer.current); setToast(m); setSaid((n) => n + 1); setDetails(''); if (m.length <= 140 && !m.includes('\n')) toastTimer.current = setTimeout(() => setToast(''), 3500) }, [])
  useEffect(() => { // joined to the message that is there ("saved"), and stays until it is dismissed
    const h = (e: Event) => { const m = 'It ran, but was ' + (e as CustomEvent<string>).detail; clearTimeout(toastTimer.current); setToast((t) => (t ? `${t} · ${m}` : m)); setDetails('') }
    window.addEventListener('manydb:trouble', h)
    return () => window.removeEventListener('manydb:trouble', h)
  }, [])
  useEffect(() => { const a = schedAlerts.data?.alerts ?? []; if (a.length) notify(a.map((x) => x.message).join('\n')) }, [schedAlerts.data, notify])
  const wasLost = useRef(false) // the server pings the database every 30 seconds ([general] keep_alive); like the terminal, say when it stops and starts answering
  useEffect(() => {
    if (!!jobs.lost === wasLost.current) return
    wasLost.current = !!jobs.lost
    notify(jobs.lost ? `${info.data?.name} stopped answering. Check that the database is running. What you have not sent is still here.\n${jobs.lost}` : `${info.data?.name} answers again`)
  }, [jobs.lost, notify, info.data?.name])
  const wasAway = useRef('') // the same for manydb itself: it was stopped, or it closed the session (a restart, an hour without this page: a laptop asleep)
  useEffect(() => {
    if (jobs.away === wasAway.current) return
    const before = wasAway.current; wasAway.current = jobs.away
    if (jobs.away === 'server') notify('The manydb server does not answer: it was stopped, or the network is down.\nWhat you have not sent is still here, as long as this page stays open.')
    else if (jobs.away === 'session') notify('This connection was closed on the server. Reconnect to go on.\nThe server was restarted, or this page did not ask for an hour (a laptop asleep). The tabs and the unsent changes in tables stay; an open transaction was rolled back.')
    else if (before === 'server') notify('The manydb server answers again')
  }, [jobs.away, notify])
  const km = meta.data?.keymap
  useEffect(() => {
    if (!km) return
    const m = (machine.current = new Machine(km))
    const onKey = (e: KeyboardEvent) => {
      if (keysLocked()) return
      const k = canon(e); if (!k || keyForModal(e, k, km.prefix)) return
      const ctx = contextOf(), wasPending = m.pending
      const r = m.feed(ctx, k, inTextField())
      if (r.passthrough) { if (wasPending) setPending(null); return } // the prefix pressed twice ends the key sheet too
      if (r.action && !wasPending && !supported(r.action)) return // a no-prefix key for an action the web lacks: let the browser have it
      e.preventDefault(); e.stopPropagation()
      setPending(r.pending ? ctx : null)
      if (r.action) act.current(r.action)
    }
    // a click anywhere forgets a pressed prefix, so the key sheet never stays up after the mouse took over
    const onDown = () => { if (m.pending) { m.pending = false; setPending(null) } }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener(MODAL, onDown)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener(MODAL, onDown) }
  }, [km])
  // an ended login is asked for over this page (main.tsx), and one failed request does not end a workspace that is up
  const gone = info.error && !(info.error instanceof ApiError && info.error.status === 401 && info.error.body.login) && (!info.data || (info.error instanceof ApiError && (info.error.status === 404 || (info.error.status === 410 && !shows.current))))
  // The connection's colour is the accent; without one the tag's colour is. A preset colour is drawn as the theme's colour of that
  // name, so it changes with the theme (themed). The workspace's own element wears it, and so does the page's body while the
  // workspace is on it: menus and prompts are put at the end of the page (Layer, Prompts), outside that element, and the dot of
  // the chosen item or a prompt's filled button was blue on a red connection.
  const accentColor = info.data ? info.data.color || meta.data?.tags?.find((t) => t.name === info.data.tag)?.color : undefined
  const accent = accentColor ? ({ '--accent': themed(accentColor), '--accent-ink': `color-mix(in srgb, ${themed(accentColor)} var(--accent-share), var(--ink))`, '--on-accent': onAccent(themedHex(accentColor) ?? '') } as CSSProperties) : undefined
  const worn = accent ? JSON.stringify(accent) : ''
  useEffect(() => {
    if (!worn) return
    const vars = JSON.parse(worn) as Record<string, string>, body = document.body
    for (const [name, v] of Object.entries(vars)) body.style.setProperty(name, v)
    return () => { for (const name of Object.keys(vars)) body.style.removeProperty(name) }
  }, [worn])
  const dropped = useRef<(f: File) => void>(() => {}) // a file dropped on the sidebar, the top bar or a pane without a tab (a tab takes its own)
  useDropped((f) => dropped.current(f), modalOpen)
  // No hook below this line: the page is drawn without what follows once the session has ended.
  if (info.error && gone) { ended.current = true; dropped.current = () => {}; return <Ended sid={sid} error={info.error} /> }
  if (!info.data || !meta.data) return <div className="flex flex-col h-full" role="status"><div className={PROGRESS} aria-label="Connecting" /><div className={EMPTY}>Connecting…</div></div>
  const i = info.data
  saveNow.current = () => {
    const list = tabs.flatMap((t): (OpenTab & { back?: boolean; second?: string })[] => (t.kind === 'query' ? [{ kind: 'sql', text: texts.current[t.id] ?? t.text, second: seconds.current[t.id], back: t.back }] : t.kind === 'table' ? [{ kind: 'table', name: recentKey(t.obj), database: showing(sid)?.database ?? i.database }] : []))
    autosave(i.name, toAutosave(autoSave, list), (body) => api('PUT', '/state/tabs' + qs({ conn: i.name, session: sid }), body)).then(() => { tabsUnsaved.current = false },
      (e) => { if (e instanceof ApiError && !tabsUnsaved.current) { tabsUnsaved.current = true; notify(`Could not remember the open tabs: ${e.message}`) } }) // once until it works again; no answer at all is said elsewhere
  }
  const asLeft = (t: { id: number; filters?: FilterSet }) => { const now = liveFilters.current[t.id]; return now ? { filters: now, again: true } : {} } // a table tab comes back with the filters applied last
  persistTabs.current = (carry = {}) => saveTabs(sid, {
    tabs: tabs.map((t) => ({ ...t, id: undefined, carry: carry[t.id], ...(t.kind === 'query' ? { text: texts.current[t.id] ?? t.text, second: seconds.current[t.id], autorun: false } : t.kind === 'builder' ? { query: built.current[t.id] ?? t.query } : t.kind === 'table' ? asLeft(t) : {}) })),
    active: [Math.max(0, tabs.findIndex((t) => t.id === actives[0])), Math.max(0, tabs.findIndex((t) => t.id === actives[1]))], split,
    database: showing(sid)?.database ?? i.database, // not the session's: another browser tab may have switched it since
    place: i.place,
  })
  named(sid, i.name); remember(i.name, sid); noteWorkspace(i.name, i.database); markReopened()
  // the connection's colour is the accent (worked out above, before the first return); a production / staging tag also gets a thicker bar across the top
  const risky = /^(prod|production|live|staging|stage)/i.test(i.tag || '')

  const p = split ? focus : 0 // the focused pane; new tabs open there
  const active = actives[p]
  const setActive = (pn: number, id: number) => setActives((a) => (pn ? [a[0], id] : [id, a[1]]))
  const addTab = (b: Body) => {
    const id = seq.current++
    setSide(false)
    setTabs((t) => [...t, { ...b, id, pane: p } as Tab]); setActive(p, id)
    return id
  }
  const kick = (action: string) => setTimeout(() => window.dispatchEvent(new CustomEvent('manydb:action', { detail: { action }, cancelable: true })), 50)
  // the same object already open in this pane is shown; otherwise the current table tab is replaced when it has no pending changes.
  // Tabs with changes, editors and other pages are kept, and newTab (sidebar "Open in new tab") always adds.
  const openObj = (o: ObjRef, record = true, view?: 'structure' | 'ddl', newTab = false, second = false) => {
    if (!['table', 'view', 'matview'].includes(o.Kind)) { // functions and procedures open as an edit script, sequences and types as their DDL, like the terminal
      if (second) return // the first click of the double click has opened it
      const what = o.Kind === 'function' || o.Kind === 'procedure' ? 'definition' : 'ddl'
      api<{ text: string }>('GET', `/sessions/${sid}/object/${what}` + qs({ schema: o.Schema, name: o.Name, kind: o.Kind })).then((r) => newQuery(r.text), (e) => notify(e instanceof Error ? e.message : String(e)))
      return
    }
    if (record) { // cap 50, a new open drops the forward trail
      const t = trail.current
      if (t.list[t.i] === undefined || !sameRef(t.list[t.i], o)) { t.list = [...t.list.slice(0, t.i + 1), o].slice(-50); t.i = t.list.length - 1 }
    }
    if (second) { // the second click of a double click in the sidebar: the first one has opened the table
      const l = lastOpen.current, mine = l && tabs.find((t) => t.id === l.id && t.kind === 'table' && sameRef(t.obj, o))
      if (mine && l.how === 'added') return // in a tab of its own already
      if (mine && l.how === 'replaced') { // in the place of another table: that one comes back, and this one moves to a tab of its own
        // still waiting out of sight, it comes back as it was; after a slow double click it is opened again, with the filters it had
        const back = ghost?.by === mine.id ? ghost.tab : { ...l.was, ...(l.was.kind === 'table' ? asLeft(l.was) : {}) } as Tab
        clearTimeout(ghostTimer.current); setGhost(null); lastOpen.current = { id: mine.id, how: 'added' }
        setTabs((list) => { const k = list.findIndex((t) => t.id === mine.id); if (k < 0 || list.some((t) => t.id === back.id)) return list; const n = [...list]; n[k] = back; return [...n, mine] })
        return
      }
      // it was open before the click: a second tab of it, as Open in new tab gives
    }
    const ex = newTab ? undefined : tabs.find((t) => t.kind === 'table' && t.pane === p && sameRef(t.obj, o))
    if (ex) { lastOpen.current = null; setActive(p, ex.id); if (view) kick(view === 'ddl' ? 'show_ddl' : 'show_structure'); return }
    const curTab = tabs.find((t) => t.id === actives[p] && t.pane === p)
    if (!newTab && curTab?.kind === 'table' && !dirty.current[curTab.id]) {
      const id = seq.current++ // a new id remounts the DataTab for the new object
      delete dirty.current[curTab.id]
      setTabs((l) => l.map((t) => (t.id === curTab.id ? ({ kind: 'table', obj: o, view, id, pane: p } as Tab) : t))); setActive(p, id); setSide(false)
      clearTimeout(ghostTimer.current); setGhost({ tab: curTab, by: id }); ghostTimer.current = setTimeout(() => setGhost(null), DOUBLE_CLICK)
      lastOpen.current = { id, how: 'replaced', was: curTab }
    } else lastOpen.current = { id: addTab({ kind: 'table', obj: o, view }), how: 'added' }
    api('POST', '/state/touch' + qs({ session: sid }), { Conn: i.name, Item: recentKey(o) }).then(() => qc.invalidateQueries({ queryKey: ['shortcuts', sid] })).catch(() => {})
  }
  // the sidebar's "Open in new tab" sends this event: detail { obj, newTab, view }
  openRef.current = openObj
  const walk = (d: number) => {
    const t = trail.current, j = t.i + d
    if (j < 0 || j >= t.list.length) return notify(d < 0 ? 'Nothing to go back to' : 'Nothing to go forward to')
    t.i = j; goPane.current = true; openObj(t.list[j], false)
  }
  // a search hit opens its table in a fresh tab with the hit's filters, so a tab with edits is never replaced
  // a structure change renamed the table: its tabs move on to the new name and the sidebar lists it
  const renamedObj = (o: ObjRef, name: string) => {
    setTabs((l) => l.map((t) => (t.kind === 'table' && sameRef(t.obj, o) ? { ...t, obj: { ...t.obj, Name: name } } : t)))
    objectsChanged(qc, sid)
  }
  const openHit = (o: ObjRef, filters: FilterSet) => { goPane.current = true; addTab({ kind: 'table', obj: o, filters, from: filters }) }
  const newQuery = (text = '', autorun = false, q?: SavedRef, back?: boolean) => {
    const id = addTab({ kind: 'query', n: ++queries.current, text, autorun, fresh: true, back, ...(q && { name: q.Name, saved: { Path: q.Path, Name: q.Name, Folder: q.Folder, Shared: q.Shared } }) }); texts.current[id] = text
  }
  const openBuilder = (first?: ObjRef) => addTab({ kind: 'builder', first })
  const openPage = (kind: 'diagram' | 'metrics' | 'assistant', focusOn?: ObjRef) => {
    const ex = tabs.find((t) => t.kind === kind)
    if (ex) { toPane(ex.pane); setActive(ex.pane, ex.id); if (kind === 'diagram') setTabs((l) => l.map((x) => (x.id === ex.id ? { ...x, focus: focusOn } as Tab : x))) } else addTab(kind === 'diagram' ? { kind, focus: focusOn } : { kind })
  }
  const withFile = (f: { name: string; text: string } | null) => { if (f) newQuery(f.text) }
  // asked before something that takes the staged changes of these tabs with it: a drop, a truncate, or an import into a table that is open,
  // whose rows are read again after it (guard in DataTab is the same for the tab's own actions). They go when it
  // has happened (dropEdits): it may still be refused
  const askEdits = async (mine: Tab[]) => {
    if (!mine.length) return true
    if (isSending(sid, mine.map((t) => t.id))) { notify(SENDING); return false }
    return confirm('Discard pending changes?', undefined, 'Discard')
  }
  const dropEdits = (refs: ObjRef[] = []) => { for (const o of refs) window.dispatchEvent(new CustomEvent(DROP_ROW_EDITS, { detail: o })) }
  const stagedIn = (refs: ObjRef[] = []) => tabs.filter((t) => t.kind === 'table' && refs.some((o) => sameRef(o, t.obj)) && holds.current[t.id]?.())
  // a file dropped on a tab: a data file onto a table's grid opens the import wizard on that table; a .sql file anywhere else opens in an editor
  const dropFile = (t: Tab, e: React.DragEvent) => {
    const f = e.dataTransfer.files?.[0]
    if (!f || ownFileField(e)) return
    e.preventDefault()
    if (modalOpen()) return // a dialog of the tab is in front: nothing behind it takes the file
    if (t.kind === 'table' && t.obj.Kind === 'table' && importable(f.name)) return setDropImport({ obj: t.obj, file: f })
    if (/\.sql$/i.test(f.name)) return void sqlText(f).then(newQuery, (e) => notify(e.message))
    notify(t.kind === 'table' ? `Drop a ${DATA_FILES} to import it into this table` : 'Drop a .sql file to open it')
  }
  dropped.current = (f) => { if (/\.sql$/i.test(f.name)) sqlText(f).then(newQuery, (e) => notify(e.message)); else notify(`Drop a .sql file to open it, or a ${DATA_FILES} on a table to import it`) }
  // Log out: asks about unsent changes like closing every tab, closes this browser tab's sessions, forgets the token and the login cookie
  const logOut = async () => { if (await okToDrop(tabs)) signOut() }
  // Close other connections: every other open workspace of this browser tab is disconnected; this one stays
  const closeOtherConns = async () => {
    const others = Object.entries(openSessions()).filter(([, id]) => id !== sid)
    if (!others.length) return notify('No other connection is open')
    if (!(await confirm(`Close ${others.length} other connection${others.length === 1 ? '' : 's'}?`, undefined, 'Close'))) return
    await Promise.all(others.map(([, id]) => api('DELETE', `/sessions/${id}`).catch(() => {})))
    others.forEach(([, id]) => forget(id))
    notify(`Closed ${others.length} other connection${others.length === 1 ? '' : 's'}`)
  }
  const close = async (id: number) => {
    const t = tabs.find((x) => x.id === id); if (!t) return
    if (!(await okToDrop([t]))) return
    const rest = tabsNow.current.filter((x) => x.id !== id) // a tab may have been opened while it asked
    goPane.current = true
    setTabs(rest)
    if (activesNow.current[t.pane] === id) setActive(t.pane, rest.filter((x) => x.pane === t.pane).at(-1)?.id ?? 0)
  }
  // A tab whose component failed: React has dropped its state, so what the workspace knows of it goes into the tab, for Try again to start
  // from. A statement or a question that ran when the tab opened does not run a second time.
  const tabFailed = (t: Tab) => {
    const c = t.kind === 'table' ? holds.current[t.id]?.() : null
    const carry = t.kind !== 'table' ? undefined : carriedOf(t.carry) ? t.carry : c ? hold(c) : undefined
    setTabs((l) => l.map((x) => (x.id !== t.id ? x : x.kind === 'table' ? { ...x, ...asLeft(x), carry } : x.kind === 'query' ? { ...x, text: texts.current[t.id] ?? x.text, second: seconds.current[t.id], autorun: false }
      : x.kind === 'builder' ? { ...x, query: built.current[t.id] ?? x.query } : x.kind === 'assistant' ? { ...x, first: undefined } : x)))
    if (carry) markDirty(t.id, true) // the tab said on its way out that it had none
  }
  const closeDialogs = () => {
    setDropImport(null); setTmenu(null); setDbMenuAt(null); setSafeDlg(false); setInfoDlg(false); setSettingsDlg(false); setRecentDlg(false); setPalette(false)
    setPlan(null); setTool(''); setPublishing(null); setNotebook(null); setFake(null); setHelp(false)
  }
  const keepTabs = (keep: (t: Tab) => boolean) => {
    const rest = tabsNow.current.filter(keep)
    setTabs(rest)
    setActives(([a, b]) => [rest.some((x) => x.id === a) ? a : rest.filter((x) => x.pane === 0).at(-1)?.id ?? 0, rest.some((x) => x.id === b) ? b : rest.filter((x) => x.pane === 1).at(-1)?.id ?? 0])
    if (!rest.some((x) => x.pane === 1)) { setSplit(false); setFocus(0) }
  }
  const closeWhere = async (keep: (t: Tab) => boolean) => { const out = tabs.filter((t) => !keep(t)), ids = new Set(out.map((t) => t.id)); if (await okToDrop(out)) { goPane.current = true; keepTabs((t) => !ids.has(t.id)) } } // those it asked about, and none that came since
  // A plan that deleted or renamed objects was applied (Plan.then). The tabs of what is gone close without a question (askEdits asked before it was sent): their table is
  // not there any more, so neither is anything to send to it. The answer is what the toast adds to "Changes sent".
  const goneWith = (then: Plan['then']) => (t: Tab) => !!then && t.kind === 'table' && (then.droppedSchema !== undefined ? t.obj.Schema === then.droppedSchema : !!then.dropped?.some((o) => sameRef(o, t.obj)))
  const afterPlan = (then: Plan['then']): string => {
    if (!then) return ''
    if (then.droppedSchema !== undefined && then.droppedSchema === i.schema && !i.schemaFixed) // the open schema is gone: public, else the first other one, as in the terminal
      void api<{ schemas: string[] | null }>('GET', `/sessions/${sid}/schemas`).then(({ schemas }) => {
        const left = (schemas ?? []).filter((s) => s !== then.droppedSchema), next = left.includes('public') ? 'public' : left[0]
        return next === undefined ? undefined : switchSchema(sid, next).then((x) => qc.setQueryData(['session', sid], x))
      }).catch((e) => notify(e instanceof Error ? e.message : String(e)))
    if (then.renamed) { const [o, name] = then.renamed; setTabs((l) => l.map((t) => (t.kind === 'table' && sameRef(t.obj, o) ? { ...t, obj: { ...t.obj, Name: name } } : t))); return '' }
    const gone = goneWith(then)
    const out = tabs.filter(gone)
    if (ghost && gone(ghost.tab)) { clearTimeout(ghostTimer.current); setGhost(null) }
    if (!out.length) return ''
    for (const t of out) markDirty(t.id, false)
    keepTabs((t) => !gone(t))
    const names = [...new Set(out.map((t) => (t.kind === 'table' ? t.obj.Name : '')))]
    return names.length === 1 ? ` The tab of ${names[0]} is closed.` : ` The tabs of ${names.length} deleted tables are closed.`
  }
  const closeOthers = (id: number) => { const t = tabs.find((x) => x.id === id); if (t) closeWhere((x) => x.pane !== t.pane || x.id === id) }
  const closeRight = (id: number) => { const t = tabs.find((x) => x.id === id); if (!t) return; const at = tabs.filter((x) => x.pane === t.pane).findIndex((x) => x.id === id); const gone = new Set(tabs.filter((x) => x.pane === t.pane).slice(at + 1).map((x) => x.id)); closeWhere((x) => !gone.has(x.id)) }
  const rename = async (id: number) => {
    const t = tabs.find((x) => x.id === id); if (!t) return
    const n = await ask('Rename tab', t.name ?? (t.kind === 'table' ? t.obj.Name : t.kind === 'query' ? `Query ${t.n}` : PAGES[t.kind]))
    if (n !== null) setTabs((l) => l.map((x) => (x.id === id ? { ...x, name: n.trim() || undefined } : x)))
  }
  const reconnect = async () => { // a fresh session for the same connection; the old one is closed once the new one is up
    if (isSending(sid)) return notify(SENDING)
    const still = choose()
    try {
      const r = await openAgain(i, still)
      const other = otherServer(i, r)
      if (other && !(await confirm(`${i.name} goes to another server now`, `${other}${tabs.some((t) => dirty.current[t.id]) ? ' Changes that were not sent are lost.' : ''}`, 'Reconnect there', 'Stay on the old one'))) return closeSession(r.id)
      if (!still()) return closeSession(r.id) // the user went to another workspace meanwhile: this one stays as it was
      persistTabs.current(other ? {} : Object.fromEntries(tabs.flatMap((t) => { const c = holds.current[t.id]?.(); return c ? [[t.id, hold(c)]] : [] })))
      const sv = loadTabs(sid); if (sv) saveTabs(r.id, sv) // the new session starts with the tabs this one had
      closeSession(sid) // not waited for: the user could go elsewhere in between
      ended.current = true; forget(sid); qc.clear(); nav({ to: '/s/$sessionId', params: { sessionId: r.id } })
    } catch (e) { if (still()) notify(`Could not reconnect: ${e instanceof Error ? e.message : e}`) }
  }
  const cycle = (d: number) => {
    const ids = Object.values(openSessions())
    if (ids.length < 2) return notify('Only one workspace is open')
    byKey = true
    nav({ to: '/s/$sessionId', params: { sessionId: ids[(Math.max(0, ids.indexOf(sid)) + d + ids.length) % ids.length] } })
  }
  const splitRight = () => {
    if (split && !tabs.some((t) => t.pane === 1)) { setSplit(false); toPane(0); return }
    const t = tabs.find((x) => x.id === active)
    if (!t) return notify('Open a tab first')
    if (t.pane === 1) return notify('This tab is already in the right pane')
    setSplit(true); toPane(1)
    setTabs(tabs.map((x) => (x.id === t.id ? { ...x, pane: 1 } : x)))
    setActives([tabs.filter((x) => x.pane === 0 && x.id !== t.id).at(-1)?.id ?? 0, t.id])
  }
  // close_pane: the focused pane goes away and its tabs join the other one
  const closePane = () => {
    if (!split) return notify('No split pane to close')
    const from = focus, to = 1 - focus
    const ordered = [...tabs.filter((t) => t.pane === to), ...tabs.filter((t) => t.pane === from)].map((t) => ({ ...t, pane: 0 }))
    setTabs(ordered); setActives([actives[to] || actives[from] || 0, 0]); setSplit(false); toPane(0)
  }
  // move a tab one place left / right inside its pane (menu, move_tab_left / move_tab_right)
  const moveTab = (id: number, d: number) => {
    const t = tabs.find((x) => x.id === id); if (!t) return
    const mates = tabs.filter((x) => x.pane === t.pane), at = mates.findIndex((x) => x.id === id), other = mates[at + d]
    if (!other) return
    setTabs(tabs.map((x) => (x.id === id ? other : x.id === other.id ? t : x)))
  }
  // drag a tab onto another to put it before (or, from the right half, after) it; across the split it changes pane
  const reorder = (dragId: number, onto: number, after: boolean) => {
    const d = tabs.find((x) => x.id === dragId), o = tabs.find((x) => x.id === onto)
    if (!d || !o || d.id === o.id) return
    const rest = tabs.filter((x) => x.id !== dragId), at = rest.findIndex((x) => x.id === onto) + (after ? 1 : 0)
    const moved = { ...d, pane: o.pane }
    setTabs([...rest.slice(0, at), moved, ...rest.slice(at)])
    if (d.pane !== o.pane) {
      setActive(o.pane, d.id)
      if (actives[d.pane] === d.id) setActive(d.pane, rest.filter((x) => x.pane === d.pane).at(-1)?.id ?? 0) // the source pane must not keep pointing at the moved tab
    }
  }
  // plugin shortcuts (plugin:<name>): run through POST /plugins/run and apply the effects, as the Plugins dialog does
  // the grid cursor's cell value (the TUI's Cell); the active data tab answers the event
  const gridCell = async () => { const o: { v?: string | Promise<string> } = {}; window.dispatchEvent(new CustomEvent('manydb:cell', { detail: o })); return o.v ?? '' }
  pluginRun.current = async (name) => {
    const c = contextOf(), cur = tabs.find((t) => t.id === active), context = c === 'editor' ? 'editor' : c === 'sidebar' ? 'sidebar' : c === 'global' ? '' : 'grid'
    const selection = window.getSelection()?.toString() ?? '', cell = context === 'grid' ? await gridCell() : ''
    try {
      const r = await api<{ output?: string; text?: string; effects?: { Kind?: string; kind?: string; Text?: string; text?: string; Ref?: ObjRef; ref?: ObjRef }[] }>('POST', `/sessions/${sid}/plugins/run`, { Name: name, Context: context, Object: cur?.kind === 'table' ? cur.obj : undefined, Selection: selection, Cell: cell })
      for (const ef of r.effects ?? []) {
        const kind = ef.Kind ?? ef.kind, text = ef.Text ?? ef.text ?? '', ref = ef.Ref ?? ef.ref
        if (kind === 'copy') await copyText(text).then(() => notify('Copied'), (e) => notify(String(e)))
        else if (kind === 'open' && ref) openObj(ref, true, undefined, true)
        else if (kind === 'notify') notify(text)
        else if (kind === 'sql') newQuery(text)
      }
      if (r.text) { if (r.output === 'sql') insertSql(r.text); else setDetails(r.text) }
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  // a link whose tab is open shows that one: the browser's Back comes to the same link again
  deepRun.current = async () => {
    if (!target) return
    const fresh = followed()
    const open = (is: (t: Tab) => boolean) => { const t = tabsNow.current.find(is); if (t) { toPane(t.pane); setActive(t.pane, t.id) } return !!t }
    if (target.kind === 't') {
      const db = target.database, on = showing(sid)?.database ?? i.database
      if (db !== undefined && db !== on && !(await confirm(`Switch to ${db}?`, `The link is to ${target.table} on ${db}. This workspace is on ${on}.`, `Switch to ${db}`, `Stay on ${on}`) && await switchDb(db))) return
      const ref: ObjRef = { Schema: target.schema === '-' ? '' : target.schema, Name: target.table, Kind: 'table' }
      const same = (a?: FilterSet) => JSON.stringify(a) === JSON.stringify(target.filter)
      // the filters of a link are where its tab started: Back to it shows that tab as it was left. A link that is followed anew asks for its rows
      if (target.filter && open((t) => t.kind === 'table' && sameRef(t.obj, ref) && same(liveFilters.current[t.id] ?? t.filters))) return
      if (!(target.filter && fresh) && open((t) => t.kind === 'table' && sameRef(t.obj, ref) && same(t.from))) return
      return target.filter ? openHit(ref, target.filter) : openObj(ref, true, undefined, true)
    }
    if (open((t) => t.kind === 'query' && t.saved?.Path === target.path)) return
    try {
      const q = (await api<(SavedRef & { SQL: string })[]>('GET', '/queries')).find((x) => x.Path === target.path)
      q ? newQuery(q.SQL, false, q) : notify(`No saved query ${target.path}`)
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  // entries of the tab menu (menus.Tab), by action name
  const tabAction = (a: string, id: number) => {
    switch (a) {
      case 'close_tab': return close(id)
      case 'close_other_tabs': return closeOthers(id)
      case 'close_tabs_right': return closeRight(id)
      case 'close_all_tabs': return closeWhere(() => false)
      case 'rename_tab': return rename(id)
      case 'move_tab_left': return moveTab(id, -1)
      case 'move_tab_right': return moveTab(id, 1)
      case 'copy_link': { // (a plain link: the token fragment would hand the API to whoever the link is pasted to) a table or saved-query tab copies its own link, any other tab the workspace link. The database is left out only where there is one and never another
        const t = tabs.find((x) => x.id === id), path = t?.kind === 'query' ? t.saved?.Path : undefined
        const fs = t ? liveFilters.current[t.id] ?? (t.kind === 'table' ? t.filters : undefined) : undefined // the filters applied now, not the ones the tab opened with
        const rel = t?.kind === 'table' ? tableLink(sid, t.obj.Schema, t.obj.Name, (nDbs ?? 0) < 2 && i.caps.NoDatabases ? '' : showing(sid)?.database ?? i.database, fs?.Filters?.length ? fs : undefined) : path ? queryLink(sid, path) : `/s/${sid}`
        return void copyText(location.origin + rel).then(() => notify('Copied the link'), (e) => notify(String(e)))
      }
      case 'open_window': return openWindow(`/s/${sid}`) // the token is handed over through storage, not the URL (WU-5)
    }
  }
  // entries of the database picker's menu (menus.Database)
  const dbAdmin = async (op: string, db: string, opts?: Record<string, string>) => {
    try {
      const p = await api<Plan>('POST', `/sessions/${sid}/plan/admin`, { Op: op, Ref: { Schema: '', Name: db, Kind: '' }, Opts: opts })
      if (op === 'drop_database' && db === i.database) p.then = { emptied: tabs.flatMap((t) => (t.kind === 'table' ? [t.obj] : [])) } // Redis: the open one stays, without its keys
      setPlan(p)
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  const dbAction = async (a: string, db: string) => {
    switch (a) {
      case 'open': return db === i.database ? undefined : switchDb(db)
      case 'open_workspace': // a second workspace for this connection, on that database
        return goTo(async (still) => { const r = await openSession(i.name, still); await api('POST', `/sessions/${r.id}/database`, { Name: db }); return r })
      case 'copy_name': return void copyText(db).then(() => notify('Copied the name'), (e) => notify(String(e)))
      case 'new_database': return kick('new_database')
      case 'rename': { const n = await ask(`Rename ${db} to`, db); if (n && n !== db) dbAdmin('rename_database', db, { new_name: n }); return }
      case 'drop': {
        const noun = i.caps.DatabaseNoun || 'database', empties = !!i.caps.NoNewDB // Redis: a db index is emptied, and only the open one can be
        if (empties && db !== i.database) return notify(`only the open ${noun} can be emptied; open ${db} first`)
        if (!empties && db === i.database) return notify('the open database cannot be dropped; open another one first')
        const t = await askMatch(empties ? `Empty ${noun} ${db}? This deletes everything in it. Type ${db} to confirm` : `Type ${db} to drop it`, db, `On ${i.name}`)
        if (t === null) return
        if (t !== db) return notify(`The names did not match; nothing ${empties ? 'deleted' : 'dropped'}.`)
        return dbAdmin('drop_database', db)
      }
    }
  }
  const onPlugin = async () => {
    const c = contextOf(), cur = tabs.find((t) => t.id === active), selection = window.getSelection()?.toString() ?? ''
    const cell = c === 'editor' || c === 'sidebar' || c === 'global' ? '' : await gridCell()
    setPluginCtx({ context: c === 'editor' ? 'editor' : c === 'sidebar' ? 'sidebar' : c === 'global' ? '' : 'grid', object: cur?.kind === 'table' ? cur.obj : undefined, selection, cell })
    setTool('plugins')
  }
  const insertSql = (text: string) => {
    const ev = new CustomEvent('manydb:insert', { detail: { text }, cancelable: true })
    window.dispatchEvent(ev)
    if (!ev.defaultPrevented) newQuery(text)
  }
  moved.current = async (p) => {
    const was = showing(sid)
    if (!was || moving.current || (p.database === was.database && p.schema === was.schema)) return
    if (isSending(sid)) { // what becomes of the change is said first; then the place is looked at again
      moving.current = true; notify(SENDING)
      while (isSending(sid)) await new Promise((ok) => setTimeout(ok, 200))
      moving.current = false
      const now = qc.getQueryData<SessionInfo>(['session', sid])
      return now && moved.current(now)
    }
    const stale = p.database === was.database ? [] : tabs.filter((t) => t.kind === 'table' || t.kind === 'diagram')
    const results = p.database !== was.database && tabs.some((t) => t.kind === 'query' && dirty.current[t.id])
    if (stale.length || results) {
      moving.current = true
      const lost = (stale.length ? ' Continuing closes the tabs of those tables.' : '') + (stale.some((t) => dirty.current[t.id]) ? ' Changes that were not sent in them are lost.' : '') + (results ? ` Changes in query results of ${was.database} can no longer be sent.` : '')
      const go = await confirm(`This workspace is now on ${p.database}`, `It was on ${was.database} when this page read its rows.${lost}`, `Continue on ${p.database}`, 'Not yet')
      moving.current = false
      if (!go) return
      const gone = new Set(stale.map((t) => t.id)), rest = tabsNow.current.filter((t) => !gone.has(t.id))
      setTabs(rest); setActives((a) => a.map((id, pane) => (gone.has(id) ? rest.filter((t) => t.pane === pane).at(-1)?.id ?? 0 : id)) as [number, number])
      if (!rest.some((t) => t.pane === 1)) { setSplit(false); setFocus(0) }
      trail.current = { list: [], i: -1 }
    }
    show(sid, p)
    notify(p.database === was.database ? `This workspace is now on the schema ${p.schema}` : `This workspace is now on ${p.database}`)
    qc.invalidateQueries()
  }
  const switchDb = async (name: string) => {
    if (tabs.length && !(await okToDrop(tabs) && await confirm('Switching closes all open tabs. Continue?', undefined, 'Switch'))) return false
    try { const at = await api<SessionInfo>('POST', `/sessions/${sid}/database`, { Name: name }); show(sid, at); setTabs([]); setActives([0, 0]); setSplit(false); setFocus(0); trail.current = { list: [], i: -1 }; qc.invalidateQueries(); return true } catch (e) { notify(e instanceof Error ? e.message : String(e)); return false }
  }
  const disconnect = async () => {
    if (!(await okToDrop(tabs))) return // unsent changes are asked about first, as they are when a tab closes
    const stops = stopsText(statementRuns(), jobs.running)
    if (stops && !(await confirm(`Disconnect ${i.name}?`, stops, 'Disconnect'))) return
    const still = choose()
    try { await api('DELETE', `/sessions/${sid}`) } catch (e) { if (!(e instanceof ApiError && e.status === 404)) return notify(`Could not disconnect: ${e instanceof Error ? e.message : e}. Try again.`) }
    ended.current = true; dropWorkspace(i.name); forget(sid); if (still()) { qc.clear(); nav({ to: '/' }) } }
  // goTo shows the session that open answers, unless the user has chosen another place before it was there
  const goTo = async (open: (still: () => boolean) => Promise<SessionInfo>) => {
    const still = choose()
    try { const r = await open(still); still() ? nav({ to: '/s/$sessionId', params: { sessionId: r.id } }) : closeSession(r.id) } catch (e) { if (still()) notify(e instanceof Error ? e.message : String(e)) }
  }
  // Switching keeps this session open on the server, so coming back is instant; Disconnect closes it.
  const switchTo = async (name: string) => {
    setSwitcher(false)
    const open = openSessions()[name]
    if (open && open !== sid) return nav({ to: '/s/$sessionId', params: { sessionId: open } })
    if (open === sid) return void choose() // the one on screen: a slower one chosen before does not come any more
    return goTo((still) => openSession(name, still))
  }
  // cancelling on PostgreSQL / MySQL also opens the process list when the server still runs something. The server needs a moment to end
  // the query that was cancelled, and like in the terminal keys pressed since then were meant for the editor, so the list stays away.
  const afterCancel = async () => {
    if ((i.caps.Dialect !== 'postgres' && i.caps.Dialect !== 'mysql') || !i.caps.ProcessList) return
    let typed = false
    const key = () => { typed = true }
    window.addEventListener('keydown', key)
    try {
      await new Promise((r) => setTimeout(r, 1000))
      if (stillRuns((await api<{ processes: ProcRow[] | null }>('GET', `/sessions/${sid}/processes`)).processes) && !typed) setTool((t) => t || 'procs')
    } catch { /* nobody asked for the list */ } finally { window.removeEventListener('keydown', key) }
  }
  const cancelQueries = () => { const c = stopSends(sid), n = cancelInflight(); if (n) afterCancel(); return notify(n ? `Cancelled ${n} running quer${n === 1 ? 'y' : 'ies'}` : c ? 'Cancelling the change…' : 'No queries are running') }
  const bindings = meta.data.keymap.bindings
  // the top bar's buttons: [web] toolbar names them in order (action names, plus history and saved_queries); unset = the built-in set
  const toolbar = (meta.data.web?.toolbar?.length ? meta.data.web.toolbar : ['new_query_tab', 'history', 'saved_queries', 'open_anything', 'help', 'disconnect']).flatMap((name) => {
    const key = (a: string) => { const b = bindings.find((x) => x.Action === a); return b ? ` (${b.NoPrefix ? '' : display(km!.prefix) + ' '}${display(b.Key)})` : '' }
    const known: Record<string, { label: string; title: string; on?: boolean; icon?: boolean; run: () => void }> = {
      new_query_tab: { label: 'New query', title: 'New query' + key('new_query_tab'), run: () => newQuery() },
      history: { label: 'History', title: 'History', on: drawer === 'history', run: () => setDrawer(drawer === 'history' ? '' : 'history') },
      saved_queries: { label: 'Saved queries', title: 'Saved queries', on: drawer === 'queries', run: () => setDrawer(drawer === 'queries' ? '' : 'queries') },
      open_anything: { label: 'Open anything', title: 'Open anything: tables, saved queries, databases and actions' + key('open_anything'), run: () => setPalette(true) },
      help: { label: '?', title: 'Key bindings' + key('help'), icon: true, run: () => setHelp(true) },
      disconnect: { label: 'Disconnect', title: 'Close this workspace', run: disconnect },
      jobs: { label: 'Jobs', title: 'Background jobs' + key('jobs'), on: drawer === 'jobs', run: () => setDrawer(drawer === 'jobs' ? '' : 'jobs') },
    }
    const b = bindings.find((x) => x.Action === name)
    const t = known[name] ?? (b && supported(name) ? { label: b.Desc, title: b.Desc + key(name), run: () => act.current(name) } : undefined)
    return t ? [{ name, ...t }] : []
  })
  const shortcutOf = (a: string) => { const b = bindings.find((x) => x.Action === a); return b ? (b.NoPrefix ? '' : display(km!.prefix) + ' ') + display(b.Key) : a }
  act.current = (action: string) => {
    const mine = tabs.filter((t) => t.pane === p) // tab keys cycle inside the focused pane
    const idx = mine.findIndex((t) => t.id === active)
    const go = (j: number) => { const t = mine[(j + mine.length) % mine.length]; if (t) { goPane.current = true; setActive(p, t.id) } }
    const n = /^tab_(\d)$/.exec(action)
    if (action.startsWith('plugin:')) return pluginRun.current(action.slice(7))
    const no = i.refused?.[action]
    if (no && !(action === 'process_list' && inflightCount() > 0)) return notify(no) // that key also cancels what runs
    switch (action) {
      case 'help': return setHelp(true)
      case 'reconnect': if (isSending(sid)) return notify(SENDING); return void confirm(`Reconnect to ${i.name}?`, reconnectText(tabs.reduce((n, t) => n + pendCount(holds.current[t.id]?.()?.pend), 0), tabs.reduce((n, t) => n + (lost.current[t.id] ?? 0), 0), tabs.some((t) => txOpen.current[t.id]), stopsText(statementRuns(), jobs.running)), 'Reconnect').then((ok) => { if (ok) reconnect() })
      case 'safe_mode': return setSafeDlg(true)
      case 'toggle_console': return zen ? notify(`The panels are hidden: ${shortcutOf('toggle_panels')} brings them back`) : setConsoleOn((c) => !c)
      case 'open_anything': return setPalette(true)
      case 'open_database': return !dbs.data ? notify(dbs.isError ? 'Could not list the databases' : 'Still loading the databases') : dbs.data.databases.length > 1 ? setDbMenu(true) : notify('Only one database here')
      case 'next_workspace': return cycle(1)
      case 'prev_workspace': return cycle(-1)
      case 'connection_details': return setInfoDlg(true)
      case 'settings': return setSettingsDlg(true)
      case 'open_file': return void openSqlFile().then(withFile, (e) => notify(e.message))
      case 'open_recent': return setRecentDlg(true)
      case 'close_other_connections': return closeOtherConns()
      case 'cancel_queries': return cancelQueries()
      case 'close_other_tabs': return active && closeOthers(active)
      case 'close_tabs_right': return active && closeRight(active)
      case 'close_all_tabs': return closeWhere(() => false)
      case 'rename_tab': return active && rename(active)
      case 'focus_left': case 'focus_right': case 'focus_up': case 'focus_down': return void moveFocus(action.slice(6) as 'left')
      case 'new_query_tab': return newQuery()
      case 'new_tab': // [general] new_tab_opens = "empty": the sidebar takes the focus instead of an editor opening
        if (meta.data.config.general.NewTabOpens === 'empty') { setSide(true); setCollapsed(false); setZen(false); return kick('sidebar_search') }
        return newQuery()
      case 'close_pane': return closePane()
      case 'toggle_panels': setZen((z) => !z); return notify(zen ? 'Panels shown' : `Panels hidden: ${shortcutOf('toggle_panels')} brings them back`)
      case 'move_tab_left': return active && moveTab(active, -1)
      case 'move_tab_right': return active && moveTab(active, 1)
      case 'jobs': return setDrawer((d) => (d === 'jobs' ? '' : 'jobs'))
      case 'lock': return meta.data.security?.passcode ? void window.dispatchEvent(new Event(LOCK_EVENT)) : notify('No passcode is set: run manydb -set-passcode and add the [security] line')
      case 'assistant_new': case 'assistant_clear': case 'assistant_history': { // the assistant tab answers; open (or show) it first
        const ex = tabs.find((t) => t.kind === 'assistant')
        if (!ex) return addTab({ kind: 'assistant', first: action }) // its code may still be on the way: the tab does it when it is there, where a timer would come too early, or after the first typed words
        if (actives[ex.pane] !== ex.id) { openPage('assistant'); return kick(action) }
        break
      }
      case 'close_tab': return active && close(active)
      case 'next_tab': return go(idx + 1)
      case 'prev_tab': return go(idx - 1)
      case 'toggle_sidebar': setSide((s) => !s); return setCollapsed((c) => !c)
      case 'disconnect': case 'quit': return disconnect()
      case 'reload': return qc.invalidateQueries()
      case 'open_connection': case 'switch_session': case 'workspaces': return setSwitcher(true)
      case 'new_session': setAskDb(sid); return setSwitcher(true)
      case 'search_in_database': return setTool('search')
      case 'process_list': return inflightCount() > 0 ? cancelQueries() : setTool('procs') // the same key: cancel while something runs, the process list otherwise
      case 'schema_diff': return setTool('schemadiff')
      case 'data_diff': return setTool('datadiff')
      case 'fake_rows': { const t = tabs.find((x) => x.id === active); return t?.kind === 'table' ? setFake(t.obj) : notify('Open a table first: fake data fills the table of the current tab') }
      case 'mcp_log': return setTool('mcp')
      case 'schedules': return setTool('schedules')
      case 'audit_log': return setTool('audit')
      case 'shared_folders': return setTool('shared')
      case 'notebook': case 'publish_notebook': {
        const t = tabs.find((x) => x.id === active)
        if (t?.kind !== 'query') return notify('open a SQL editor tab first: the notebook is its text')
        const text = texts.current[t.id] ?? t.text
        if (!text.trim()) return notify('the editor is empty')
        return action === 'notebook' ? setNotebook({ text, title: tabText(t) }) : setPublishing({ title: 'Publish this notebook', name: tabText(t), folder: 'notebooks', text })
      }
      case 'clear_console': return void api('DELETE', '/console').then(() => { qc.invalidateQueries({ queryKey: ['console'] }); notify('Console cleared') }, (e) => notify(String(e.message ?? e)))
      case 'users': return setTool('users')
      case 'backup': return setTool('backup')
      case 'restore': return setTool('restore')
      case 'plugins': return onPlugin()
      case 'diagram': case 'metrics': case 'assistant': return openPage(action)
      case 'query_builder': return openBuilder()
      case 'go_back': return walk(-1)
      case 'go_forward': return walk(1)
      case 'split_right': return splitRight()
    }
    if (action === 'next_pane' || action === 'prev_pane') { // a query tab with stacked editors answers first; otherwise the pane split does
      const ev = new CustomEvent('manydb:action', { detail: { action }, cancelable: true })
      window.dispatchEvent(ev)
      if (ev.defaultPrevented) return
      return split ? toPane(1 - focus) : notify('No split: use Split pane right or Split pane down first')
    }
    if (n) return mine[Number(n[1]) - 1] && go(Number(n[1]) - 1)
    // tab-level actions: the active tab (or the sidebar) claims the event by calling preventDefault
    const ev = new CustomEvent('manydb:action', { detail: { action }, cancelable: true })
    window.dispatchEvent(ev)
    if (!ev.defaultPrevented) notify(supported(action) || !bindings.some((b) => b.Action === action) ? `${bindings.find((b) => b.Action === action)?.Desc ?? action}: nothing to do here` : `Not in the web UI: ${bindings.find((b) => b.Action === action)?.Desc ?? action}`)
  }

  // The frame has two forms. With the sidebar on screen it owns the connection: who the workspace is connected to at its top, the
  // connection's state and the bar's other buttons at its bottom, and the main column starts with the tabs. On a phone, where the
  // sidebar is a drawer, and with the sidebar hidden, one bar above the tabs holds them instead.
  const inSide = !phone && !collapsed && !zen
  const barItem = (name: string) => toolbar.find((t) => t.name === name)
  const find = barItem('open_anything'), fresh = barItem('new_query_tab'), leave = barItem('disconnect'), keys = barItem('help')
  const rest = toolbar.filter((t) => !['open_anything', 'new_query_tab', 'disconnect', 'help', 'jobs'].includes(t.name))
  const modeChip = <button className="chip flex-none bg-transparent font-medium hover:text-ink hover:border-ink-3 hover:bg-transparent cursor-pointer" title="Safe mode decides what needs confirmation before it is sent. Click to change it." onClick={() => setSafeDlg(true)}>{i.levelLabel}</button>
  const readOnlyChip = i.readOnly && <span className="chip flex-none border-del text-del" title="This connection refuses every statement that changes data">read only</span>
  const dbSwitch = (
    <>
      {(dbs.data?.databases.length ?? 0) > 1 && (
        <div className="relative max-[760px]:min-w-0">
          <button ref={dbBtn} className="max-w-full flex items-center gap-1.5 px-2 py-0.5 font-medium text-body border-transparent hover:border-rule-2 aria-expanded:border-rule-2" onClick={() => setDbMenu(!dbMenu)} aria-expanded={dbMenu} aria-haspopup="menu" title={`Switch ${i.caps.DatabaseNoun || 'database'}`}><span className="truncate">{i.database}</span><Icon n="caret" size={12} className="opacity-80" /></button>
          {dbMenu && (
            <Layer onClose={() => setDbMenu(false)}>
              <SwitcherMenu loaded label={i.caps.DatabaseNoun || 'Databases'} style={dbBtn.current ? place(dbBtn.current.getBoundingClientRect(), { width: 260, height: 420 }) : { left: 0, top: 40 }}>
                {dbs.data!.databases.map((d) => (
                  <div key={d} className={`group flex items-center rounded-sm hover:bg-raised ${d === i.database ? 'bg-raised' : ''}`} onContextMenu={(e) => { e.preventDefault(); setDbMenuAt({ x: e.clientX, y: e.clientY, db: d }) }}>
                    <button role="menuitem" className={`${SW_ITEM} flex-1 min-w-0 ${d === i.database ? 'btn-on' : ''}`} autoFocus={d === i.database} onKeyDown={(e) => { if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDbMenuAt({ x: r.left + 24, y: r.bottom, db: d }) } }} onClick={() => { setDbMenu(false); if (d !== i.database) switchDb(d) }}>
                      <span className="flex-1 min-w-0 truncate">{d}</span>{d === i.database && <span className="text-ink-2">current</span>}
                    </button>
                    <button className="btn-ghost btn-icon opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" aria-label={`Actions for ${d}`} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setDbMenuAt({ x: r.left, y: r.bottom, db: d }) }}><Icon n="more" /></button>
                  </div>
                ))}
              </SwitcherMenu>
            </Layer>
          )}
        </div>
      )}
    </>
  )
  const lostText = (jobs.lost || jobs.away) && <span className="text-del">: {jobs.away === 'session' ? 'closed' : jobs.away ? 'server stopped' : 'no answer'}</span>
  const place_ = <span className="font-mono">{i.database}{i.schema && i.caps.Schemas ? `.${i.schema}` : ''}</span>
  // the status line: under the sidebar's list when the sidebar has the connection, across the bottom of the window otherwise
  const status = (
    <div className={`flex items-center flex-none border-t border-rule text-caption text-ink-2 ${inSide ? 'gap-0.5 h-8 px-1.5' : 'gap-3 h-6 px-3 bg-panel'}`} role="contentinfo" aria-label="Status">
      <button className="btn-ghost px-1.5 py-0 leading-5 text-inherit min-w-0 truncate" title="Reconnect: closes this connection and opens it again, keeping the tabs" onClick={() => act.current('reconnect')}><span className={jobs.lost || jobs.away ? 'text-del' : 'text-new'} aria-hidden>●</span> {inSide ? place_ : i.name}{lostText}</button>
      <button className="btn-ghost flex-none px-1.5 py-0 leading-5 text-inherit" onClick={() => setInfoDlg(true)} title="Connection details">details</button>
      {!inSide && <span className="truncate max-[760px]:hidden">{place_}</span>}
      <span className="flex-1" />
      <button className={`btn-ghost flex-none px-1.5 py-0 leading-5 ${drawer === 'jobs' ? 'btn-on' : 'text-inherit'}`} aria-pressed={drawer === 'jobs'} title="Background jobs: imports, exports, backups, searches" onClick={() => setDrawer(drawer === 'jobs' ? '' : 'jobs')}>Jobs{jobs.jobs.length ? <span className={`ml-1.5 chip ${jobs.running ? 'border-accent text-accent-ink' : ''}`}>{jobs.running || jobs.jobs.length}</span> : ''}</button>
      {inSide && keys && <button className="btn-ghost btn-icon flex-none text-inherit" aria-label={keys.title} title={keys.title} onClick={keys.run}>{keys.label}</button>}
    </div>
  )
  const sideHead = inSide && (
    <>
      <div className="flex items-center h-10 flex-none px-1.5 border-b border-rule">
        <button ref={swBtn} className="btn-ghost btn-still flex items-center gap-2.5 flex-1 min-w-0 h-8 pl-1 pr-2 text-left text-ink aria-expanded:bg-soft" onClick={() => setSwitcher(!switcher)} aria-expanded={switcher} aria-haspopup="menu" aria-label={i.name} title={`${i.name}: switch connection`}>
          <span className="grid place-items-center size-6 flex-none rounded-md bg-accent text-on-accent"><Logo driver={i.driver} size={14} className="text-inherit" /></span>
          <span className="flex flex-col gap-[3px] flex-1 min-w-0"><span className="truncate font-semibold leading-none">{i.name}</span><span className="overflow-hidden text-ellipsis whitespace-nowrap font-mono text-caption leading-none text-ink-3">{i.serverInfo}{i.encoding ? `, ${i.encoding}` : ''}</span></span>
          <Icon n="caret" size={12} className="text-ink-3" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 flex-none pl-2.5 pr-1.5 pt-2">
        {modeChip}{readOnlyChip}{dbSwitch}<span className="flex-1" />
        {leave && <button className="btn-ghost flex-none" title={leave.title} onClick={leave.run}>{leave.label}</button>}
      </div>
    </>
  )
  const sideFoot = inSide && (
    <>
      {rest.length > 0 && <div className="flex flex-col gap-px flex-none py-1.5 border-t border-rule">{rest.map((t) => <button key={t.name} className={`btn-ghost btn-still flex items-center gap-2 mx-1.5 px-1.5 py-[3px] text-left ${t.on ? 'btn-on' : ''}`} aria-pressed={t.on === undefined ? undefined : t.on} title={t.title} onClick={t.run}>{NAV_ICON[t.name] && <Icon n={NAV_ICON[t.name]!} className="text-ink-3" />}<span className="flex-1 min-w-0 truncate">{t.label}</span></button>)}</div>}
      {status}
    </>
  )

  return (
    <div className="flex flex-col h-full overflow-x-clip" style={accent} data-zen={zen || undefined}>
      <Favicon color={accentColor} />
      {/* the rail: the connection's colour across the top of the window, a line thicker on a database that is not a scratch one */}
      <div className={`flex-none bg-accent ${risky ? 'h-[3px]' : 'h-0.5'}`} role={risky ? 'note' : undefined} aria-hidden={risky ? undefined : true} aria-label={risky ? `${i.tag} database` : undefined} title={risky ? `${i.tag}: this is not a scratch database` : undefined} />
      <h1 className="sr-only">manydb</h1>
      {!inSide && (
        <div className="relative flex items-center gap-2.5 h-10 flex-none text-small px-2 bg-panel border-b border-rule max-[760px]:gap-2">
          <button className="hidden flex-none max-[760px]:inline-block" onClick={() => setSide(!side)} aria-expanded={side}>Objects</button>
          <button ref={swBtn} className="btn-still flex items-center gap-2 min-w-0 px-2 bg-accent text-on-accent font-semibold hover:bg-accent hover:brightness-110 aria-expanded:brightness-110" onClick={() => setSwitcher(!switcher)} aria-expanded={switcher} aria-haspopup="menu" title={`${i.name}: switch connection`}>
            <Logo driver={i.driver} size={14} className="text-inherit opacity-85 flex-none" /><span className="truncate">{i.name}</span><Icon n="caret" size={12} className="opacity-80 flex-none" />
          </button>
          <span className="font-mono text-caption text-ink-3 truncate min-w-0 shrink max-[760px]:hidden">{i.serverInfo}{i.encoding ? `, ${i.encoding}` : ''}</span>
          {modeChip}{readOnlyChip}{dbSwitch}
          <span className="flex-1 min-w-0" />
          {toolbar.map((t) => <button key={t.name} className={`btn-ghost py-[3px]! flex-none ${KEEP.has(t.name) ? 'max-[760px]:hidden' : 'max-[980px]:hidden'} ${t.icon ? 'btn-icon w-7!' : 'px-2.5!'} ${t.on ? 'btn-on' : ''}`} aria-pressed={t.on === undefined ? undefined : t.on} aria-label={t.icon ? t.title : undefined} title={t.title} onClick={t.run}>{t.label}</button>)}
          <button className="btn-icon flex-none hidden max-[980px]:inline-grid" aria-label="Menu" aria-haspopup="menu" title="More: new query, history, saved queries, open anything, key bindings, disconnect" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMobileMenu({ x: r.right - 220, y: r.bottom + 2 }) }}><Icon n="more" /></button>
        </div>
      )}
      {switcher && (
        <Layer onClose={() => { setSwitcher(false); setAskDb(null) }}>
          <SwitcherMenu loaded={!conns.isLoading} label="Connections" style={swBtn.current ? place(swBtn.current.getBoundingClientRect(), { width: 260, height: 420 }) : { left: 0, top: 40 }}>
            {conns.isLoading && <div className="p-2.5 text-body text-ink-2">Loading…</div>}
            {(conns.data ?? []).map((c) => {
              const open = openSessions()[c.Name]
              // [general] show_connection_name / show_database_name pick the parts of an open workspace's label; with neither set both show
              const g = meta.data.config.general, showConn = !!g.ShowConnectionName || !g.ShowDatabaseName, showDb = !!g.ShowDatabaseName || !g.ShowConnectionName
              const dbName = c.Name === i.name ? i.database : opens.data?.[c.Name] || 'open'
              return (
                <button key={c.Name} role="menuitem" aria-current={c.Name === i.name || undefined} className={`${SW_ITEM} ${c.Name === i.name ? 'btn-on' : ''}`} onClick={() => switchTo(c.Name)} style={{ '--c': themed(c.Color) } as CSSProperties}>
                  <span className="w-1 h-[18px] rounded-[1px] bg-[var(--c,var(--rule-2))]" aria-hidden /><Logo driver={c.Driver} size={14} /><span className="flex-1 min-w-0 truncate">{open && !showConn ? dbName : c.Name}</span>
                  {open && showConn && showDb && <span className="text-ink-2">{dbName}</span>}
                </button>
              )
            })}
            <hr className="border-t border-rule my-1.5" />
            <button role="menuitem" className={SW_ITEM} onClick={() => { setSwitcher(false); closeOtherConns() }}>Close other connections</button>
            <button role="menuitem" className={SW_ITEM} onClick={() => { setSwitcher(false); setTool('mcp') }}>MCP activity</button>
            <button role="menuitem" className={SW_ITEM} onClick={() => nav({ to: '/' })}>All connections</button>
            {(meta.data?.login || meta.data?.secure) && <button role="menuitem" className={SW_ITEM} onClick={() => { setSwitcher(false); logOut() }}>Log out</button>}
          </SwitcherMenu>
        </Layer>
      )}
      {mobileMenu && <TabMenu x={mobileMenu.x} y={mobileMenu.y} onClose={() => setMobileMenu(null)} items={[['New query', () => newQuery()], ['History', () => setDrawer(drawer === 'history' ? '' : 'history')], ['Saved queries', () => setDrawer(drawer === 'queries' ? '' : 'queries')], ['Open anything', () => setPalette(true)], ['Key bindings', () => setHelp(true)], ['-', () => {}], ['Disconnect', disconnect]]} />}
      <div className="flex flex-1 min-h-0 relative">
        {side && <div className="hidden max-[760px]:block fixed inset-0 z-[25] bg-backdrop" onClick={() => setSide(false)} aria-hidden />}
        <Boundary name="The sidebar" className="w-60 flex-none p-4 border-r border-rule bg-panel" of={i.database}>
        <Sidebar key={i.database} open={side} collapsed={collapsed || zen} sid={sid} info={i} meta={meta.data} onOpen={openObj} onQueryText={newQuery} onPlan={setPlan} notify={notify} onDiagram={(o) => openPage('diagram', o)} onBuild={openBuilder} head={sideHead || undefined} foot={sideFoot || undefined} current={(() => { const t = tabs.find((x) => x.id === active); return t?.kind === 'table' ? t.obj : undefined })()} />
        </Boundary>
        <div className="flex flex-col flex-1 min-w-0 min-h-0">
        <div className="flex flex-1 min-h-0 relative">
        <div className={`flex-1 min-w-0 grid bg-canvas grid-rows-[auto_minmax(0,1fr)] ${split ? 'grid-cols-2 max-[760px]:grid-cols-1 max-[760px]:grid-rows-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]' : 'grid-cols-1'}`}>
          {(split ? [0, 1] : [0]).map((pn) => (
            <div key={pn} className={`@container flex min-w-0 bg-[var(--tabs-bg,var(--panel))] border-t-2 ${split && pn === focus ? 'border-t-accent' : 'border-t-transparent'} ${pn ? 'col-start-2 row-start-1 border-l border-l-rule max-[760px]:col-start-1 max-[760px]:row-start-3' : 'col-start-1 row-start-1'}`}>
              <div className="flex flex-1 h-[37px] min-w-0 text-small overflow-x-auto scroll-pr-9 [scrollbar-width:none] shadow-[inset_0_-1px_0_var(--rule)] max-[760px]:h-8" onMouseDownCapture={() => enterPane(pn)} onFocusCapture={() => setFocus(pn)} onDoubleClick={(e) => { if (e.target === e.currentTarget) { setFocus(pn); act.current('new_tab') } }} role="tablist" data-tabbar aria-label={split ? `Tabs, pane ${pn + 1}` : 'Tabs'}>
                {tabs.filter((t) => t.pane === pn).map((t) => (
                  <div key={t.id} role="tab" aria-selected={t.id === actives[pn]} tabIndex={t.id === actives[pn] ? 0 : -1} draggable
                    title={t.kind === 'table' ? (t.obj.Schema ? `${t.obj.Schema}.${t.obj.Name}` : t.obj.Name) : t.name}
                    className={`group flex flex-none min-w-[132px] max-w-[240px] items-center gap-1 pl-3 pr-1.5 cursor-pointer whitespace-nowrap border-r border-rule hover:text-ink max-[760px]:min-w-0 max-[760px]:max-w-none ${t.id === actives[pn] ? 'max-[760px]:w-[168px] text-ink bg-[var(--tab-active-bg,var(--canvas))] shadow-[inset_0_2px_0_var(--accent)]' : 'max-[760px]:w-[132px] text-ink-2 hover:bg-hover'} ${dragTab === t.id ? 'opacity-40' : ''}`}
                    onClick={() => setActive(pn, t.id)} onContextMenu={(e) => { e.preventDefault(); setTmenu({ x: e.clientX, y: e.clientY, id: t.id }) }}
                    onKeyDown={(e) => { // keyboard: the arrows, Home and End show the next, first and last tab, shift+F10 / the menu key opens its menu, alt+shift+arrows move it
                      if (e.target !== e.currentTarget) return
                      const r = e.currentTarget.getBoundingClientRect()
                      if (e.key === 'Enter') setActive(pn, t.id)
                      else if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                        e.preventDefault()
                        const mates = tabs.filter((x) => x.pane === pn), n = mates.findIndex((x) => x.id === t.id), last = mates.length - 1
                        const to = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowRight' ? (n === last ? 0 : n + 1) : n === 0 ? last : n - 1
                        setActive(pn, mates[to].id); e.currentTarget.parentElement!.querySelectorAll<HTMLElement>(':scope > [role=tab]')[to].focus()
                      }
                      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); setTmenu({ x: r.left, y: r.bottom, id: t.id }) }
                      else if (e.altKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); moveTab(t.id, e.key === 'ArrowLeft' ? -1 : 1) }
                    }}
                    onDragStart={(e) => { setDragTab(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-manydb-tab', String(t.id)) }} onDragEnd={() => setDragTab(null)}
                    onDragOver={(e) => { if (dragTab !== null && dragTab !== t.id) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
                    onDrop={(e) => { if (dragTab === null) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); reorder(dragTab, t.id, e.clientX > r.left + r.width / 2); setDragTab(null) }}>
                    <span className={`flex-1 min-w-0 truncate mr-1 ${t.kind === 'table' ? 'font-mono' : 'font-medium'}`}>{TAB_ICON[t.kind] && <Icon n={TAB_ICON[t.kind]!} className={`inline-block! align-[-2.5px] mr-1.5 ${t.id === actives[pn] ? 'text-accent-ink' : 'text-ink-3'}`} />}{t.kind === 'table' && t.obj.Schema && t.obj.Schema !== i.schema && <span className="text-ink-3 text-caption">{t.obj.Schema}.</span>}{tabLabel(t)}</span>
                    <button className={`btn-ghost btn-icon flex-none ${t.id === actives[pn] ? TAB_MENU : TAB_BTN}`} tabIndex={t.id === actives[pn] ? 0 : -1} aria-label={`Menu of ${tabText(t)}`} aria-haspopup="menu" aria-expanded={tmenu?.id === t.id} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setTmenu({ x: r.left, y: r.bottom, id: t.id }) }}><Icon n="caret" /></button>
                    <button className={`btn-ghost btn-icon flex-none ${dirtyIds.has(t.id) ? 'text-edit hover:text-ink' : t.id === actives[pn] ? '' : TAB_BTN}`} tabIndex={t.id === actives[pn] ? 0 : -1} aria-label={dirtyIds.has(t.id) ? `Close ${tabText(t)} (has unsent changes)` : `Close ${tabText(t)}`} title={dirtyIds.has(t.id) ? 'Unsent changes. Click to close.' : 'Close'} onClick={(e) => { e.stopPropagation(); removes(() => close(t.id))(e) }}>{dirtyIds.has(t.id) ? <><span className="size-[7px] my-[6.5px] rounded-full bg-current group-hover:hidden [button:hover_&]:hidden" aria-hidden /><span className="hidden group-hover:inline-flex"><Icon n="x" /></span></> : <Icon n="x" />}</button>
                  </div>
                ))}
                <button className="btn-ghost btn-icon self-center ml-1 flex-none sticky right-0 bg-[var(--tabs-bg,var(--panel))] text-ink-3 hover:text-ink" aria-label="New query tab" title={`New query (${shortcutOf('new_query_tab')})`} onClick={() => { setFocus(pn); newQuery() }}><Icon n="plus" /></button>
              </div>
              {/* beside the tabs, never inside their scroller: what the bar would hold when the sidebar has the connection */}
              {inSide && pn === (split ? 1 : 0) && (find || fresh) && (
                <div className="flex items-center gap-1.5 flex-none pl-1.5 pr-2 shadow-[inset_0_-1px_0_var(--rule)]">
                  {/* a field to look at, a button to press: in a row under 760px (a split, an open side panel) only its icon is left */}
                  {find && <button className="btn-still flex items-center gap-2 h-7 w-56 py-0 px-2 bg-canvas border-rule text-ink-3 font-normal text-left hover:bg-canvas hover:border-rule-2 hover:text-ink-2 @max-[760px]:w-auto" aria-label={find.label} title={find.title} onClick={find.run}><Icon n="search" /><span className="flex-1 @max-[760px]:hidden">{find.label}</span><kbd className="@max-[760px]:hidden">{shortcutOf('open_anything')}</kbd></button>}
                  {fresh && <button className="flex-none" title={fresh.title} onClick={fresh.run}>{fresh.label}</button>}
                </div>
              )}
            </div>
          ))}
          {!tabs.some((t) => t.pane === 0) && <div className={`${EMPTY} col-start-1 row-start-2`} data-pane={0} onMouseDownCapture={() => enterPane(0)} onFocusCapture={() => setFocus(0)}>
            <p className="m-0 text-ink">Pick a table from the list, or start a new query.</p>
            <p className="mt-4 mb-0 flex flex-wrap gap-2"><button className="btn-primary" onClick={() => newQuery()}>New query</button><button onClick={() => setPalette(true)}>Open anything</button><button onClick={() => setHelp(true)}>Key bindings</button></p>
            <p className="mt-5 mb-0 text-small leading-relaxed text-ink-3"><kbd>{shortcutOf('new_query_tab')}</kbd> for a query, <kbd>{shortcutOf('open_anything')}</kbd> to open anything, <kbd>{shortcutOf('help')}</kbd> for the list.</p>
          </div>}
          {split && !tabs.some((t) => t.pane === 1) && <div className={`${EMPTY} col-start-2 row-start-2 max-[760px]:col-start-1 max-[760px]:row-start-4`} data-pane={1} onMouseDownCapture={() => enterPane(1)} onFocusCapture={() => setFocus(1)}>This pane is empty. Open a tab here, or <button className="btn-ghost btn-still p-0 border-0 rounded-sm font-normal text-ink underline decoration-ink-3 underline-offset-[3px] hover:bg-transparent hover:decoration-ink" onClick={splitRight}>close the split</button>.</div>}
          {(ghost ? [...tabs, ghost.tab] : tabs).map((t) => { // ghost: the table tab a click has just replaced, kept alive out of sight (see ghost)
            const shownHere = t.id === actives[t.pane] && (split || t.pane === 0), live = shownHere && t.pane === p // only the focused pane answers keys
            return (
              <div key={t.id} className={`min-h-0 min-w-0 flex flex-col row-start-2 outline-none ${t.pane ? 'col-start-2 border-l border-rule max-[760px]:col-start-1 max-[760px]:row-start-4' : 'col-start-1'}`} hidden={!shownHere} data-pane={t.pane} onMouseDownCapture={() => enterPane(t.pane)} onFocusCapture={(e) => { noteFocus(e.currentTarget, e.target); setFocus(t.pane) }}
                onDragOver={(e) => { if (!e.dataTransfer.types.includes('Files') || ownFileField(e)) return; e.preventDefault(); if (modalOpen()) e.dataTransfer.dropEffect = 'none' }} onDrop={(e) => dropFile(t, e)}>
                <Boundary name="This tab" note={t.kind === 'table' ? (dirtyIds.has(t.id) ? 'Its unsent changes are kept, and are back after Try again.' : undefined) : t.kind === 'query' ? 'Its text is kept.' : undefined} onFail={() => tabFailed(t)} onClose={() => close(t.id)}>
                <SendTab.Provider value={t.id}>
                {t.kind === 'table' ? <DataTab sid={sid} info={i} meta={meta.data!} obj={t.obj} initFilters={t.filters} again={t.again} initView={t.view} carry={t.carry} onHold={(get) => { holds.current[t.id] = get }} notify={notify} active={live} onFollow={openHit} onDirty={(d, n) => markDirty(t.id, d, n)} onFilters={(f) => { liveFilters.current[t.id] = f; draft.current.touch() }} onSql={newQuery} onRenamed={(n) => renamedObj(t.obj, n)} />
                  : t.kind === 'query' ? <QueryTab onSql={newQuery} onBuild={() => openBuilder()} sid={sid} info={i} meta={meta.data!} tabKey={`${i.name}/tab${t.n}`} initial={t.text} initSecond={t.second} onSecond={(x) => { seconds.current[t.id] = x; schedule(); draft.current.touch() }} autorun={t.autorun} fresh={t.fresh} notify={notify} shown={live} onCancel={afterCancel} onText={(x) => { texts.current[t.id] = x; schedule(); draft.current.touch() }} onDirty={(d, n) => markDirty(t.id, d, n)} onTx={(x) => { txOpen.current[t.id] = x }} onClose={() => close(t.id)}
                    saved={t.saved} onSaved={(q) => setTabs((l) => l.map((x) => (x.id === t.id ? { ...x, name: q?.Name ?? x.name, saved: q } as Tab : x)))} />
                  : t.kind === 'builder' ? <BuilderTab sid={sid} info={i} meta={meta.data!} tabKey={`${i.name}/builder${t.id}`} first={t.first} initial={t.query} onQuery={(q) => { built.current[t.id] = q; draft.current.touch() }} shown={live} notify={notify} onSql={newQuery} onCancel={afterCancel} onDirty={(d, n) => markDirty(t.id, d, n)} onTx={(x) => { txOpen.current[t.id] = x }} onClose={() => close(t.id)} />
                  : t.kind === 'diagram' ? <DiagramTab sid={sid} info={i} focus={t.focus} onStructure={(r) => openObj(r, true, 'structure')} onPlan={setPlan} />
                  : t.kind === 'metrics' ? <MetricsTab sid={sid} info={i} shown={shownHere} notify={notify} />
                  : <AssistantTab sid={sid} notify={notify} onRun={(q) => newQuery(q, true)} first={t.first} />}
                </SendTab.Provider>
                </Boundary>
              </div>
            )
          })}
        </div>
        <Boundary name="The side panel" dialog of={drawer} onClose={() => setDrawer('')}>
        {drawer === 'jobs' && <JobsDrawer sid={sid} jobs={jobs.jobs} items={meta.data.menus?.jobs} notify={notify} refetch={jobs.refetch} onClose={() => setDrawer('')} />}
        {(drawer === 'history' || drawer === 'queries') && <Drawer kind={drawer} sid={sid} onPlan={setPlan} conn={i.name} menus={meta.data.menus} dir={meta.data.queriesDir ?? ''} notify={notify} onUse={(t, q) => newQuery(t, false, q)} onRun={(t) => newQuery(t, true)} onInsert={insertSql} onPublish={setPublishing} onClose={() => setDrawer('')} />}
        </Boundary>
        </div>
          <Boundary name="The console" dialog onClose={() => setConsoleOn(false)}>
          {consoleOn && !zen && <ConsolePane sid={sid} conn={i.name} items={meta.data.menus?.console} notify={notify} onClose={() => setConsoleOn(false)} />}
          </Boundary>
        </div>
      </div>
      {!zen && !inSide && status}
      <Boundary name="This dialog" note="The tabs and their unsent changes are kept." dialog onClose={closeDialogs}>
      {dropImport && <ImportDialog sid={sid} table={dropImport.obj} file={dropImport.file} notify={notify} onClose={() => setDropImport(null)} before={() => askEdits(stagedIn([dropImport.obj]))} onDone={(agreed) => { if (agreed) dropEdits([dropImport.obj]); setDropImport(null); qc.invalidateQueries() }} />}
      {tmenu && <TabMenu x={tmenu.x} y={tmenu.y} label="Tab menu" onClose={() => setTmenu(null)} items={filterMenu(meta.data.menus?.tab ?? [{ label: 'Close', action: 'close_tab' }], {}).map((it): [string, () => void, string?] => [it.label, () => tabAction(it.action, tmenu.id), whyNot(it)])} />}
      {dbMenuAt && <TabMenu x={dbMenuAt.x} y={dbMenuAt.y} label={dbMenuAt.db} onClose={() => setDbMenuAt(null)} items={filterMenu(meta.data.menus?.database ?? [{ label: 'Open in current tab', action: 'open' }], { kind: 'database', caps: i.caps as unknown as Record<string, unknown> }).map((it): [string, () => void, string?] => [it.label, () => { setDbMenu(false); dbAction(it.action, dbMenuAt.db) }, whyNot(it)])} />}
      {safeDlg && <SafeModeDialog sid={sid} info={i} onClose={() => setSafeDlg(false)} onDone={() => { setSafeDlg(false); qc.invalidateQueries({ queryKey: ['session', sid] }) }} />}
      {infoDlg && <DetailsDialog sid={sid} info={i} onClose={() => setInfoDlg(false)} onSaved={() => { setInfoDlg(false); qc.invalidateQueries({ queryKey: ['session', sid] }) }} />}
      {settingsDlg && <SettingsDialog notify={notify} onClose={() => setSettingsDlg(false)} />}
      {recentDlg && <RecentDialog onClose={() => setRecentDlg(false)} onPick={(e) => openRecentFile(e).then(withFile, (e) => notify(e.message))} />}
      {palette && <PaletteHost sid={sid} info={i} dbs={dbs.data?.databases ?? []} bindings={bindings} onTable={(o, nt) => { goPane.current = true; openObj(o, true, undefined, !!nt) }} onSql={newQuery} onDb={switchDb} onAction={(a) => act.current(a)} onNotify={notify} onClose={() => setPalette(false)} />}
      {plan && <PlanDialog sid={sid} plan={plan} onClose={() => setPlan(null)} before={() => askEdits([...tabs.filter((t) => dirty.current[t.id] && goneWith(plan.then)(t)), ...stagedIn(plan.then?.emptied)])} onApplied={() => { const closed = afterPlan(plan.then); dropEdits(plan.then?.emptied); setPlan(null); objectsChanged(qc, sid); planWritten(qc, sid, plan.tables); notify(closed ? `Changes sent.${closed}` : plan.done ?? 'Changes sent') }}
        onFailed={(e) => { if (mayHaveSaved(e)) { objectsChanged(qc, sid); planWritten(qc, sid, plan.tables) } }} />}
      {pending && machine.current && <WhichKey prefix={km!.prefix} ctx={pending} keys={machine.current.bindings(pending).filter(offered())} help={km!.bindings.find((b) => b.Action === 'help' && !b.NoPrefix)?.Key} supported={supported} />}
      {tool === 'search' && <SearchDialog sid={sid} info={i} onClose={() => setTool('')} onOpen={openHit} />}
      {tool === 'users' && <UsersDialog sid={sid} info={i} onPlan={setPlan} onClose={() => setTool('')} />}
      {(tool === 'backup' || tool === 'restore') && <BackupDialog sid={sid} info={i} restore={tool === 'restore'} notify={notify} onClose={() => setTool('')} />}
      {tool === 'plugins' && <PluginsDialog sid={sid} ctx={pluginCtx} notify={notify} onSql={insertSql} onClose={() => setTool('')} />}
      {tool === 'mcp' && <McpDialog onClose={() => setTool('')} />}
      {tool === 'schedules' && <SchedulesDialog connection={i.name} onClose={() => setTool('')} />}
      {tool === 'audit' && <AuditDialog connection={i.name} onClose={() => setTool('')} />}
      {tool === 'shared' && <SharedDialog notify={notify} onClose={() => setTool('')} />}
      {publishing && <PublishDialog what={publishing} notify={notify} onClose={() => setPublishing(null)} />}
      {notebook && <NotebookDialog sid={sid} text={notebook.text} title={notebook.title} notify={notify} onClose={() => setNotebook(null)} />}
      {tool === 'schemadiff' && <SchemaDiffDialog sid={sid} info={i} notify={notify} onPlan={setPlan} onText={newQuery} onClose={() => setTool('')} />}
      {tool === 'datadiff' && <DataDiffDialog sid={sid} info={i} onPlan={setPlan} onClose={() => setTool('')} />}
      {fake && <FakeDataDialog sid={sid} obj={fake} onPlan={setPlan} notify={notify} onClose={() => setFake(null)} />}
      {tool === 'procs' && <ProcessDialog sid={sid} info={i} notify={notify} onClose={() => setTool('')} />}
      {help && <Help km={km!} onClose={() => setHelp(false)} />}
      </Boundary>
      {toast && (
        // above the status bar and a tab's footer, so its row count, paging and Load more stay in reach
        <div className="fixed bottom-[68px] max-[760px]:bottom-[104px] left-1/2 -translate-x-1/2 flex items-center gap-2 bg-[var(--notification-bg,var(--ink))] text-[var(--notification-fg,var(--canvas))] py-1.5 pr-1.5 pl-3.5 rounded-lg z-[60] font-medium max-w-[min(720px,90vw)] shadow-pop motion-safe:animate-rise" role="status">
          <span key={said} className="flex-1 min-w-0">{toast.split('\n').slice(0, 2).map((l, k) => <span key={k} className={k ? 'line-clamp-3 wrap-anywhere font-normal' : toast.includes('\n') ? 'block' : 'block truncate'}>{visible(clip(l.trim(), k ? 400 : 140))}</span>)}</span>
          {(toast.length > 140 || toast.includes('\n')) && <button className={TOAST_GHOST} onClick={() => setDetails(toast)}>Details</button>}
          <button className={TOAST_GHOST} onClick={() => setToast('')} aria-label="Dismiss"><Icon n="x" /></button>
        </div>
      )}
      {details && <Dialog title="Details" onClose={() => setDetails('')}><pre>{visible(details)}</pre><div className={ACTIONS}><button onClick={() => navigator.clipboard?.writeText(details)}>Copy</button><button className="btn-primary" onClick={() => setDetails('')}>Close</button></div></Dialog>}
    </div>
  )
}

// The panel of the connection menu and of the database list. They open by a key too, so the focus moves in at once, also while the
// list is still loading: keys typed then must not reach the grid or the SQL behind it. With the list there it goes to the current entry,
// unless it moved on already; closing the menu gives it back.
function SwitcherMenu({ loaded, label, style, children }: { loaded: boolean; label: string; style: CSSProperties; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useReturnFocus()
  useLayoutEffect(() => {
    const el = box.current!, at = document.activeElement
    if (at !== el && el.contains(at)) return
    ((loaded && (el.querySelector<HTMLElement>('[aria-current]') ?? el.querySelector<HTMLElement>('[role=menuitem]'))) || el).focus()
  }, [loaded])
  return <div ref={box} tabIndex={-1} className={`${SWITCHER} outline-none`} style={style} role="menu" aria-label={label} onKeyDown={menuKeys}>{children}</div>
}

const PROGRESS = "relative h-[2px] -mb-[2px] z-[4] overflow-hidden bg-accent/20 after:absolute after:inset-0 after:w-2/5 after:bg-accent after:animate-slide motion-reduce:after:animate-none motion-reduce:after:w-full motion-reduce:after:opacity-60"
// where the sidebar is a drawer (the same width the stylesheet's max-[760px] rules use)
// how long a double click may take: the table tab a click replaced waits this long
const DOUBLE_CLICK = 600
const PHONE = '(max-width: 760px)'
function usePhone() {
  return useSyncExternalStore((on) => { const m = matchMedia(PHONE); m.addEventListener('change', on); return () => m.removeEventListener('change', on) }, () => matchMedia(PHONE).matches)
}
// the icon before a tab's name says what kind of tab it is; before one of the sidebar's buttons, where it leads
const TAB_ICON: Record<string, IconName | undefined> = { table: 'table', query: 'query', builder: 'query' }
const NAV_ICON: Record<string, IconName | undefined> = { history: 'history', saved_queries: 'saved' }
const EMPTY = 'outline-none px-10 py-16 max-w-[52ch] text-ink-2 text-title leading-normal text-pretty max-[760px]:px-5 max-[760px]:py-10'
const START_H1 = 'm-0 text-display leading-[1.1] tracking-[-.02em] font-semibold text-balance'

// Ended is what a reload finds when the server no longer has the session. The tabs this browser tab had are still in its storage, SQL
// included, so it can connect again with them; they are dropped on the way back to the list.
function Ended({ sid, error: why }: { sid: string; error: Error }) {
  const nav = useNavigate()
  const [{ name, tabs: kept }] = useState(() => ({ name: Object.entries(openSessions()).find(([, s]) => s === sid)?.[0], tabs: loadTabs(sid) }))
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  // 410: the session is there, but its connection was edited or deleted since, so its name means another place now
  const old: { changed: 'edited' | 'deleted'; on: string } | undefined = why instanceof ApiError && why.status === 410 ? why.body : undefined
  const conns = useQuery({ queryKey: ['conns'], queryFn: () => api<Connection[]>('GET', '/connections'), enabled: !!old })
  const can = !!name && (!old || !!conns.data?.some((c) => c.Name === name))
  const leave = () => { if (old) api('DELETE', `/sessions/${sid}`).catch(() => {}); forget(sid) }
  const again = async () => {
    setBusy(true); setError('')
    const still = choose()
    try {
      let at = await openSession(name!, still), tabs = kept
      if (!still()) return closeSession(at.id)
      // the connection was edited, or manydb runs with another configuration: the SQL in the tabs was written for the other server
      if (old) { if (tabs?.tabs.length && !(await confirm('Take the open tabs along?', `The tabs and their SQL are of the old workspace, on ${old.on}.`, 'Open them here', 'Start without them'))) tabs = null }
      else if (tabs?.tabs.length && tabs.place && at.place && tabs.place !== at.place && !(await confirm(`${name} goes to another server now`, 'The open tabs and their SQL are of the one before.', 'Open them here', 'Start without them'))) tabs = null
      // not there any more: the tables of the other database stay closed, and the workspace says so (tabsFor)
      if (!old && tabs?.database && at.database !== tabs.database) at = await api<SessionInfo>('POST', `/sessions/${at.id}/database`, { Name: tabs.database }).catch(() => at)
      if (!still()) return closeSession(at.id)
      if (tabs) saveTabs(at.id, tabs)
      leave(); nav({ to: '/s/$sessionId', params: { sessionId: at.id } })
    } catch (e) { setBusy(false); setError(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <div className="min-h-full"><div className="max-w-[920px] mx-auto px-10 pt-16 pb-20 max-[760px]:px-5 max-[760px]:pt-10 max-[760px]:pb-12">
      <header><h1 className={START_H1}>{old ? old.changed === 'edited' && name ? `${name} was edited` : `This connection was ${old.changed}` : 'This session has ended'}</h1></header>
      <p className="mt-3 mb-0 max-w-[56ch] text-title leading-normal text-ink-2 text-pretty">{old ? `This workspace was opened before that and is still on ${old.on}. It is closed when you connect or go back.` : /no such session/i.test(why.message) ? 'It was closed, or the server restarted.' : `${why.message.replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, '')}.`} {old ? '' : name ? (kept?.tabs.length ? 'Connecting again brings back the open tabs and their SQL.' : '') : 'Connect again from the connections list.'}</p>
      {error && <p role="alert" className="mt-4 mb-0 max-w-[56ch] text-del">{error}</p>}
      <p className="mt-6 mb-0 flex flex-wrap gap-2">
        {can && <button className="btn-primary" disabled={busy} onClick={again}>{busy ? 'Connecting…' : old ? `Connect to ${name} as it is now` : `Connect to ${name} again`}</button>}
        <button className={can ? '' : 'btn-primary'} onClick={() => { leave(); nav({ to: '/' }) }}>Back to connections</button>
      </p>
    </div></div>
  )
}
const SWITCHER = `${MENU} w-max min-w-[240px] max-w-[min(480px,calc(100vw-24px))] m-0`
// the top bar's buttons that stay on narrower windows (the rest move into the ⋯ menu below 980px; everything does below 760px)
const KEEP = new Set(['new_query_tab', 'open_anything', 'help'])
const SW_ITEM = 'menu-item'
const TOAST_GHOST = 'btn-ghost text-inherit! flex-none hover:bg-[rgb(128_128_128/0.25)]!'
// the menu and close buttons of a tab that is not open show under the pointer; on a phone, where nothing hovers, their room goes to the tab's name
const TAB_BTN = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 max-[760px]:hidden'
// the menu button of the tab that is open: where there is a pointer it waits for it (a right click opens the same menu); on a touch screen it is the only way to the menu, so it stays
const TAB_MENU = '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100'
const HIST = 'px-3 py-2.5 border-b border-hair cursor-pointer hover:bg-hover focus-visible:bg-hover focus-visible:-outline-offset-2'
const HIST_PRE = 'm-0 mb-1 whitespace-pre-wrap [word-break:break-word] font-mono text-caption leading-normal max-h-[5em] overflow-hidden'
// a file picker that looks like the quiet buttons beside it (a label cannot be a button: it holds the file input)
const FILE_BTN = 'btn-ghost cursor-pointer rounded-md border border-transparent px-1.5 leading-5 font-medium whitespace-nowrap select-none hover:text-ink hover:bg-soft has-focus-visible:outline-2 has-focus-visible:outline-accent'

let configSaid = false // the numbers of config.toml that were changed are said once, not in every workspace
const ASK_DB = 'manydb-ask-db' // new_session: focus the database picker once the next workspace has loaded

// a file dropped on a file field is the field's own business
const ownFileField = (e: React.DragEvent) => e.target instanceof HTMLInputElement && e.target.type === 'file'

// Open Anything: tables and other objects, saved queries, databases and the actions the web UI answers (Cancel running queries among them).
// Open Anything entries that have no key binding; the labels are the terminal's.
const FEATURES: [string, string][] = [['Pin connection to this tab', 'pin_connection'], ['Schema diff', 'schema_diff'], ['Data diff', 'data_diff'], ['Fake data', 'fake_rows'], ['MCP activity', 'mcp_log'], ['Scheduled queries', 'schedules'], ['Audit log', 'audit_log'], ['Save a notebook report', 'notebook'], ['Publish this notebook to a shared folder', 'publish_notebook'], ['Shared folders: pull and push', 'shared_folders'], ['Clear console', 'clear_console'], ['Item overview', 'show_structure']]
// URL operation= spellings and the filter operator they mean
const OPEN_OPS: Record<string, string> = { eq: '=', equal: '=', equals: '=', ne: '<>', neq: '<>', '!=': '<>', gt: '>', lt: '<', gte: '>=', lte: '<=', contain: 'Contains', contains: 'Contains', like: 'LIKE', in: 'IN', isnull: 'IS NULL', isnotnull: 'IS NOT NULL', startswith: 'Has prefix', endswith: 'Has suffix' }

function PaletteHost({ sid, info, dbs, bindings, onTable, onSql, onDb, onAction, onNotify, onClose }: { sid: string; info: SessionInfo; dbs: string[]; bindings: Meta['keymap']['bindings']; onTable: (o: ObjRef, newTab?: boolean) => void; onSql: (t: string, autorun?: boolean, q?: SavedRef) => void; onDb: (n: string) => void; onAction: (a: string) => void; onNotify: (m: string) => void; onClose: () => void }) {
  const listKey = ['palette-objs', sid, info.database, info.schema], [text, setText] = useState('')
  const objs = useQuery({ queryKey: listKey, queryFn: () => api<(ObjRef & { Detail: string })[]>('GET', `/sessions/${sid}/objects` + qs({ schema: info.schema })), gcTime: 0 })
  const saved = useQuery({ queryKey: ['palette-queries'], queryFn: () => api<(SavedRef & { SQL: string })[]>('GET', '/queries'), gcTime: 0 })
  const more = useCutList(sid, info, listKey, objs.data, text, 100), hits = new Set(more.hits.map((o) => o.Name))
  const seen = new Set<string>()
  const items: PaletteItem[] = [
    ...(objs.data ?? []).map((o) => ({ group: o.Kind, label: o.Name, detail: o.Schema, found: hits.has(o.Name), run: (nt?: boolean) => onTable(o, nt) })),
    ...(saved.data ?? []).map((q) => ({ group: 'query', label: q.Name, detail: q.Folder, run: () => onSql(q.SQL, false, q) })),
    ...dbs.filter((d) => d !== info.database).map((d) => ({ group: info.caps.DatabaseNoun || 'database', label: d, run: () => onDb(d) })),
    // Help-menu equivalents. The docs address is docsURL in the engine (internal/ui/open_anything.go). shortcut: the SSH log needs --ssh-log on the server, which a page cannot switch on
    { group: 'feature', label: 'Open docs', detail: 'on GitHub', run: () => { window.open('https://github.com/manydb/docs/tree/main/content/docs', '_blank', 'noopener') } },
    { group: 'feature', label: 'Enable SSH log', detail: 'web only: needs --ssh-log', run: () => onNotify('The SSH log is switched on with --ssh-log when the server starts (web only: the page cannot enable it).') },
    ...(info.caps.QueryBuilder ? [{ group: 'feature', label: 'Query builder', detail: 'query_builder', run: () => onAction('query_builder') }] : []),
    ...FEATURES.map(([label, action]) => ({ group: 'feature', label, detail: action, run: () => onAction(action) })),
    ...bindings.filter((b) => supported(b.Action) && !seen.has(b.Action) && seen.add(b.Action)).map((b) => ({ group: 'action', label: b.Desc, detail: b.Action, run: () => onAction(b.Action) })),
  ]
  return <Palette items={items} onClose={onClose} onText={setText} note={more.note} />
}

// Help lists what the terminal help lists (internal/ui/help.go): the context focused when it opened, then global, each in
// keymap order, so both screens read the same (W-P2-19).
export function Help({ km, onClose }: { km: Meta['keymap']; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [ctx] = useState(contextOf) // read before the search box takes focus
  const [has] = useState(offered)
  const ctxs = ctx === 'global' ? ['global'] : [ctx, 'global']
  const t = q.trim().toLowerCase()
  const hit = (b: Meta['keymap']['bindings'][number]) => !t || b.Desc.toLowerCase().includes(t) || b.Key.toLowerCase().includes(t) || b.Action.includes(t.replace(/\s+/g, '_'))
  const n = km.bindings.filter((b) => ctxs.includes(b.Context) && has(b) && hit(b)).length
  return (
    <Dialog title="Key bindings" onClose={onClose} wide>
      <div className="sticky top-0 z-10 -mx-[18px] px-[18px] pb-2 bg-panel"><p className="text-ink-2 mt-0 mb-2.5 text-pretty">Press <kbd>{display(km.prefix)}</kbd> then a key. <kbd>Esc</kbd> cancels, pressing the prefix twice sends it to the page. Greyed bindings only exist in the terminal UI.</p>
      <input autoFocus className="w-full mb-1 font-sans text-body" aria-label="Search the bindings" placeholder="Search by description or key…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ('') } }} /></div>
      {t && !n && <p className="text-ink-2 my-2">No binding matches.</p>}
      <div className="columns-[400px] gap-x-8">
        {ctxs.map((c) => {
          const list = km.bindings.filter((b) => b.Context === c && has(b) && hit(b))
          return list.length ? (
            <section key={c}>
              <h3 className="mt-3 mb-1.5 text-caption font-semibold text-ink-3 break-after-avoid">{c[0].toUpperCase() + c.slice(1)}</h3>
              {list.map((b) => (
                <div key={b.Action + b.Key} className={`break-inside-avoid flex items-baseline gap-3 py-[3px] text-body min-w-0 ${supported(b.Action) ? '' : 'text-ink-3'}`} title={supported(b.Action) ? b.Desc : 'Not in the web UI'}>
                  <kbd className="min-w-[8em] shrink-0 text-center">{b.NoPrefix ? '' : display(km.prefix) + ' '}{display(b.Key)}</kbd><span className="min-w-0 [overflow-wrap:anywhere]">{b.Desc}</span>
                </div>
              ))}
            </section>
          ) : null
        })}
      </div>
      <div className={ACTIONS}><button onClick={onClose}>Close</button></div>
    </Dialog>
  )
}

// Text colour that reads on the connection's colour; non-hex colours fall back to the default.

const ITEM_BTN = 'btn-ghost text-caption px-1.5'

// once leaves out the second click of a double click, which would open or run the same thing again
const once = (f: () => void) => (e: React.MouseEvent) => { if (e.detail < 2) f() }
const noWord = (e: React.MouseEvent) => { if (e.detail > 1) e.preventDefault() } // a double click opens the entry and selects no word of it; a drag still selects

// History and saved queries. Click an item to open it in a new tab; the buttons run it, copy it, insert it into the open editor,
// save it to Queries (history) or rename / delete it. Saved queries group by folder, like the sidebar's objects.
function Drawer({ kind, sid, conn, dir, menus, notify, onPlan, onUse, onRun, onInsert, onPublish, onClose }: { kind: 'history' | 'queries'; sid: string; conn: string; dir: string; menus?: Meta['menus']; notify: (m: string) => void; onPlan: (p: Plan) => void; onUse: (t: string, q?: SavedRef) => void; onRun: (t: string) => void; onInsert: (t: string) => void; onPublish: (p: Publishing) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [shut, setShut] = useState<Set<string>>(new Set()) // folders folded in the saved-queries list
  const [sort, setSort] = useState<'name' | 'created' | 'modified'>('name')
  type QRow = { Path: string; Name: string; Folder: string; SQL: string; Shared?: boolean }
  const [menu, setMenu] = useState<{ x: number; y: number; h?: { id: string; sql: string }; s?: QRow } | null>(null)
  const [dragQ, setDragQ] = useState<string | null>(null) // a saved query being dragged to another folder
  const hist = useQuery({ queryKey: ['history', conn, q], queryFn: () => api<{ id: string; SQL?: string; sql: string; time: string; db?: string; unknown?: boolean; partial?: boolean }[]>('GET', '/history' + qs({ conn, session: sid, q, limit: 200 })), enabled: kind === 'history', gcTime: 0 })
  const saved = useQuery({ queryKey: ['queries'], queryFn: () => api<{ Path: string; Name: string; Folder: string; SQL: string; Shared?: boolean; Modified?: string }[]>('GET', '/queries'), enabled: kind === 'queries', gcTime: 0 })
  const { refetch } = hist
  const rerun = async (h: { sql: string; db?: string }) => { // the list is of the connection: an entry may be of another database, with tables of the same names
    const on = showing(sid)?.database
    if (!h.db || !on || h.db === on || await confirm(`Run it on ${on}?`, `It ran on ${h.db} before. ${onPlace(sid)} it may meet other tables of the same names.`, `Run it on ${on}`)) onRun(h.sql)
  }
  useEffect(() => { if (kind !== 'history') return; const h = () => { refetch() }; window.addEventListener(RAN, h); return () => window.removeEventListener(RAN, h) }, [kind, refetch]) // the panel stays open next to the editor: show what just ran
  // by name (the server's order) or newest first inside each folder; Created is not tracked, so it uses the modified time too
  const list = [...(saved.data ?? [])].sort((a, b) => a.Folder.localeCompare(b.Folder) || (sort === 'name' ? a.Name.localeCompare(b.Name, undefined, { sensitivity: 'base' }) : (b.Modified ?? '').localeCompare(a.Modified ?? '')))
  const fail = (m: string) => (e: unknown) => notify(`${m}: ${e instanceof Error ? e.message : e}`)
  const copy = (t: string) => copyText(t).then(() => notify('Copied'), fail('Could not copy'))
  const addToQueries = async (sql: string) => {
    const name = await ask('Save query as'); if (!name) return
    try { await postQuery('/queries', { Name: name, SQL: sql }); saved.refetch(); notify('Saved to Queries') } catch (e) { fail('Could not save')(e) }
  }
  const delHistory = (id: string) => api('DELETE', '/history' + qs({ conn, session: sid, id })).then(() => hist.refetch(), fail('Could not delete'))
  const renameQuery = async (s: { Path: string; Name: string }) => {
    const n = (await ask('Rename saved query', s.Name))?.trim()
    if (!n || n === s.Name) return
    try { await api('POST', '/queries/rename', { from: s.Path, name: n }); saved.refetch() } catch (e) { fail('Could not rename')(e) }
  }
  const delQuery = async (s: { Path: string; Name: string }) => {
    if (!(await confirm(`Delete the saved query ${s.Name}?`, undefined, 'Delete'))) return
    try { await api('DELETE', '/queries/' + encPath(s.Path)); saved.refetch() } catch (e) { fail('Could not delete')(e) }
  }
  const moveQuery = async (s: { Path: string }, folder: string) => { // the same file name in another folder: the query keeps its name
    const base = s.Path.slice(s.Path.lastIndexOf('/') + 1), to = (folder ? folder.replace(/\/$/, '') + '/' : '') + base
    if (to === s.Path) return
    try { await api('POST', '/queries/rename', { from: s.Path, to }); saved.refetch() } catch (e) { fail('Could not move')(e) }
  }
  const fullPath = (p: string) => (p.startsWith('/') || /^[A-Za-z]:/.test(p) ? p : `${dir.replace(/\/$/, '')}/${p}`)
  const reveal = (p: string) => revealPath(fullPath(p), () => copyText(fullPath(p)).then(() => notify(`Path copied: ${fullPath(p)}. The browser is not on the server's machine, so it cannot open the folder.`))).catch(fail('Could not reveal'))
  // the right-click / ⋯ menus come from menus.SidebarQuery and menus.SidebarHistory, by action name
  const menuItems = (): [string, () => void, string?][] => {
    if (menu?.h) {
      const h = menu.h
      return (menus?.sidebar_history ?? []).map((it) => [it.label, () => {
        switch (it.action) {
          case 'insert': return onInsert(h.sql)
          case 'open_new_tab': return onRun(h.sql)
          case 'add_to_queries': return void addToQueries(h.sql)
          case 'copy': return void copy(h.sql)
          case 'undo_commit': return void api<Plan>('POST', `/sessions/${sid}/plan/undo`, { historyId: h.id }).then(onPlan, fail('Could not undo'))
          case 'clear_all': return void (async () => { if (!(await confirm('Clear history for this connection?', undefined, 'Clear'))) return; try { await api('DELETE', '/history' + qs({ conn, session: sid, all: 1 })) } catch (e) { fail('Could not clear history')(e) } finally { hist.refetch() } })()
        }
      }, whyNot(it)])
    }
    const q = menu?.s
    if (!q) return []
    return (menus?.sidebar_query ?? []).map((it) => [it.label, () => {
      switch (it.action) {
        case 'open': case 'open_new_tab': return onUse(q.SQL, q)
        case 'insert': return onInsert(q.SQL)
        case 'rename': return void renameQuery(q)
        case 'move': return void ask('Move to folder (empty for none)', q.Folder).then((f) => { if (f !== null) moveQuery(q, f.trim()) })
        case 'publish': return onPublish({ title: `Publish ${q.Name}`, name: q.Name, folder: q.Folder, query: q.Path })
        case 'reveal': return void reveal(q.Path)
        case 'delete_item': return void delQuery(q)
      }
    }, q.Shared && ['rename', 'move', 'publish', 'delete_item'].includes(it.action) ? 'a shared query is read only' : whyNot(it)])
  }
  const openMenu = (e: React.MouseEvent | React.KeyboardEvent, m: { h?: { id: string; sql: string }; s?: QRow }) => {
    e.preventDefault(); e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), mouse = 'clientX' in e && e.type === 'contextmenu'
    setMenu({ x: mouse ? (e as React.MouseEvent).clientX : r.left, y: mouse ? (e as React.MouseEvent).clientY : r.bottom, ...m })
  }
  const menuKey = (e: React.KeyboardEvent, m: { h?: { id: string; sql: string }; s?: QRow }) => { if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) openMenu(e, m) }
  const readFile = (e: React.ChangeEvent<HTMLInputElement>, then: (name: string, text: string) => Promise<void> | void) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (f) sqlText(f).then((t) => then(f.name, t), (e) => notify(e.message))
  }
  return (
    <div className="relative w-[clamp(240px,var(--dr-w,340px),34vw)] flex-none border-l border-rule flex flex-col min-h-0 bg-[var(--sidebar-bg,var(--panel))] max-[760px]:fixed max-[760px]:z-30 max-[760px]:inset-0 max-[760px]:w-full">
      <Splitter pane="dr" edge="left" label="Resize the side panel" />
      <div className="flex items-center gap-0.5 h-10 flex-none pl-3 pr-1.5 border-b border-rule"><strong className="flex-1 min-w-[4em] truncate text-body font-semibold" title={kind === 'history' ? 'History' : 'Saved queries'}>{kind === 'history' ? 'History' : 'Saved queries'}</strong>
        {kind === 'history' && <>
          <button className="btn-ghost" onClick={async () => { try { const f = await download('/history/export' + qs({ conn, session: sid, format: 'csv' })); saveBlob(f.blob, `${conn}-history.csv`) } catch (e) { fail('Could not save history')(e) } }}>Save as…</button>
          <label className={FILE_BTN}>Import…<input type="file" accept=".csv,.json" hidden onChange={(e) => readFile(e, async (name, text) => { try { const r = await api<{ imported: number }>('POST', '/history/import' + qs({ session: sid }), { Conn: conn, Format: name.endsWith('.csv') ? 'csv' : 'json', Content: text }); hist.refetch(); notify(`Imported ${r.imported} new entr${r.imported === 1 ? 'y' : 'ies'}`) } catch (er) { fail('Could not import')(er) } })} /></label>
          <button className="btn-ghost" onClick={async () => { if (!(await confirm('Clear history for this connection?', undefined, 'Clear'))) return; try { await api('DELETE', '/history' + qs({ conn, session: sid, all: 1 })) } catch (e) { notify(`Could not clear history: ${e instanceof Error ? e.message : e}`) } finally { hist.refetch() } }}>Clear</button>
        </>}
        {kind === 'queries' && <>
          <label className={FILE_BTN} title="Save a .sql file as a saved query">Import…<input type="file" accept=".sql,text/plain" hidden onChange={(e) => readFile(e, async (name, text) => { try { await postQuery('/queries/import-file', { Name: name, SQL: text }); saved.refetch(); notify('Imported ' + name) } catch (er) { fail('Could not import')(er) } })} /></label>
          <label className={FILE_BTN} title="Open a .sql file in a new tab">Open file…<input type="file" accept=".sql,text/plain" hidden onChange={(e) => readFile(e, (_, text) => onUse(text))} /></label>
        </>}
        <button className="btn-ghost btn-icon ml-0.5" onClick={onClose} aria-label="Close" title="Close"><Icon n="x" /></button></div>
      {kind === 'history' && <input className="mx-2 mt-2 mb-1 border-rule font-sans text-body" placeholder="Search history" aria-label="Search history" value={q} onChange={(e) => setQ(e.target.value)} />}
      {kind === 'queries' && <div className="px-2 pt-2 pb-1"><Select aria-label="Sort queries" className="w-full" value={sort} onChange={(v) => setSort(v as typeof sort)} options={[{ value: 'name', label: 'Sort by name' }, { value: 'modified', label: 'Sort by modified' }, { value: 'created', label: 'Sort by created' }]} /></div>}
      <div className="overflow-auto flex-1">
        {(kind === 'history' ? hist : saved).error && <div className="text-del p-2.5 text-body">{(kind === 'history' ? hist : saved).error!.message} <button className="btn-ghost" onClick={() => (kind === 'history' ? hist : saved).refetch()}>Retry</button></div>}
        {kind === 'history' && hist.data?.length === 0 && <p className="m-0 px-3 py-3 text-body leading-normal text-ink-2 text-pretty">{q ? 'No statement in the history matches.' : 'Nothing has run on this connection yet. Statements you run and changes you send are kept here.'}</p>}
        {kind === 'queries' && saved.data && list.length === 0 && <p className="m-0 px-3 py-3 text-body leading-normal text-ink-2 text-pretty">No saved queries yet. Use Save query in the editor to keep one, or Import… to add a .sql file.</p>}
        {kind === 'history' && (hist.data ?? []).map((h) => (
          <div key={h.id} className={HIST} tabIndex={0} onMouseDown={noWord} onClick={once(() => onUse(h.sql))} onKeyDown={(e) => { if (e.target === e.currentTarget) { if (e.key === 'Enter') onUse(h.sql); else menuKey(e, { h: { id: h.id, sql: h.sql } }) } }} onContextMenu={(e) => openMenu(e, { h: { id: h.id, sql: h.sql } })}><pre className={HIST_PRE}><Sql sid={sid} text={h.sql} /></pre><div className="text-ink-3 text-caption tabular-nums">{new Date(h.time).toLocaleString()}{h.db && <>, <span className="font-mono">{h.db}</span></>}{h.unknown && <span title="The server did not confirm this commit: look at the rows to see whether it was saved">, may or may not be saved</span>}{h.partial && <span title="This statement is saved; others of the same commit failed">, saved by a commit that failed in part</span>}</div>
            <div className="flex flex-wrap gap-0.5 mt-1" onClick={(e) => e.stopPropagation()}>
              <button className={ITEM_BTN} onClick={once(() => rerun(h))}>Run</button><button className={ITEM_BTN} aria-haspopup="menu" aria-label="Actions for this statement" onClick={(e) => openMenu(e, { h: { id: h.id, sql: h.sql } })}><Icon n="more" /></button><button className={`${ITEM_BTN} btn-danger`} onClick={removes(() => delHistory(h.id))}>Delete</button>
            </div></div>
        ))}
        {kind === 'queries' && dragQ && <div className="px-3 py-2 text-small text-ink-2 border-b border-dashed border-accent" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); moveQuery({ Path: dragQ }, ''); setDragQ(null) }}>Drop here to take it out of its folder</div>}
        {kind === 'queries' && list.map((s, k) => (
          <Fragment key={s.Path}>
            {s.Folder && s.Folder !== list[k - 1]?.Folder && <button className={`btn-still flex items-center gap-1.5 w-full px-3 pt-2.5 pb-1 text-left text-caption font-semibold text-ink-3 rounded-none bg-transparent hover:text-ink ${dragQ ? 'outline outline-1 -outline-offset-1 outline-accent' : ''}`} onDragOver={(e) => { if (dragQ) e.preventDefault() }} onDrop={(e) => { if (dragQ) { e.preventDefault(); moveQuery({ Path: dragQ }, s.Folder); setDragQ(null) } }} aria-expanded={!shut.has(s.Folder)} onClick={() => setShut((o) => { const n = new Set(o); n.has(s.Folder) ? n.delete(s.Folder) : n.add(s.Folder); return n })}><Icon n="caret" size={10} className={shut.has(s.Folder) ? '-rotate-90' : ''} />{s.Folder}<span className="ml-auto font-normal tabular-nums">{list.filter((x) => x.Folder === s.Folder).length}</span></button>}
            {!shut.has(s.Folder) && <div className={HIST} tabIndex={0} onMouseDown={noWord} draggable={!s.Shared} onDragStart={() => setDragQ(s.Path)} onDragEnd={() => setDragQ(null)} onClick={once(() => onUse(s.SQL, s))} onKeyDown={(e) => { if (e.target === e.currentTarget) { if (e.key === 'Enter') onUse(s.SQL, s); else menuKey(e, { s }) } }} onContextMenu={(e) => openMenu(e, { s })}><strong className="flex items-center gap-1 mb-1 font-medium"><span className="flex-1 min-w-0 truncate">{s.Name}{s.Shared && <span className="ml-2 text-ink-3 text-caption font-normal">shared</span>}</span>
              <button className="btn-ghost text-caption" title="Open the folder of this file in the file manager (a download-free copy of the path when the browser is on another machine)" onClick={(e) => { e.stopPropagation(); reveal(s.Path) }}>Reveal</button></strong><pre className={HIST_PRE}><Sql sid={sid} text={s.SQL} /></pre>
              <div className="flex flex-wrap gap-0.5" onClick={(e) => e.stopPropagation()}>
                <button className={ITEM_BTN} onClick={once(() => onUse(s.SQL, s))}>Open</button><button className={ITEM_BTN} onClick={once(() => onRun(s.SQL))}>Run</button><button className={ITEM_BTN} aria-haspopup="menu" aria-label={`Actions for ${s.Name}`} onClick={(e) => openMenu(e, { s })}><Icon n="more" /></button>
              </div></div>}
          </Fragment>
        ))}
      </div>
      {menu && <TabMenu x={menu.x} y={menu.y} label={menu.h ? 'History entry' : 'Saved query'} items={menuItems()} onClose={() => setMenu(null)} />}
    </div>
  )
}
