import { handoffPut, handoffTake, linkWithToken } from './links'
import { confirm } from './prompts'
import { logoutSteps } from './logout'
import { openSessions } from './workspaces'
import type { Shown } from './geom'
import type { Marks, RawText } from './rawtext'
import { movedTo, placeHeaders, show } from './showing'

// Types use the Go field names of the db/config structs (the API serializes them as-is).
const KEY = 'manydb-token'

// The server prints http://host/#token=...; the fragment never reaches the server or logs.
export function initToken() {
  const m = location.hash.match(/token=([^&]+)/)
  if (!m) {
    try { const t = handoffTake(localStorage); if (t && !sessionStorage.getItem(KEY)) { sessionStorage.setItem(KEY, t); memToken = t } } catch { /* storage blocked: the fragment form still works */ }
    return
  }
  try { sessionStorage.setItem(KEY, m[1]) } catch { /* private mode: token lives only until reload */ }
  memToken = m[1]
  history.replaceState(null, '', location.pathname + location.search)
}
let memToken = ''
function token() {
  try { return sessionStorage.getItem(KEY) ?? memToken } catch { return memToken }
}
// withToken adds the access token as a #token= fragment, so a link opened in another browser tab (a new tab starts with an empty
// sessionStorage) still signs in; every in-app link and window.open goes through it.
export const withToken = (url: string) => linkWithToken(url, token())
// openWindow opens a same-origin page in a new browser tab and hands the token over through localStorage (WU-5), so it never shows in a URL.
export function openWindow(url: string) {
  try { handoffPut(localStorage, token()) } catch { url = withToken(url) } // no storage: fall back to the fragment
  window.open(url, '_blank', 'noopener')
}

// signOut logs this browser tab out: its sessions are closed, the server expires the [web] password login cookie, the token (sessionStorage
// and memory) and the rest of what the tab kept are cleared, and the page reloads at the start, which asks to sign in again.
export const signOut = (go: () => void = () => location.assign('/')) => logoutSteps({
  sessions: Object.values(openSessions()),
  call: (method, path) => api(method, path),
  forget: () => { memToken = ''; try { sessionStorage.clear() } catch { /* storage blocked: nothing was kept */ } },
  go,
})

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message) }
}
// adviceOf is the server's sentence about what to check when a connection did not open (internal/db/advice.go, shown by both UIs); '' = it
// has none, and the error is shown alone.
export const adviceOf = (e: unknown): string => (e instanceof ApiError && e.body?.advice) || ''

// Requests that run user queries are tracked, so cancel_queries can abort whatever is in flight.
const inflight = new Map<AbortController, string>() // -> its path
const CANCELLABLE = /^\/sessions\/[^/]+\/(exec|rows|count|explain)(\/|$)/
export const inflightCount = () => inflight.size
// statementRuns: leaving the page cancels it, so the browser asks first. Not for rows and counts that only load a table.
export const statementRuns = () => [...inflight.values()].some((p) => /\/exec(\/|$)/.test(p))
export function cancelInflight() { const n = inflight.size; inflight.forEach((_, c) => c.abort()); inflight.clear(); return n }

// RAN is sent once a statement ran or a change was sent, also one that failed or was cancelled: the server has added it to the history.
export const RAN = 'manydb:ran'
const RUNS = /^\/sessions\/[^/]+\/(exec(\/stream)?|apply)$/
const ran = (path: string) => { if (RUNS.test(path)) window.dispatchEvent(new Event(RAN)) }

// ETag of the last GET per path (the connection list's version: PUT /connections sends it back as If-Match).
export const etags: Record<string, string> = {}

export async function api<T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  let own: AbortController | undefined
  if (method === 'POST' && CANCELLABLE.test(path)) {
    own = new AbortController(); inflight.set(own, path)
    signal?.addEventListener('abort', () => own!.abort())
    signal = own.signal
  }
  try { return await send<T>(method, path, body, signal, headers) } finally { if (own) inflight.delete(own); ran(path) }
}

// signedOut announces that the password login has ended (12 hours, or another sign-in): main.tsx asks for the password over the page
function signedOut(path: string, status: number, body: any) { if (status === 401 && body?.login && path !== '/login' && path !== '/meta') window.dispatchEvent(new Event('manydb:signin')) }
// told announces that a session is on another database or schema than this page shows (Workspace.tsx answers)
function told(path: string, body: any) { const m = movedTo(path, body); if (m) window.dispatchEvent(new CustomEvent('manydb:moved', { detail: m })) }

// NoAnswer: manydb itself did not answer. The browser's own words ("Failed to fetch", "Load failed") say nothing to anybody.
export class NoAnswer extends Error {}
const cut = (path: string) => (e: unknown): never => {
  throw e instanceof TypeError ? new NoAnswer(`The manydb server does not answer: it was stopped, or the network is down.${/\/exec(\/|$)/.test(path) ? ' If the statement was under way, look whether it ran before you run it again.' : ''}`) : e
}
const reach = (path: string, init: RequestInit) => fetch('/api' + path, init).catch(cut(path))

// troubled announces that a statement ran but could not be written to the history (Workspace.tsx shows it). A moment later: "saved" and
// the like come right after the answer, and there is one message line.
export function troubled(d: any) { if (d?.trouble) setTimeout(() => window.dispatchEvent(new CustomEvent('manydb:trouble', { detail: d.trouble })), 100) }

async function send<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  const sent = body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)
  const res = await reach(path, {
    method, signal,
    keepalive: method === 'PUT' && path.startsWith('/state/table?') && typeof sent === 'string' && sent.length < 16_000, // sent also when the page is just being left; browsers refuse more than 64 KB
    headers: { Authorization: 'Bearer ' + token(), ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...placeHeaders(path), ...headers },
    body: sent,
  })
  const tag = res.headers.get('ETag')
  if (tag && method === 'GET') etags[path] = tag
  const text = await res.text().catch(cut(path)) // an aborted or truncated body throws here instead of becoming {}
  let data: any = {}
  if (text) { try { data = JSON.parse(text) } catch (e) { if (res.ok) throw e } }
  if (res.status === 423) window.dispatchEvent(new Event('manydb:lock')) // the server is locked (another tab, or a restart): show the lock (Lock.tsx LOCK_EVENT)
  told(path, data)
  troubled(data)
  signedOut(path, res.status, data)
  if (!res.ok) throw new ApiError(res.status, data.error ?? res.statusText, data)
  return data as T
}

// stream sends a request whose answer is a Server-Sent Events stream and calls onEvent for each event; EventSource cannot
// carry the bearer token, so this reads the body itself. An error before the stream starts is the usual JSON error (ApiError).
export async function stream(method: string, path: string, body: unknown, onEvent: (name: string, data: any) => void, signal?: AbortSignal): Promise<void> {
  let own: AbortController | undefined
  if (method === 'POST' && CANCELLABLE.test(path)) { own = new AbortController(); inflight.set(own, path); signal?.addEventListener('abort', () => own!.abort()); signal = own.signal }
  try {
    const res = await reach(path, { method, signal, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json', ...placeHeaders(path) }, body: body === undefined ? undefined : JSON.stringify(body) })
    if (!res.ok) {
      const text = await res.text(); let data: any = {}
      try { data = JSON.parse(text) } catch { /* not JSON */ }
      told(path, data); signedOut(path, res.status, data)
      throw new ApiError(res.status, data.error ?? res.statusText, data)
    }
    const rd = res.body!.getReader(), dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { value, done } = await rd.read().catch(cut(path))
      if (done) break
      buf += dec.decode(value, { stream: true })
      for (let at = buf.indexOf('\n\n'); at >= 0; at = buf.indexOf('\n\n')) {
        const block = buf.slice(0, at); buf = buf.slice(at + 2)
        const name = /^event: (.*)$/m.exec(block)?.[1] ?? 'message', data = /^data: (.*)$/m.exec(block)?.[1]
        if (data !== undefined) { const d = JSON.parse(data); if (name === 'end') told(path, d); onEvent(name, d) }
      }
    }
  } finally { if (own) inflight.delete(own); ran(path) }
}

// decodeName undoes a percent-encoded file name; a raw name with a stray % (100%.csv) is used as it is.
function decodeName(n: string) { try { return decodeURIComponent(n) } catch { return n } }

// download posts a request (a GET when there is no body) whose answer is a file and returns it with the name the server chose. cut: the file
// holds only that many rows of its query, which returns more; 0 = it is whole. note: what else to know of the file,
// '' for nothing. exportSaved is what to say then.
export const exportSaved = (cut?: number, note?: string) => (cut ? `Export saved: only the first ${cut.toLocaleString()} rows, the query returns more` : 'Export saved') + (note ? `. ${note}` : '')
export async function download(path: string, body?: unknown, signal?: AbortSignal): Promise<{ blob: Blob; name: string; cut: number; note: string }> {
  const res = await reach(path, { signal, method: body === undefined ? 'GET' : 'POST', headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json', ...placeHeaders(path) }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) {
    let msg = res.statusText
    try { const b = await res.json(); msg = b.error ?? msg; signedOut(path, res.status, b) } catch { /* not JSON */ }
    throw new ApiError(res.status, msg, {})
  }
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') ?? '')
  return { blob: await res.blob(), name: m ? decodeName(m[1]) : 'export', cut: Number(res.headers.get('X-Manydb-Cut')) || 0, note: decodeName(res.headers.get('X-Manydb-Note') ?? '') }
}

// beacon sends a DELETE that survives the page going away (pagehide), where a normal fetch is cancelled.
export function beacon(path: string) {
  try { fetch('/api' + path, { method: 'DELETE', keepalive: true, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' } }).catch(() => {}) } catch { /* nothing to do */ }
}

// SavedRef names a saved query: the one a query tab was opened from or saved to. Path is its file, Folder/Name what the user calls it.
export type SavedRef = { Path: string; Name: string; Folder: string; Shared?: boolean }
export const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/')

// postQuery saves a query; when the name is taken it asks before replacing it (the server answers 409 {exists}).
export async function postQuery(path: string, body: Record<string, unknown>) {
  try { return await api('POST', path, body) } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.body.exists && await confirm(`A saved query "${body.Name}" already exists. Replace it?`, undefined, 'Replace')) return api('POST', path, { ...body, Overwrite: true })
    throw e
  }
}

// upload builds the multipart body the import endpoints take: the `options` JSON first, then the raw file.
export function upload(options: unknown, file: Blob): FormData {
  const f = new FormData()
  f.append('options', JSON.stringify(options)); f.append('file', file)
  return f
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const qs = (o: Record<string, string | number | undefined>) =>
  '?' + Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')

export type SSH = { Host: string; Port: number; User: string; Key: string; Password: string; ProxyJump?: string }
export type Connection = {
  Name: string; Driver: string; Host: string; Port?: number; User?: string; Password?: string; PasswordCmd?: string
  Keychain?: string // the OS keychain entry that holds the passwords; 'new' asks the server for one; '' = not used
  Database?: string; Tag?: string; Color?: string; SafeMode?: string; Group?: string; SSLMode?: string; Encoding?: string
  SSLCA?: string; SSLCert?: string; SSLKey?: string; SocksProxy?: string; IAMAuth?: boolean; Bootstrap?: string[] | null
  Options?: Record<string, string>; SSH?: SSH | null
  ReadOnly?: boolean; Mask?: string[]; Source?: string; Open?: OpenTarget | null; Tools?: Record<string, string>
  lastConnected?: string // RFC3339, or "" when never connected (GET /connections only)
}
export type OpenTarget = { Schema: string; Table: string; Column: string; Operation: string; Value: string; Condition: string }
export type Caps = {
  Schemas: boolean; Indexes: boolean; Triggers: boolean; ForeignKeys: boolean; Views: boolean; MatViews: boolean
  Functions: boolean; Sequences: boolean; Transactions: boolean; Document: boolean; Editor: string; Dialect: string
  DatabaseNoun: string; Types: string[] | null; ReorderColumns?: boolean; ProcessList?: boolean; Users?: boolean
  NoEdit?: boolean; NoDesign?: boolean; NoBulkUpdate?: boolean; NoDrop?: boolean; NoDatabases?: boolean; NoNewDB?: boolean; NoSchemaDDL?: boolean; NoDropKinds?: string[] | null; Explain?: string
  Cascade?: boolean; CloneNote?: string
  ObjectLimit?: number // the object list stops at this many (0 = it holds all); see utils/cutlist
  QueryBuilder?: boolean // an engine whose SELECT the query builder writes
}

// documentJSON is db.DocumentJSON: the engines whose rows are whole documents in JSON exports and imports.
export const documentJSON = (caps: Pick<Caps, 'Dialect'>) => caps.Dialect === 'mongo' || caps.Dialect === 'partiql' || caps.Dialect === 'elasticsearch'
// keepsFields is importer.KeepsFields: every field of the file goes in under its own name, also one the table does not show yet.
// Elasticsearch needs a JSON file for that: the text of a CSV cell does not say what type a new field gets.
export const keepsFields = (caps: Pick<Caps, 'Dialect'>, source: string) => documentJSON(caps) && (source === 'json' || caps.Dialect !== 'elasticsearch')
const NO_INSERT = ['mongo', 'redis', 'elasticsearch', 'influxql', 'influxsql']
// exportFormats is export.FormatsFor: SQL only on engines that have an INSERT statement to read the file with.
export const exportFormats = (dialect: string) => [{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'sql', label: 'SQL INSERTs' }, { value: 'xlsx', label: 'Excel (xlsx)' }, { value: 'parquet', label: 'Parquet' }].filter((f) => f.value !== 'sql' || !NO_INSERT.includes(dialect))
// sqlStructure is export.SQLStructure: PartiQL has no statement that creates or drops a table.
export const sqlStructure = (dialect: string) => dialect !== 'partiql'
export type SessionInfo = {
  id: string; name: string; driver: string; caps: Caps; serverInfo: string; database: string; schema: string
  level: string; levelLabel: string; rowLimit: number; color: string; tag: string; encoding?: string
  readOnly?: boolean; open?: OpenTarget | null; pinnable?: boolean
  schemaFixed?: boolean // the session cannot change its schema: the sidebar shows another one by itself
  refused?: Record<string, string> // menus.Refused: the actions this connection has no use for, and what to say instead (the terminal says the same)
  host?: string; port?: number; user?: string; sslMode?: string; ssh?: boolean
  place?: string // a mark of the server, account or file the connection leads to; equal marks = the same place
}
export type ObjRef = { Schema: string; Name: string; Kind: string; Args?: string /* PostgreSQL functions: "(a integer)", which tells overloads apart */ }
export type DbObject = ObjRef & { Detail: string }
// findObjects asks the server for the objects whose name holds text (Caps.ObjectLimit). More: stopped at the limit; Partial: not every name was looked at.
export type Found = { Objects: DbObject[]; More: boolean; Partial: boolean }
export const findObjects = (sid: string, text: string, limit: number, signal?: AbortSignal) => api<Found>('GET', `/sessions/${sid}/objects/find` + qs({ text, limit }), undefined, signal)
export type Column = { Name: string; Type: string; Nullable: boolean; Default: string; HasDef: boolean; PK: boolean; Extra: string; Invisible?: boolean; FK: { Columns?: string[]; RefSchema: string; RefTable: string; RefColumns: string[] } | null }
export type Filter = { Column: string; Op: string; Value: string; Enabled: boolean }
export type FilterSet = { Filters: Filter[]; Or: boolean }
export type Sort = { Column: string; Desc: boolean }
export type ResultCol = { name: string; type: string; pk?: boolean; auto?: boolean; computed?: boolean; id?: string } // auto: the server gives a new row its value; computed: it refuses a value for it; id: tells two result columns of one name apart (columnIds)
export type ResultData = {
  resultId?: string; columns: ResultCol[]; cells: (string | null)[][]; docs?: string[]; affected: number
  cutId?: string // some large binary cells are cut (utils/cutcell.ts): the result on the server that has them whole
  shown?: Shown // the text of the cells that hold a geometry (utils/geom.ts)
  notText?: Marks // the cells that hold a text that is not UTF-8 (utils/rawtext.ts)
  isText?: Marks // the cells that hold another text which can read like binary data
  docsLeft?: boolean // docs was left out, because it is large: ask for it with onlyDocs
  hasRows: boolean; message?: string; durationMs: number; truncated: boolean; editable: boolean
  next?: string; prev?: string // a table page: how the server finds the page after it and the one before (Place.beside)
  walked?: { offset: number; more: boolean } // the page was found that way: how many rows are before it, and whether any follow
  unordered?: string // a table page without a fixed order: what to tell the user
  pageSort?: string // a table page that is sorted only by itself, because the server cannot sort by that column: what to tell the user
  table?: { schema: string; name: string; pk: string[]; rest?: boolean; named?: string } // exec results: the table an editable SELECT reads; rest: it has columns that are not in the result; named: the SELECT with the schema of the table written out
}
export type ExecItem = ResultData & { stmt: string; label?: string; error?: string; noticeId?: string; cursor?: string; pageSize?: number; pinned?: boolean; db?: string; schema?: string; n?: number } // db, schema: what the workspace was on after the run; n names the result tab in this page, whatever place it has and however often its rows are read again
export type Meta = {
  drivers: string[]; sslModes: string[]; safeModes: string[]; operators: Record<string, string[]>
  config: { general: Record<string, any>; editor: Record<string, any>; table: Record<string, any>; sidebar: Record<string, any>; csv: { Delimiter: string; Quote: string; LineBreak: string; Decimal: string; NullAs?: string; QuoteMode?: string } }
  theme: { Name: string; Colors: Record<string, string> | null }
  web?: { fontSize: number; lineHeight: string; notifications: boolean; autoHideScrollbars?: boolean; toolbar?: string[] }
  security?: { passcode: boolean; lockAfterMins: number }
  themes?: string[]; version?: string; passwordCmdPresets?: { name: string; command: string; note: string }[]
  keymap: import('./keys').Keymap
  fileBased?: string[]; defaultPorts?: Record<string, number>; queriesDir?: string; tags?: { name: string; color: string }[]
  mcp?: { enabled: boolean; listen: string; tls: boolean }; export?: { filename: string; header?: boolean }; ai?: { provider: string; model: string; providers?: string[] }; csvWarning?: string
  login?: boolean; secure?: boolean
  pluginConflicts?: string[]
  configWarnings?: string[] // numbers of config.toml that were out of range, and what is used instead
  menus?: Record<string, MenuItem[]>
}
// one row of the jobs centre (GET /sessions/{sid}/jobs)
export type JobRow = { id: string; kind: string; title: string; done: boolean; err: string; progress: number; file: string; created: string; lines: string[] }
export type Job = { done: boolean; error: string; rows: number; batches: number; total: number; checked: number; cut?: number; file?: string; hits: { ref: ObjRef; count: number; filters: FilterSet; error?: string }[]; lines: string[] }
// startJob starts a background job. One whose dialog closed before the answer is stopped at once: nobody else knows its id.
export async function startJob<R extends { job: string }>(sid: string, path: string, body: unknown, signal: AbortSignal): Promise<R> {
  const r = await api<R>('POST', `/sessions/${sid}/${path}`, body)
  if (signal.aborted) api('DELETE', `/sessions/${sid}/jobs/${r.job}`).catch(() => {})
  signal.throwIfAborted()
  return r
}

// watchJob follows a background job over its event stream (progress, line, done) and calls onSnap with the whole state after each event;
// when the stream breaks it polls the job instead, so a proxy that buffers event streams only costs the live updates.
export async function watchJob(sid: string, id: string, onSnap: (j: Job) => void, signal?: AbortSignal): Promise<Job> {
  const j: Job = { done: false, error: '', rows: 0, batches: 0, total: 0, checked: 0, hits: [], lines: [] }
  const emit = () => onSnap({ ...j, lines: [...j.lines] })
  try {
    await stream('GET', `/sessions/${sid}/jobs/${id}/events`, undefined, (ev, d) => {
      if (ev === 'progress') Object.assign(j, d)
      else if (ev === 'line') j.lines.push(d.line)
      else if (ev === 'done') { j.done = true; j.error = d.error ?? '' }
      emit()
    }, signal)
  } catch (e) {
    if (signal?.aborted || (e instanceof ApiError && e.status === 404)) throw e
  }
  while (!j.done) { // the stream ended early: poll
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    Object.assign(j, await api<Job>('GET', `/sessions/${sid}/jobs/${id}`, undefined, signal)); emit()
    if (!j.done) await new Promise((r) => setTimeout(r, 500))
  }
  return j
}
export type Gate = { confirm: boolean; password: boolean }
export type Plan = { planId: string; statements: { display: string; readOnly: boolean }[]; gate: Gate; transactions: boolean; levelLabel: string; warnings?: string[]
  tables?: ObjRef[] // the tables that a tool's plan writes to
  done?: string // what a tool's plan does, to say once it is applied
  ask?: string // why the number of statements has to be typed before the plan is sent (it deletes rows, or is large); empty: it has not
  schema?: string // set by the page: the schema the statements change, when that is not the current one
  // then: what the workspace does with the open tabs once the plan is applied. Set by the page that asked for the plan, not by the engine:
  // a table that is deleted has no tab any more, and a renamed one keeps its tab under the new name
  then?: { dropped?: ObjRef[]; emptied?: ObjRef[]; droppedSchema?: string; renamed?: [ObjRef, string] } }
export type Special = { $: 'null' | 'default' | 'empty' } | { $expr: string; $advanced?: 'true' } | RawText
export type Val = string | null | Special

// switchSchema makes name the session's current schema (both UIs' sidebar switch) and answers the new session info
export const switchSchema = (sid: string, name: string) => api<SessionInfo>('POST', `/sessions/${sid}/schema`, { name }).then((i) => { show(sid, i); return i })
export { keyOf } from './links'
export const recentKey = (r: ObjRef) => r.Schema + '.' + r.Name // recents and table state, like the TUI
export const sameRef = (a: ObjRef, b: ObjRef) => a.Schema === b.Schema && a.Name === b.Name && a.Kind === b.Kind && (a.Args ?? '') === (b.Args ?? '')

// clip shortens long values for one-line places (toasts, the changeset, tooltips); the popover shows the whole thing.
export const clip = (s: string, n = 120) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s)

// ---- milestone 3 (Board, Var, Panel, User and Grant use the Go field names, like the rest) ----
export type DbUser = { Name: string; Host: string; Attrs: string[] | null; Limits?: Record<string, number> | null; Grants: { Object: string; Privs: string[]; Columns?: string[] | null }[] | null }
export type BoardVar = { Name: string; Label: string; Default: string; Options: string[] | null }
export type BoardPanel = { Title: string; Kind: string; Query: string; Chart: string; Target?: string; RefreshOn?: string; Table?: string; var?: string; options?: string[] | null; format?: string; default?: string }
export type BoardInfo = { name: string; refreshSecs: number; connection?: string; vars: BoardVar[]; panels: BoardPanel[]; error: string; shared?: boolean }
export type PanelOut = { title: string; kind: string; number?: string; error?: string; result?: ResultData; labels: string[]; values: number[]; series?: { name: string; values: number[] }[] }
export type ItemGroup = { name: string; items: string[] }
export type PluginInfo = { name: string; contexts: string[]; output: string; error: string; key?: string; js?: boolean }
export type PluginEffect = { Kind: 'copy' | 'open' | 'notify' | 'sql'; Text: string; Ref?: ObjRef }
export type ChatMessage = { Role: string; Content: string; At?: string; blocks?: { sql: string; readOnly: boolean }[] } // blocks: sent by GET only
export type Chat = { ID: string; Title: string; Created?: string; Updated?: string; Messages: ChatMessage[] }
export type ChatSummary = { ID: string; Title: string; Updated: string; Count: number }
export type MenuItem = { label: string; action: string; when?: string; ui?: string; why?: string }
export type DiagramTable = { ref: ObjRef; columns: ResultCol[]; fks: { columns: string[]; refSchema: string; refTable: string; refColumns: string[] }[]; cluster: number }
