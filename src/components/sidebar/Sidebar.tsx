import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, keyOf, qs, recentKey, switchSchema, type DbObject, type ItemGroup, type Meta, type ObjRef, type Plan, type SessionInfo } from '../../utils/api'
import { Dialog, PlanDialog, ask, askMatch, confirm } from '../shell/Dialogs'
import { TabMenu } from '../shell/TabMenu'
import { MultiExportDialog } from '../tools/MultiExportDialog'
import { Select } from '../shell/Select'
import { ExportDialog } from '../tools/ExportDialog'
import { ImportDialog } from '../tools/ImportDialog'
import { StructureEditor } from '../grid/StructureEditor'
import { buildKeyTree, flattenKeys, isFuzzy, matchName, type KeyRow } from '../../utils/matchname'
import { useCutList } from '../../hooks/useCutList'
import { copyText } from '../../utils/copy'
import { refOfKey } from '../../utils/links'
import { systemCaps, systemNote, systemTables, type Schemas } from '../../utils/system'
import { filterMenu, kindCaps, whyNot, type MenuItem } from '../../utils/menus'
import { cannot } from '../shell/Logo'
import { onPlace, whereIs } from '../../utils/showing'
import { createTemplate } from '../../utils/templates'
import { DATA_FILES, importable } from '../../utils/dropped'
import { Icon, type IconName } from '../shell/Icon'
import { returnsTo } from '../shell/Layer'
import { Splitter } from '../shell/Splitter'
import { ObjectTree, type TreeAria, type TreeRow } from './ObjectTree'
import { presetName, themed } from '../../utils/theme'

const TITLE = 'flex items-baseline gap-1.5 px-3 pt-2.5 pb-0 text-caption font-semibold text-ink-3 select-none'
const MI = 'menu-item'
const colorKey = (conn: string) => `manydb-objcolors:${conn}`
// shortcut: object colours live in this browser's localStorage (per connection); the terminal keeps its own in state.json
const loadColors = (conn: string): Record<string, string> => { try { return JSON.parse(localStorage.getItem(colorKey(conn)) || '{}') } catch { return {} } }
const SWATCHES = ['#7aa2f7', '#4fc4a0', '#e0af68', '#ff9a5c', '#f7768e', '#bb9af7']

// a read-only connection refuses these, so its menus leave them out
const WRITES = new Set(['new_table', 'new_schema', 'new_database', 'drop_schema', 'import', 'clone', 'rename', 'truncate', 'delete_item'])
// the icon before a name says what kind of thing it is: a table, something that reads like one, or code
const KIND_ICON: Record<string, IconName | undefined> = { table: 'table', view: 'view', matview: 'view' }
const KINDS: [string, string][] = [['table', 'Tables'], ['view', 'Views'], ['matview', 'Materialized views'], ['function', 'Functions'], ['procedure', 'Procedures'], ['sequence', 'Sequences'], ['package', 'Packages'], ['trigger', 'Triggers'], ['type', 'Types']]

// a row eases its background in on hover and slides its name a little right; the row of the table the focused tab
// shows (current) keeps the accent bar and a tint, so the open table is found at a glance
const SB_ROW = 'select-none mx-1.5 rounded-[5px] font-mono text-small hover:bg-hover focus-visible:bg-hover'
const SB_OPEN = 'bg-tint hover:bg-tint focus-visible:bg-tint text-ink font-medium'

type Props = {
  open?: boolean; collapsed?: boolean
  head?: ReactNode; foot?: ReactNode // above the filter: the connection; under the list: History, Saved queries and the status line (the workspace draws both)
  sid: string; info: SessionInfo; meta: Meta
  onOpen: (o: ObjRef) => void; onQueryText: (t: string) => void; onPlan: (p: Plan) => void; notify: (m: string) => void; onDiagram: (o: ObjRef) => void; onBuild: (o: ObjRef) => void
  current?: ObjRef // the table the focused tab shows: its row is marked as open
}

export function Sidebar({ open, collapsed, head: top, foot, sid, info, meta, onOpen, onQueryText, onPlan, notify, onDiagram, onBuild, current }: Props) {
  const isCur = (o: ObjRef) => !!current && current.Name === o.Name && current.Schema === o.Schema && current.Kind === o.Kind
  const qc = useQueryClient()
  const sb = meta.config.sidebar
  // the schema shown is the session's current schema: switching it on the server makes the editor, search, Open anything,
  // completion and the status bar follow, and it survives a reload (the terminal's sidebar does the same)
  const [seen, setSeen] = useState('') // where the session cannot switch, only the list goes to another schema (the terminal's sidebar does the same)
  const schema = (info.schemaFixed && seen) || info.schema
  const setSchema = (name: string) => info.schemaFixed ? setSeen(name) : switchSchema(sid, name).then((i) => qc.setQueryData(['session', sid], i), (e) => notify(e instanceof Error ? e.message : String(e)))
  const [filter, setFilter] = useState('')
  const [menuAt, setMenuAt] = useState<{ o: DbObject; x: number; y: number } | null>(null) // the object menu and where it opens
  const setMenu = (o: DbObject | null, at?: { x: number; y: number }) => setMenuAt(o ? { o, x: at?.x ?? 120, y: at?.y ?? 120 } : null)
  const [tool, setTool] = useState<{ kind: 'export' | 'import'; obj: DbObject; file?: File } | null>(null)
  const [create, setCreate] = useState<'' | 'menu' | 'database'>('')
  const [createAt, setCreateAt] = useState({ x: 0, y: 0 })
  const [colors, setColors] = useState<Record<string, string>>(() => loadColors(info.name))
  const [colorFor, setColorFor] = useState<DbObject | null>(null)
  const [over, setOver] = useState('') // the row a file is being dragged over
  const [addTo, setAddTo] = useState<DbObject[] | null>(null) // items about to join a custom group
  const [many, setMany] = useState<DbObject[] | null>(null) // the several-tables export
  const [marked, setMarked] = useState<Map<string, DbObject>>(new Map()) // multi-select: delete, export and truncate act on every marked item
  const onAction = useRef<(a: string) => boolean>(() => false)
  const filterBox = useRef<HTMLInputElement>(null)
  // mark / truncate / delete_item act on the row that has the focus now, never on one remembered from before: with the focus in the filter box,
  // on a section title or on nothing, the table clicked last may not even be in the list any more. Each drawn row says which object it is.
  const drawn = useRef(new WeakMap<Element, DbObject>())
  const isRow = (o: DbObject) => (el: HTMLElement | null) => { if (el) drawn.current.set(el, o) }
  const target = () => {
    const at = document.activeElement?.closest('[role=dialog]') ? returnsTo() : document.activeElement // Open anything runs an action before it gives the focus back
    const row = at?.isConnected ? at.closest('[data-sb-item]') : null
    return (row && drawn.current.get(row)) ?? null
  }
  // A click opens its row at once, and the list may move under the pointer as it does (Recent takes the table in). So the second click of a
  // double click is not asked what it landed on: it belongs to the row the first one opened. That table gets a tab of its own, and the
  // workspace brings back the tab the first click took (Workspace: ghost). Heard in the capture phase, before any row or title.
  // The second press takes no focus either: the keys act on the row that has it (target), and that stays the one of the first press. And
  // where the first click opened nothing (Pin moves the list too), a second one that landed on another row is nobody's.
  const opened = useRef<DbObject | null>(null), pressed = useRef<Element | null>(null)
  const rowOf = (e: React.MouseEvent) => (e.target as Element).closest('[data-index]') // a row of the list keeps its element when it moves
  const press = (e: React.MouseEvent) => {
    if (e.detail < 2) { opened.current = null; pressed.current = rowOf(e) } else if (rowOf(e) !== pressed.current) e.preventDefault()
  }
  const secondClick = (e: React.MouseEvent) => {
    if (e.detail < 2) { opened.current = null; return } // a first click: the row it lands on, if any, sets it again
    if (!(e.target as Element).closest('[role=tree]')) return
    const o = opened.current
    if (!o && rowOf(e) === pressed.current) return // the double click of a section title or a button
    e.stopPropagation(); e.preventDefault()
    if (o && e.detail === 2) window.dispatchEvent(new CustomEvent('manydb:open', { cancelable: true, detail: { obj: o, newTab: true, second: true } }))
  }
  const openRow = (o: DbObject) => (e: React.MouseEvent) => { if (e.detail < 2) { opened.current = o; holdRecent(o); onOpen(o) } } // at once; the second click of a double click is secondClick's
  // Recent takes in what a click opened once the pointer has left the list: moved at once, the rows would slide away under a second click or the
  // next one. by: what came first before the click, and what was clicked; when something else comes first, it was opened elsewhere and the list is shown as it is.
  const [held, setHeld] = useState<{ keys: string[]; by: (string | undefined)[] } | null>(null)
  const holdRecent = (o: DbObject) => setHeld((h) => { const on = h?.by.includes(latest[0]) ? h : { keys: latest, by: [latest[0]] }; return { keys: on.keys, by: [...on.by, recentKey(o)] } })
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [folders, setFolders] = useState<Set<string>>(new Set()) // open Redis key folders
  // sections (Pinned, Recent, each group, each kind) fold like a dropdown; the folded ones are remembered per connection, and a filter opens them all
  const foldKey = 'manydb.folded.' + info.name
  const [folded, setFolded] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(foldKey) ?? '[]')) } catch { return new Set() } })
  const fold = (id: string) => setFolded((c) => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); try { localStorage.setItem(foldKey, JSON.stringify([...n])) } catch { /* private mode: not remembered */ } return n })
  const isOpen = (id: string) => !!filter || !folded.has(id)
  const head = (id: string, title: string, count?: number) => (
    <button className={`${TITLE} btn-still w-full text-left bg-transparent rounded-none hover:text-ink hover:bg-transparent`} aria-expanded={isOpen(id)} onClick={() => fold(id)}>
      <Icon n="caret" size={10} className={`self-center ${isOpen(id) ? '' : '-rotate-90'}`} />{title}{count !== undefined && <span className="font-normal tabular-nums">{count}</span>}
    </button>)
  const [newTable, setNewTable] = useState<string | null>(null) // the New table designer, by name
  const newDirty = useRef(false) // its draft differs from the one-column start: closing asks first
  const [createPlan, setCreatePlan] = useState<Plan | null>(null) // its CREATE preview: Cancel goes back to the designer
  useEffect(() => {
    const h = (e: Event) => { if (onAction.current((e as CustomEvent).detail.action)) e.preventDefault() }
    window.addEventListener('manydb:action', h)
    return () => window.removeEventListener('manydb:action', h)
  }, [])

  const schemas = useQuery({ queryKey: ['schemas', sid, info.database], queryFn: () => api<Schemas>('GET', `/sessions/${sid}/schemas`), enabled: info.caps.Schemas, gcTime: 0 })
  const listed = schemas.data && [...(schemas.data.schemas ?? []), ...(schemas.data.system ?? [])] // the server's own come last
  useEffect(() => { if (seen && listed && !listed.includes(seen)) setSeen('') }, [seen, schemas.data]) // it was dropped
  const objects = useQuery({ queryKey: ['objects', sid, info.database, schema], queryFn: () => api<DbObject[]>('GET', `/sessions/${sid}/objects` + qs({ schema })), gcTime: 0 })
  const short = useQuery({ queryKey: ['shortcuts', sid], queryFn: () => api<{ pinned: string[]; recent: string[] }>('GET', '/state/shortcuts' + qs({ conn: info.name, session: sid })), gcTime: 0 })
  const groupsQ = useQuery({ queryKey: ['groups', sid], queryFn: () => api<{ groups: ItemGroup[] }>('GET', '/state/groups' + qs({ conn: info.name, session: sid })), gcTime: 0 })
  const groups = groupsQ.data?.groups ?? []
  const saveGroups = (next: ItemGroup[]) => api('PUT', '/state/groups' + qs({ conn: info.name, session: sid }), { groups: next.filter((g) => g.items.length) }).then(() => groupsQ.refetch(), (e) => notify(e instanceof Error ? e.message : String(e)))
  const pin = useMutation({ mutationFn: (o: ObjRef) => api('POST', '/state/pin' + qs({ session: sid }), { Conn: info.name, Item: keyOf(o) }), onSuccess: () => qc.invalidateQueries({ queryKey: ['shortcuts', sid] }) })

  const all = objects.data ?? []
  const more = useCutList(sid, info, ['objects', sid, info.database, schema], objects.data, filter)
  const hits = new Set(more.hits.map((o) => o.Name)) // what the server found for the filter counts as a match
  const fz = isFuzzy(sb.Matching)
  // [sidebar] matching: fuzzy or contains, with ^ and $ anchors, as matchName does in the TUI; a search lists best matches first
  const found = <T extends { Name: string }>(l: T[]): T[] => (filter ? l.map((o) => ({ o, m: matchName(filter, o.Name, fz) })).filter((x) => x.m[1] || hits.has(x.o.Name)).sort((a, b) => b.m[0] - a.m[0]).map((x) => x.o) : l)
  const hide = (k: string) => (k === 'function' || k === 'procedure') ? sb.ShowFunctions === false || !info.caps.Functions : k === 'sequence' ? sb.ShowSequences === false || !info.caps.Sequences : k === 'type' ? sb.ShowTypes === false : false
  const byKey = (k: string) => all.find((o) => keyOf(o) === k || recentKey(o) === k)
  // pins and recents can name another schema's objects, which are not in `all`; keep them (assumed tables) so they can still be opened or unpinned.
  // An engine without schemas lists everything it has: a name that is missing there was dropped, renamed or belongs to another database.
  const lookup = (k: string) => byKey(k) ?? (info.caps.Schemas && objects.data && k.includes('.') ? { ...refOfKey(k.replace(/ \((package|trigger)\)$/, ''), schemas.data?.schemas ?? []), Kind: / \((package|trigger)\)$/.exec(k)?.[1] ?? 'table', Detail: '' } : more.cut ? { Schema: '', Name: k.replace(/^\./, ''), Kind: 'table', Detail: '' } : undefined) // a cut list may leave it out
  const pinned = (short.data?.pinned ?? []).map(lookup).filter(Boolean) as DbObject[]
  const latest = short.data?.recent ?? []
  const recent = (held?.by.includes(latest[0]) ? held.keys : latest).map(lookup).filter(Boolean).slice(0, 8) as DbObject[]
  const isPinned = (o: ObjRef) => (short.data?.pinned ?? []).includes(keyOf(o))

  const admin = async (op: string, ref: ObjRef, opts?: Record<string, string>, refs?: ObjRef[]) => {
    setMenu(null); setCreate('')
    try {
      const plan = await api<Plan>('POST', `/sessions/${sid}/plan/admin`, { Op: op, Ref: ref, Refs: refs, Opts: opts })
      // once it is applied the workspace closes the tabs of what is gone and renames the tab of what was renamed (Plan.then): left open, such a
      // tab reloads, fails with "no such table" over the rows it had, and the delete looks as if it had not happened
      if (op === 'drop') plan.then = { dropped: refs ?? [ref] }
      else if (op === 'truncate') plan.then = { emptied: refs ?? [ref] }
      else if (op === 'drop_schema') plan.then = { droppedSchema: ref.Schema }
      else if (op === 'rename' && opts?.new_name) plan.then = { renamed: [ref, opts.new_name] }
      onPlan(plan); if (refs) setMarked(new Map())
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  // Delete / Truncate of one object asks what the terminal's form asks: its name typed, Cascade, and Restart identity on PostgreSQL
  const dropOrTruncate = async (op: 'drop' | 'truncate', o: DbObject, wasMarked = false) => {
    if (systemTables(info.caps.Dialect, o.Schema)) return notify(systemNote(o.Schema))
    if (info.caps.NoDropKinds?.includes(o.Kind)) return notify(cannot(info.driver, `${op} a ${o.Kind}`)) // the menu does not offer it, a key still comes here
    const verb = op === 'drop' ? 'Delete' : 'Truncate'
    const typed = await askMatch(`${verb} ${o.Name}? This cannot be undone. Type its name to confirm`, o.Name, onPlace(sid, o.Schema))
    if (typed === null) return
    if (typed !== o.Name) return notify(`Type "${o.Name}" to confirm; nothing changed.`)
    const opts: Record<string, string> = {}
    // the answer goes into the preview, which still asks before anything is sent; the same rule as Capabilities.CanCascade
    if (info.caps.Cascade && (o.Kind === 'table' || info.caps.Dialect === 'postgres') && await confirm(`Also ${op === 'drop' ? 'drop' : 'truncate'} everything that depends on ${o.Name}?`, undefined, op === 'drop' ? 'Drop with dependents' : 'Truncate with dependents', op === 'drop' ? 'Drop only this' : 'Truncate only this')) opts.cascade = 'true'
    if (op === 'truncate' && info.caps.Dialect === 'postgres' && await confirm('Also reset the sequences of the table (restart identity)?', undefined, 'Reset the sequences', 'Keep the sequences')) opts.restart_identity = 'true'
    admin(op, o, opts, wasMarked ? [o] : undefined)
  }
  const marks = [...marked.values()]
  // delete / truncate act on every marked item (a truncate only on the tables among them), else on the item that has the focus
  // like the terminal's form, the number of tables is typed first: a stale mark cannot be confirmed by habit
  const bulk = async (op: 'drop' | 'truncate') => {
    const list = op === 'truncate' ? marks.filter((o) => o.Kind === 'table') : marks
    if (!list.length) return notify('Mark some tables first (space)')
    const own = list.find((o) => systemTables(info.caps.Dialect, o.Schema)); if (own) return notify(systemNote(own.Schema))
    if (list.length === 1) return dropOrTruncate(op, list[0], true) // its name is typed: a filter may hide the marked table, and "1" does not say which it is
    const n = String(list.length)
    const typed = await askMatch(`${op === 'drop' ? 'Delete' : 'Truncate'} ${list.length} tables? This cannot be undone. Type ${n} (the number of tables) to confirm`, n, [onPlace(sid), list.map(keyOf).join(', ')].filter(Boolean).join('\n'))
    if (typed === null) return
    admin(op, list[0], undefined, list)
  }
  // a function may share its name with a table and with other functions
  const markKey = (o: ObjRef) => `${o.Kind} ${keyOf(o)}${o.Args ?? ''}`
  const toggleMark = (o: DbObject) => info.caps.NoDropKinds?.includes(o.Kind) ? notify(`A ${o.Kind} cannot be marked`) : setMarked((m) => { const n = new Map(m); const k = markKey(o); n.has(k) ? n.delete(k) : n.set(k, o); return n })
  const newSchema = async () => { setCreate(''); const n = await ask('New schema name'); if (n) admin('create_schema', { Schema: n, Name: '', Kind: '' }) }
  const dropSchema = async () => {
    setCreate('')
    const t = await ask(`Type the name of the schema to drop (${schema} is the one shown)`, schema); if (!t) return
    const again = await ask(`Type ${t} again to drop schema ${t} and everything in it, on ${whereIs(sid, '')}`); if (again === null) return
    if (again !== t) return notify('The names did not match; nothing dropped.')
    const cascade = info.caps.Dialect !== 'mssql' && await confirm(`Also drop everything inside ${t} (CASCADE)?`, undefined, 'Drop with its contents', 'Drop only if empty') // SQL Server has no CASCADE here
    admin('drop_schema', { Schema: t, Name: '', Kind: '' }, cascade ? { cascade: 'true' } : {})
  }
  onAction.current = (a) => {
    switch (a) {
      case 'new_database': setCreate('database'); return true // the database picker's menu asks for it
      case 'sidebar_search': filterBox.current?.focus(); filterBox.current?.select(); return true
      case 'new_schema': newSchema(); return true
      case 'mark': { const o = target(); if (o) toggleMark(o); else notify('Click an item in the list first'); return true }
      case 'truncate': case 'delete_item': {
        const o = target()
        if (info.caps.NoDrop) notify(cannot(info.driver, 'drop or truncate tables'))
        else if (!o) notify('Click an item in the list first')
        else if (marked.size) bulk(a === 'truncate' ? 'truncate' : 'drop')
        else if (a === 'truncate' && o.Kind !== 'table') notify('Only tables can be truncated')
        else dropOrTruncate(a === 'truncate' ? 'truncate' : 'drop', o)
        return true
      }
      case 'export': if (marked.size) { setMany(marks.filter((o) => o.Kind === 'table')); return true } return false // otherwise the open tab exports
    }
    return false
  }
  const script = async (o: ObjRef, kind: string) => { // "Copy script: ..." puts the script on the clipboard
    setMenu(null)
    try { await copyText((await api<{ text: string }>('GET', `/sessions/${sid}/object/script` + qs({ schema: o.Schema, name: o.Name, kind: o.Kind, args: o.Args, script: kind }))).text); notify(`Copied the ${kind === 'select100' ? 'SELECT' : kind.toUpperCase()} script`) } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }
  const ddl = async (o: ObjRef, what: 'ddl' | 'definition' = 'ddl') => { // definition: a script that replaces the object when it runs
    setMenu(null)
    try { onQueryText((await api<{ text: string }>('GET', `/sessions/${sid}/object/${what}` + qs({ schema: o.Schema, name: o.Name, kind: o.Kind, args: o.Args }))).text) } catch (e) { notify(e instanceof Error ? e.message : String(e)) }
  }

  const copyName = (o: ObjRef) => copyText(o.Schema ? `${o.Schema}.${o.Name}` : o.Name).then(() => notify('Copied the name'), (e) => notify(String(e)))
  const askNewTable = async () => {
    if (systemTables(info.caps.Dialect, schema)) return notify(systemNote(schema))
    if (info.refused?.new_table) return notify(info.refused.new_table) // the menu of MongoDB and Redis has the entry, for this answer
    const n = await ask('New table name'); if (n?.trim()) setNewTable(n.trim())
  }
  const fireOpen = (o: DbObject, d: Record<string, unknown>) => window.dispatchEvent(new CustomEvent('manydb:open', { cancelable: true, detail: { obj: o, ...d } }))
  // menu entries are dispatched by the action name menus.SidebarObject gives them (the terminal dispatches on the same names)
  const doObject = async (a: string, o: DbObject) => {
    switch (a) {
      case 'open': return onOpen(o)
      case 'open_new_tab': return fireOpen(o, { newTab: true })
      case 'new_table': return askNewTable()
      case 'show_structure': return fireOpen(o, { view: 'structure' })
      case 'show_ddl': if (['table', 'view', 'matview'].includes(o.Kind)) return fireOpen(o, { view: 'ddl' }); return ddl(o) // tables and views show it in their own DDL view; the rest have no tab, so it opens in an editor
      case 'edit_definition': return ddl(o, 'definition')
      case 'triggers': fireOpen(o, {}); return void setTimeout(() => window.dispatchEvent(new CustomEvent('manydb:action', { detail: { action: 'triggers' }, cancelable: true })), 400)
      case 'copy_name': return copyName(o)
      case 'script_create': return script(o, 'create')
      case 'script_drop': return script(o, 'drop')
      case 'script_truncate': return script(o, 'truncate')
      case 'script_select100': return script(o, 'select100')
      case 'export': return setTool({ kind: 'export', obj: o })
      case 'export_many': return setMany([o])
      case 'import': return setTool({ kind: 'import', obj: o })
      case 'clone': { const n = await ask('Clone as'); if (!n) return; const withData = info.caps.Dialect === 'cql' ? false : await confirm('Copy the rows too, or only the structure?', info.caps.CloneNote || undefined, 'Structure and rows', 'Structure only'); admin('clone', o, { new_name: n, with_data: String(withData) }); return }
      case 'rename': { const n = await ask('New name', o.Name); if (n) admin('rename', o, { new_name: n }); return }
      case 'truncate': return dropOrTruncate('truncate', o)
      case 'delete_item': return dropOrTruncate('drop', o)
      case 'pin': return pin.mutate(o)
      case 'mark': return toggleMark(o)
      case 'group_add': return setAddTo([o])
      case 'diagram': return onDiagram(o)
      case 'query_builder': return onBuild(o)
      case 'set_color': return setColorFor(o)
      case 'new_schema': return newSchema()
      case 'drop_schema': return dropSchema()
    }
    if (a.startsWith('group_remove:')) { const g = a.slice(13); saveGroups(groups.map((x) => (x.name === g ? { ...x, items: x.items.filter((i) => i !== keyOf(o)) } : x))) }
  }
  const objectItems = (o: DbObject): [string, () => void, string?][] => {
    const inGroups = groups.filter((g) => g.items.includes(keyOf(o)))
    const list = filterMenu(meta.menus?.sidebar_object ?? [{ label: 'Open', action: 'open' }], { kind: o.Kind, caps: kindCaps(systemCaps(info.caps, o.Schema), o.Kind), marked: marked.has(markKey(o)), inGroup: inGroups.length > 0 }).filter((it) => !info.readOnly || !WRITES.has(it.action))
    // one "Remove from group" entry per group the item is in
    return list.flatMap((it: MenuItem): [string, () => void, string?][] => it.action === 'group_remove'
      ? inGroups.map((g) => [inGroups.length > 1 ? `${it.label} ${g.name}` : it.label, () => doObject('group_remove:' + g.name, o)])
      : [[it.label, () => doObject(it.action, o), whyNot(it)]])
  }
  const newItems = (): [string, () => void, string?][] => filterMenu(meta.menus?.sidebar_new ?? [{ label: 'New table…', action: 'new_table' }], { caps: info.caps as unknown as Record<string, unknown> }).filter((it) => !info.readOnly || !WRITES.has(it.action)).map((it) => [it.label, () => doNew(it.action), whyNot(it)])
  const doNew = async (a: string) => {
    switch (a) {
      case 'new_table': return askNewTable()
      case 'new_view': return onQueryText(createTemplate('view', info.caps.Dialect, schema))
      case 'new_matview': return onQueryText(createTemplate('matview', info.caps.Dialect, schema))
      case 'new_function': return onQueryText(createTemplate('function', info.caps.Dialect, schema))
      case 'new_schema': return newSchema()
      case 'new_database': return setCreate('database')
      case 'new_group': { // shortcut: a group exists only once it holds items, so the marked items become its first members
        if (!marked.size) return notify('Mark some items first (space), then create the group from them')
        const n = await ask('New item group name'); if (!n?.trim()) return
        saveGroups([...groups, { name: n.trim(), items: marks.map(keyOf) }])
      }
    }
  }
  const setColor = (o: ObjRef, c: string) => {
    const n = { ...colors }; c ? (n[keyOf(o)] = c) : delete n[keyOf(o)]
    setColors(n); try { localStorage.setItem(colorKey(info.name), JSON.stringify(n)) } catch { /* private mode */ }
  }
  const dropFile = (o: DbObject, e: React.DragEvent) => { // a data file dropped on a table opens the import wizard on it
    setOver(''); if (o.Kind !== 'table') return
    const f = e.dataTransfer.files?.[0]
    if (!f) return
    e.preventDefault()
    if (info.refused?.import) return notify(info.refused.import)
    if (systemTables(info.caps.Dialect, o.Schema)) return notify(systemNote(o.Schema))
    if (!importable(f.name)) return notify(`Drop a ${DATA_FILES}`)
    setTool({ kind: 'import', obj: o, file: f })
  }
  const rowKey = (o: DbObject | null, e: React.KeyboardEvent<HTMLDivElement>, open = () => onOpen(o!)) => { // o is null on a folder of Redis keys
    if (e.target !== e.currentTarget) return // Pin, Actions and the column arrow in the row answer their own keys
    if (e.key === 'Enter') { e.preventDefault(); open() }
    else if (o && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu(o, { x: r.left + 24, y: r.bottom }) }
    else return // the arrows are the list's (ObjectTree)
    e.stopPropagation()
  }

  const foldKeys = (path: string) => setFolders((x) => { const n = new Set(x); n.has(path) ? n.delete(path) : n.add(path); return n })
  const toggle = (k: string) => setExpanded((x) => { const n = new Set(x); n.has(k) ? n.delete(k) : n.add(k); return n })
  const withCols = (o: ObjRef) => sb.ShowColumns && ['table', 'view', 'matview'].includes(o.Kind)
  // qualify: Pinned and Recent mix schemas, so an item from a schema other than the one shown carries its schema
  const item = (o: DbObject, aria: TreeAria, qualify = false) => (
    <div {...aria} ref={isRow(o)} aria-expanded={withCols(o) ? expanded.has(keyOf(o)) : undefined} className={`group flex items-center gap-[7px] h-[26px] pl-1.5 pr-1 cursor-pointer ${SB_ROW} ${marked.has(markKey(o)) ? 'bg-soft-2 hover:bg-soft-2' : isCur(o) ? SB_OPEN : ''} ${over === keyOf(o) ? 'outline outline-1 -outline-offset-1 outline-accent' : ''}`} data-sb-item tabIndex={0} role="treeitem" aria-selected={marked.has(markKey(o)) || undefined} aria-current={isCur(o) || undefined}
      onClick={openRow(o)}
      onKeyDown={(e) => rowKey(o, e)} onContextMenu={(e) => { e.preventDefault(); setMenu(o, { x: e.clientX, y: e.clientY }) }}
      onDragOver={(e) => { if (o.Kind === 'table' && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(keyOf(o)) } }} onDragLeave={() => setOver('')} onDrop={(e) => dropFile(o, e)}>
      {withCols(o) && <button className="btn-ghost -ml-1 -mr-1 px-0.5" aria-label={expanded.has(keyOf(o)) ? 'Hide columns' : 'Show columns'} aria-expanded={expanded.has(keyOf(o))} onClick={(e) => { e.stopPropagation(); toggle(keyOf(o)) }}><Icon n="caret" size={12} className={expanded.has(keyOf(o)) ? '' : '-rotate-90'} /></button>}
      <Icon n={KIND_ICON[o.Kind] ?? 'routine'} className={isCur(o) ? 'text-accent-ink' : 'text-ink-3'} />{colors[keyOf(o)] && <span className="w-2 h-2 rounded-full flex-none" style={{ background: themed(colors[keyOf(o)]) }} aria-hidden />}<span className="flex-1 truncate" title={`${o.Name} (${o.Kind})`}>{marked.has(markKey(o)) ? <span className="text-accent-ink">● </span> : ''}{qualify && o.Schema && o.Schema !== schema ? <span className="text-ink-3">{o.Schema}.</span> : null}{o.Name}</span>
      {o.Detail && <span className={`font-mono text-caption leading-[normal] ${isCur(o) ? 'text-ink-2' : 'text-ink-3'} max-w-[7em] truncate text-right group-hover:hidden group-[:is(:focus-visible,:focus-within:not(:focus))]:hidden`} title={o.Detail}>{o.Detail}</span>}
      {/* also while the row or one of these has the keyboard focus; :has() is updated too late, and Tab would land nowhere */}
      <span className="hidden group-hover:flex group-[:is(:focus-visible,:focus-within:not(:focus))]:flex">
        <button className={`btn-ghost btn-icon ${isPinned(o) ? 'text-accent-ink' : ''}`} title={isPinned(o) ? 'Unpin' : 'Pin'} aria-label={isPinned(o) ? `Unpin ${o.Name}` : `Pin ${o.Name}`} onClick={(e) => { e.stopPropagation(); pin.mutate(o) }}><Icon n="star" className={isPinned(o) ? 'fill-current' : ''} /></button>
        <button className="btn-ghost btn-icon" title="Actions" aria-label={`Actions for ${o.Name}`} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu(o, { x: r.left, y: r.bottom }) }}><Icon n="more" /></button>
      </span>
    </div>)
  // the rows of the list, from the top down
  const rows: TreeRow[] = []
  const section = (id: string, title: string, list: DbObject[], qualify = false) => {
    rows.push({ key: id, h: 32, measure: true, draw: () => head(id, title, list.length) })
    if (isOpen(id)) for (const o of list) rows.push({ key: `${id}/${o.Schema}.${o.Name}${o.Kind}`, h: 26, level: 1, stop: true, current: isCur(o), moves: id === 'recent', cols: withCols(o) && expanded.has(keyOf(o)) ? o : undefined, draw: (aria) => item(o, aria, qualify) })
  }
  const keyRow = (r: KeyRow<DbObject>, aria: TreeAria) => r.folder
    ? <div {...aria} className={`flex items-center gap-1.5 h-[26px] pr-2 cursor-pointer ${SB_ROW}`} style={{ paddingLeft: 6 + r.depth * 14 }} data-sb-item tabIndex={0} role="treeitem" aria-expanded={r.open}
        onClick={() => foldKeys(r.path)} onKeyDown={(e) => rowKey(null, e, () => foldKeys(r.path))}>
        <span aria-hidden>{r.open ? '▾' : '▸'}</span><span className="flex-1 truncate">{r.seg}</span><span className="text-ink-3 text-caption" title={more.cut ? 'There may be more: not every key is listed' : undefined}>{r.count}{more.cut ? '+' : ''}</span></div>
    : <div {...aria} ref={isRow(r.obj!)} className={`flex items-center gap-2 h-[26px] pr-2 cursor-pointer ${SB_ROW} ${isCur(r.obj!) ? SB_OPEN : ''}`} style={{ paddingLeft: 6 + r.depth * 14 }} data-sb-item tabIndex={0} role="treeitem" title={r.obj!.Name} aria-current={isCur(r.obj!) || undefined}
        onClick={openRow(r.obj!)} onKeyDown={(e) => rowKey(r.obj!, e)} onContextMenu={(e) => { e.preventDefault(); setMenu(r.obj!, { x: e.clientX, y: e.clientY }) }}>
        <span className="flex-1 truncate">{r.seg}</span>{r.obj!.Detail && <span className="font-mono text-caption text-ink-3 max-w-[7em] truncate">{r.obj!.Detail}</span>}</div>

  // nothing to list: the filter matches no object, or the schema (or key space) is empty
  const kinds = KINDS.filter(([k]) => !hide(k)).map(([k, label]) => ({ k, label, list: found(all.filter((o) => o.Kind === k)) }))
  const kindCount = kinds.reduce((n, x) => n + x.list.length, 0)
  const empty = objects.isSuccess && !more.busy && kindCount === 0 && !groups.some((g) => found(g.items.map(lookup).filter((o): o is DbObject => !!o)).length) && !(info.caps.Editor === 'redis' && !filter && all.length > 0)

  if (!filter && pinned.length > 0) section('pinned', 'Pinned', pinned, true)
  if (!filter && sb.ShowRecent !== false && recent.length > 0) section('recent', 'Recent', recent, true)
  for (const g of groups) { const its = found(g.items.map(lookup).filter((o): o is DbObject => !!o)); if (its.length) section('group:' + g.name, g.name, its) }
  if (info.caps.Editor === 'redis' && !filter) {
    rows.push({ key: 'keys', h: 26, measure: true, draw: () => <div className={TITLE}>Keys<span className="text-ink-3 text-caption">{more.cut ? all.length.toLocaleString() + (more.total === undefined ? '+' : ' of ' + more.total.toLocaleString()) : all.length}</span></div> })
    for (const r of flattenKeys(buildKeyTree(all), folders)) rows.push({ key: (r.folder ? 'f' : 'k') + r.path, h: 26, level: r.depth + 1, stop: true, current: !r.folder && isCur(r.obj!), draw: (aria) => keyRow(r, aria) })
  } else for (const { k, label, list } of kinds) if (list.length) section('kind:' + k, k === 'table' && info.caps.Editor === 'mongo' ? 'Collections' : label, list)

  return (
    <div className={`relative w-[clamp(180px,var(--sb-w,260px),30vw)] flex-none border-r border-rule flex-col min-h-0 bg-[var(--sidebar-bg,var(--panel))] max-[760px]:fixed max-[760px]:z-30 max-[760px]:inset-y-0 max-[760px]:left-0 max-[760px]:w-[min(86vw,320px)] max-[760px]:motion-safe:transition-transform max-[760px]:duration-150 max-[760px]:ease-out ${open ? 'max-[760px]:translate-none max-[760px]:shadow-pop' : 'max-[760px]:-translate-x-[102%]'} ${collapsed ? 'hidden max-[760px]:flex' : 'flex'}`} data-ctx="sidebar" onMouseDownCapture={press} onClickCapture={secondClick}>
      <Splitter pane="sb" edge="right" label="Resize the sidebar" />
      {top}
      <div className="flex flex-col gap-1.5 flex-none px-2 pt-2 pb-1">
        <div className="flex items-center gap-0.5">
          <div className="relative flex-1 min-w-0 mr-1">
            <Icon n="search" className="absolute left-2 top-1/2 -translate-y-1/2 text-ink-3" />
            <input ref={filterBox} className="w-full pl-7 pr-6 border-rule font-sans text-body" placeholder="Filter objects" aria-label="Filter objects" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && filter) { e.stopPropagation(); setFilter('') } }} />
            {filter && <button className="btn-ghost btn-icon absolute right-0.5 top-1/2 -translate-y-1/2 text-ink-3" aria-label="Clear the filter" title="Clear" onClick={() => { setFilter(''); filterBox.current?.focus() }}><Icon n="x" /></button>}
          </div>
          <button className="btn-ghost btn-icon" title="Create a database, schema or table" aria-label="Create" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCreateAt({ x: r.left, y: r.bottom + 2 }); setCreate('menu') }}><Icon n="plus" /></button>
          <button className={`btn-ghost btn-icon ${objects.isFetching ? 'motion-safe:animate-[spin_1s_linear_infinite]' : ''}`} title="Refresh the list" aria-label="Refresh the list" onClick={() => { objects.refetch(); more.refetch(); short.refetch() }}><Icon n="refresh" /></button>
        </div>
        {info.caps.Schemas && (
          <Select className="w-full" aria-label="Schema" value={schema} onChange={setSchema} options={listed ?? [schema]} />
        )}
      </div>
      {(more.note || more.cut && !filter) && <div className="px-3 py-1.5 border-b border-rule text-caption leading-normal text-edit" role="status">{more.note || <>{more.total === undefined ? `Only the first ${all.length.toLocaleString()} keys` : `${all.length.toLocaleString()} of ${more.total.toLocaleString()} keys`} are listed. The filter searches all of them.</>}</div>}
      <ObjectTree sid={sid} sort={!!sb.SortColumns} rows={rows} top={filter} onLeave={() => setHeld(null)}>
        {objects.isFetching && <div className="relative h-[2px] -mb-[2px] z-[4] overflow-hidden bg-accent/20 after:absolute after:inset-0 after:w-2/5 after:bg-accent after:animate-slide motion-reduce:after:animate-none motion-reduce:after:w-full motion-reduce:after:opacity-60" role="progressbar" aria-label="Loading objects" />}
        {objects.isLoading && <div className="p-2.5 text-body text-ink-2">Loading objects…</div>}
        {objects.error && <div className="px-3 py-2.5 text-body text-del wrap-anywhere">{objects.error.message} <button className="btn-ghost" onClick={() => objects.refetch()}>Retry</button></div>}
        {empty && <div className="px-3 py-6 text-body text-ink-2 leading-normal">{filter ? <>Nothing matches <b className="font-medium text-ink">{filter}</b>.</> : 'Nothing here yet.'}</div>}
        {marked.size > 0 && <div className="flex flex-wrap items-center gap-1 px-3 py-1.5 text-small text-ink-2 border-b border-rule bg-soft" role="toolbar" aria-label="Marked items"><span className="flex-1 text-ink"><b className="font-semibold">{marked.size}</b> marked</span>
          <button className="btn-ghost" onClick={() => setMany(marks.filter((o) => o.Kind === 'table'))}>Export…</button><button className="btn-ghost" onClick={() => setAddTo(marks)}>Group…</button>
          {!info.readOnly && !info.caps.NoDrop && <><button className="btn-ghost btn-danger" onClick={() => bulk('truncate')}>Truncate…</button><button className="btn-ghost btn-danger" onClick={() => bulk('drop')}>Drop…</button></>}<button className="btn-ghost" onClick={() => setMarked(new Map())}>Clear</button></div>}
      </ObjectTree>
      {foot}
      {tool?.kind === 'export' && <ExportDialog sid={sid} dialect={info.caps.Dialect} notify={notify} onClose={() => setTool(null)} source={{ mode: 'table', ref: tool.obj, filters: { Filters: [], Or: false }, sort: [], columns: [], limit: 0, offset: 0 }} />}
      {tool?.kind === 'import' && <ImportDialog sid={sid} table={tool.obj} file={tool.file} notify={notify} onClose={() => setTool(null)} onDone={() => qc.invalidateQueries({ queryKey: ['objects', sid] })} />}
      {create === 'menu' && <TabMenu x={createAt.x} y={createAt.y} label="Create" items={newItems()} onClose={() => setCreate('')} />}
      {create === 'database' && <NewDatabaseDialog noun={info.caps.DatabaseNoun || 'database'} dialect={info.caps.Dialect} onClose={() => setCreate('')} onCreate={(n, opts) => admin('create_database', { Schema: '', Name: n, Kind: '' }, opts)} />}
      {addTo && <GroupDialog items={addTo} groups={groups} onClose={() => setAddTo(null)} onPick={(name) => {
        const keys = addTo.map(keyOf), has = groups.some((g) => g.name === name)
        saveGroups(has ? groups.map((g) => (g.name === name ? { ...g, items: [...new Set([...g.items, ...keys])] } : g)) : [...groups, { name, items: keys }]); setAddTo(null)
      }} />}
      {newTable !== null && <Dialog title={`New table ${newTable}`} onClose={async () => { if (!newDirty.current || await confirm('Discard the new table?', undefined, 'Discard')) setNewTable(null) }}>
        <div className="flex flex-col min-h-0 max-h-[70vh]"><StructureEditor creating sid={sid} caps={info.caps} obj={{ Schema: schema, Name: newTable, Kind: 'table' }} notify={notify} onPlan={setCreatePlan} onDirty={(v) => { newDirty.current = v }} /></div>
      </Dialog>}
      {createPlan && <PlanDialog sid={sid} plan={createPlan} onClose={() => setCreatePlan(null)} onApplied={() => { setCreatePlan(null); setNewTable(null); qc.invalidateQueries({ queryKey: ['objects', sid] }); notify('Changes sent') }} />}
      {many && <MultiExportDialog sid={sid} info={info} initial={many} notify={notify} onClose={() => setMany(null)} />}
      {menuAt && <TabMenu x={menuAt.x} y={menuAt.y} label={menuAt.o.Name} items={objectItems(menuAt.o)} onClose={() => setMenu(null)} />}
      {colorFor && <Dialog title={`Colour of ${colorFor.Name}`} onClose={() => setColorFor(null)}>
        <div className="flex items-center gap-2">
          {SWATCHES.map((c) => <button key={c} className={`w-6 h-6 p-0 rounded-sm ${colors[keyOf(colorFor)] === c ? 'outline outline-2 outline-ink' : ''}`} style={{ background: themed(c) }} aria-label={`Use ${presetName(c) ?? c}`} aria-pressed={colors[keyOf(colorFor)] === c} onClick={() => { setColor(colorFor, c); setColorFor(null) }} />)}
          <input type="color" aria-label="Pick a colour" className="w-8 h-6 p-0" value={/^#[0-9a-f]{6}$/i.test(colors[keyOf(colorFor)] ?? '') ? colors[keyOf(colorFor)] : '#7aa2f7'} onChange={(e) => setColor(colorFor, e.target.value)} />
          <button className="btn-ghost" onClick={() => { setColor(colorFor, ''); setColorFor(null) }}>None</button>
        </div>
        <div className="flex justify-end mt-[18px]"><button className="btn-primary" onClick={() => setColorFor(null)}>Done</button></div>
      </Dialog>}
    </div>
  )
}

// New database: a name, and the options the engine takes (the terminal's New database form): encoding and collation on PostgreSQL / MySQL,
// replication strategy and factor on Cassandra, the first collection on MongoDB.
function NewDatabaseDialog({ noun, dialect, onCreate, onClose }: { noun: string; dialect: string; onCreate: (name: string, opts?: Record<string, string>) => void; onClose: () => void }) {
  const [name, setName] = useState(''), [enc, setEnc] = useState(''), [col, setCol] = useState(''), [strat, setStrat] = useState('SimpleStrategy'), [repl, setRepl] = useState('1'), [first, setFirst] = useState('')
  const sqlOpts = dialect === 'postgres' || dialect === 'mysql', cql = dialect === 'cql', mongo = dialect === 'mongo' // MongoDB makes a database with its first collection
  const ready = !!name.trim() && (!mongo || !!first.trim())
  return (
    <Dialog title={`New ${noun}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) onCreate(name.trim(), mongo ? { collection: first.trim() } : sqlOpts ? { encoding: enc.trim(), collation: col.trim() } : cql ? { strategy: strat.trim(), replication: repl.trim() } : undefined) }}>
        <div className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 items-center text-body [&_label]:text-ink-2">
          <label>Name</label><input autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          {mongo && <><label>First collection</label><input aria-label="First collection" placeholder="MongoDB makes the database with it" value={first} onChange={(e) => setFirst(e.target.value)} /></>}
          {sqlOpts && <><label>Encoding</label><input aria-label="Encoding" placeholder="server default, e.g. UTF8" value={enc} onChange={(e) => setEnc(e.target.value)} />
            <label>Collation</label><input aria-label="Collation" placeholder="server default" value={col} onChange={(e) => setCol(e.target.value)} /></>}
          {cql && <><label>Replication strategy</label><input aria-label="Replication strategy" value={strat} onChange={(e) => setStrat(e.target.value)} />
            <label>Replication</label><input aria-label="Replication (factor, or dc1:3,dc2:2)" placeholder="factor, or dc1:3,dc2:2" value={repl} onChange={(e) => setRepl(e.target.value)} /></>}
        </div>
        <div className="flex justify-end gap-2 mt-[18px]"><button type="button" onClick={onClose}>Cancel</button><button className="btn-primary" type="submit" disabled={!ready}>Preview</button></div>
      </form>
    </Dialog>
  )
}

// Add to group: an existing group or a new one.
function GroupDialog({ items, groups, onPick, onClose }: { items: DbObject[]; groups: ItemGroup[]; onPick: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  return (
    <Dialog title={items.length === 1 ? `Add ${items[0].Name} to a group` : `Add ${items.length} items to a group`} onClose={onClose}>
      <div className="flex flex-col gap-0.5">{groups.map((g) => <button key={g.name} className={MI} onClick={() => onPick(g.name)}>{g.name} <span className="text-ink-3">{g.items.length}</span></button>)}</div>
      <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onPick(name.trim()) }}>
        <input autoFocus className="flex-1 min-w-0" aria-label="New group" placeholder="new group name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-primary" type="submit" disabled={!name.trim()}>Create</button>
      </form>
      <div className="flex justify-end mt-[18px]"><button onClick={onClose}>Cancel</button></div>
    </Dialog>
  )
}
