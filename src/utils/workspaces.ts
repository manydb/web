// What the browser tab remembers about workspaces: the open sessions (sessionStorage, so a reload comes back to them), each session's open
// tabs, and the workspaces to reopen on the next start ([general] reopen_workspaces; localStorage, like the terminal's last session).
// shortcut: the "last workspaces" list lives in this browser's localStorage, so a different port or browser starts empty; a server-side state key is the upgrade.

const OPEN = 'manydb-open'
const TABS = 'manydb-tabs-'
const LAST = 'manydb-last'
const REOPENED = 'manydb-reopened'

const get = (s: Storage, k: string) => { try { return s.getItem(k) } catch { return null } }
const set = (s: Storage, k: string, v: string | null) => { try { v === null ? s.removeItem(k) : s.setItem(k, v) } catch { /* private mode */ } }
const json = <T,>(s: Storage, k: string, d: T): T => { try { return JSON.parse(get(s, k) || 'null') ?? d } catch { return d } }

// A stored value of the wrong shape (valid JSON, but not what this code wrote) is treated like a missing one.
export const asRecord = (v: unknown): Record<string, string> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {})
export const asSavedTabs = (v: unknown): SavedTabs | null => {
  const o = v as SavedTabs | null
  return o && typeof o === 'object' && Array.isArray(o.tabs) && Array.isArray(o.active) && o.active.length >= 2 ? { tabs: o.tabs.filter((t) => t && typeof t === 'object'), active: [Number(o.active[0]) || 0, Number(o.active[1]) || 0], split: !!o.split, ...(typeof o.database === 'string' && { database: o.database }), ...(typeof o.place === 'string' && { place: o.place }) } : null
}

export const openSessions = (): Record<string, string> => asRecord(json(sessionStorage, OPEN, {}))
export function remember(name: string, sid: string) { // a session has one name: another program may have renamed or deleted its connection
  const o = openSessions(); if (o[name] === sid) return
  const was = Object.keys(o).find((k) => o[k] === sid)
  set(sessionStorage, OPEN, JSON.stringify(was && !(name in o) ? rekey(o, was, name) : { ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== sid)), [name]: sid }))
}
export function forget(sid: string) { const o = openSessions(); for (const k in o) if (o[k] === sid) delete o[k]; set(sessionStorage, OPEN, JSON.stringify(o)); set(sessionStorage, TABS + sid, null) }

// open tabs of one session, restored after a reload
export type SavedTabs = { tabs: Record<string, unknown>[]; active: [number, number]; split: boolean; database?: string; place?: string } // database: where the tables of the table tabs are; place: on which server (SessionInfo.place)
export const loadTabs = (sid: string): SavedTabs | null => asSavedTabs(json<unknown>(sessionStorage, TABS + sid, null))
// A tab with an editor whose first line is `-- sensitive` is never persisted (the documented opt-out; store.Sensitive in the engine is the same rule),
// and one editor's text is capped at 64 KB.
export const MAX_TAB_TEXT = 64 * 1024
export const sensitive = (text: string): boolean => /^\s*--\s*sensitive\b/i.test(text.split('\n', 1)[0])
export const persistable = (t: Record<string, unknown>): boolean => ![t.text, t.second].some((x) => typeof x === 'string' && sensitive(x))
export const capText = (t: Record<string, unknown>): Record<string, unknown> => ({ ...t, ...Object.fromEntries(['text', 'second'].flatMap((k) => { const x = t[k]; return typeof x === 'string' && x.length > MAX_TAB_TEXT ? [[k, x.slice(0, MAX_TAB_TEXT)]] : [] })) })
// tabsFor leaves out the table and diagram tabs of another database: the session moved on to one while the page was away, and its
// tables of the same names are other tables. gone is how many it left out.
export function tabsFor(v: SavedTabs, database: string): { v: SavedTabs; gone: number } {
  if (v.database === undefined || v.database === database) return { v, gone: 0 }
  const keep = v.tabs.map((t) => t.kind !== 'table' && t.kind !== 'diagram')
  return { v: shrink(v, keep), gone: keep.filter((k) => !k).length }
}
const shrink = (v: SavedTabs, keep: boolean[]): SavedTabs => { // dropping a tab shifts the indexes of the active ones
  const n = keep.filter(Boolean).length
  const at = (i: number) => Math.max(0, Math.min(n - 1, keep.slice(0, i).filter(Boolean).length)) // a dropped last tab falls back to the one before
  return { ...v, tabs: v.tabs.filter((_, i) => keep[i]), active: [at(v.active[0]), at(v.active[1])] }
}
export function saveTabs(sid: string, v: SavedTabs) {
  const s = shrink(v, v.tabs.map(persistable))
  set(sessionStorage, TABS + sid, JSON.stringify({ ...s, tabs: s.tabs.map(capText) }))
}

// The tabs the server keeps for a connection's next session ([editor] auto_save_tabs). Another browser tab or the terminal saves its own
// there too, so a save also says what this browser tab read or saved last (was): the server changes only that and keeps the rest.
export type OpenTab = { kind: string; name?: string; text?: string; database?: string }
const KNOWN = 'manydb-autosaved-'
const known = new Map<string, OpenTab[]>() // sessionStorage has a copy, for a reload
const sending = new Map<string, Promise<void>>()
export function noteAutosaved(conn: string, list: OpenTab[]) {
  known.set(conn, list)
  set(sessionStorage, KNOWN + conn, null); set(sessionStorage, KNOWN + conn, JSON.stringify(list)) // no room: rather none than an old one
}
export const autosaved = (conn: string): OpenTab[] | undefined => { const l = known.get(conn) ?? json<unknown>(sessionStorage, KNOWN + conn, null); return Array.isArray(l) ? l : undefined }
// autosave sends one list after the other: was is only right when the save before it has been answered
export function autosave(conn: string, tabs: OpenTab[], put: (body: { was?: OpenTab[]; tabs: OpenTab[] }) => Promise<unknown>): Promise<void> {
  const p = (sending.get(conn) ?? Promise.resolve()).then(async () => { await put({ was: autosaved(conn), tabs }); noteAutosaved(conn, tabs) })
  sending.set(conn, p.catch(() => {}))
  return p
}
// what of the open tabs is saved: with first the first editor, and those that came back from the last time (back) until they are closed
// second, the text of a tab's lower editor, is not saved there, but it can ask that the tab is not
export function toAutosave(mode: string, tabs: (OpenTab & { back?: boolean; second?: string | null })[]): OpenTab[] {
  const sql = tabs.filter((t) => t.kind === 'sql' && t.text?.trim() && !sensitive(t.text) && !sensitive(t.second ?? ''))
  return (mode === 'first' ? sql.filter((t, i) => i === 0 || t.back) : tabs.filter((t) => t.kind !== 'sql' || sql.includes(t))).map(({ back: _, second: __, ...t }) => t)
}

// connection name -> database it was showing, in the order they were opened
export const lastWorkspaces = (): Record<string, string> => asRecord(json(localStorage, LAST, {}))
export function noteWorkspace(name: string, database: string) { const l = lastWorkspaces(); if (l[name] !== database) { l[name] = database; set(localStorage, LAST, JSON.stringify(l)) } }
export function dropWorkspace(name: string) { const l = lastWorkspaces(); if (name in l) { delete l[name]; set(localStorage, LAST, JSON.stringify(l)) } }
// the start page reopens the last workspaces once per browser tab
export const reopenDue = () => get(sessionStorage, REOPENED) === null && Object.keys(openSessions()).length === 0
export const markReopened = () => set(sessionStorage, REOPENED, '1')

// What this browser remembers under a connection's name, moved to its new one: the open workspace, the one to reopen, the colours and
// folded groups of the object list, and the diagram's layout and colours. The server moves the rest.
const PER_CONNECTION = ['manydb-objcolors:', 'manydb.folded.']
const PER_SCHEMA = ['manydb-er:', 'manydb-er-colors:'] // + name/database/schema
export function renameConnection(from: string, to: string) {
  const o = openSessions(); if (o[from]) { set(sessionStorage, OPEN, JSON.stringify(rekey(o, from, to))) }
  const l = lastWorkspaces(); if (from in l) { set(localStorage, LAST, JSON.stringify(rekey(l, from, to))) }
  const a = autosaved(from); if (a) noteAutosaved(to, a)
  let keys: string[] = []
  try { keys = Object.keys(localStorage) } catch { return } // storage blocked: nothing was kept
  const moved = keys.flatMap((k): [string, string][] => [
    ...PER_CONNECTION.filter((p) => k === p + from).map((p): [string, string] => [k, p + to]),
    ...PER_SCHEMA.filter((p) => k.startsWith(`${p}${from}/`)).map((p): [string, string] => [k, p + to + k.slice(p.length + from.length)]),
  ])
  for (const [k, n] of moved) { set(localStorage, n, get(localStorage, k)); set(localStorage, k, null) }
}
// dropConnection forgets all of that, except the open workspace, for a connection that was deleted or one that gets the name of a deleted one.
export function dropConnection(name: string) {
  dropWorkspace(name)
  let keys: string[] = []
  try { keys = Object.keys(localStorage) } catch { return }
  for (const k of keys) if (PER_CONNECTION.some((p) => k === p + name) || PER_SCHEMA.some((p) => k.startsWith(`${p}${name}/`))) set(localStorage, k, null)
}
const rekey = (o: Record<string, string>, from: string, to: string) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k === from ? to : k, v])) // keeps the order: the last one opened is shown
