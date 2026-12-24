import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ApiError, adviceOf, api, download, etags, saveBlob, signOut, type Connection, type Meta, type SessionInfo } from '../utils/api'
import { enterSubmits } from '../utils/forms'
import { Dialog, ask, askMatch, askSecret, closeSession, confirm, notWanted, openSession } from '../components/shell/Dialogs'
import { endClick } from '../components/shell/Layer'
import { RecentDialog } from '../components/shell/RecentDialog'
import { TabMenu } from '../components/shell/TabMenu'
import { Help, SettingsDialog, viewerCode, workspaceCode } from '../components/parts'
import { useDropped } from '../utils/dropped'
import { openRecentFile, openSqlFile, sqlText } from '../utils/files'
import { useKeymap } from '../hooks/useKeymap'
import { Select } from '../components/shell/Select'
import { Favicon, Mark } from '../components/shell/Mark'
import { LABELS, Logo } from '../components/shell/Logo'
import { ACTIONS } from '../components/shell/ui'
import { choose, unlessChosen } from '../utils/going'
import { modalOpen } from '../utils/keys'
import { dropConnection, forget, lastWorkspaces, markReopened, openSessions, remember, renameConnection, reopenDue } from '../utils/workspaces'
import { ago, recentRank } from '../utils/ago'
import { whyNot } from '../utils/menus'
import { sectionAt } from '../utils/sections'
import { Icon } from '../components/shell/Icon'
import { themed } from '../utils/theme'

// shortcut: the same four presets as config.PasswordCmdPresets, used until GET /api/meta carries passwordCmdPresets
const PRESETS = [
  { name: 'macOS Keychain', command: 'security find-generic-password -s manydb -a <name> -w', note: 'add it with: security add-generic-password -s manydb -a <name> -w' },
  { name: 'Linux secret-tool', command: 'secret-tool lookup service manydb account <name>', note: 'add it with: secret-tool store --label=manydb service manydb account <name>' },
  { name: 'pass', command: 'pass show manydb/<name>', note: 'add it with: pass insert manydb/<name>' },
  { name: '1Password', command: 'op read "op://Private/<name>/password"', note: 'needs the op CLI signed in' },
]

const stripLast = ({ lastConnected: _l, ...c }: Connection): Connection => c // the list's lastConnected is output only
const SORTS = [{ value: 'name', label: 'Name' }, { value: 'tag', label: 'Tag' }, { value: 'driver', label: 'Driver' }, { value: 'recent', label: 'Recent' }]
// badUrl turns the parser's complaint about a pasted URL into what to do; other parse errors keep their own text
const badUrl = (e: unknown, text: string) => {
  const m = e instanceof Error ? e.message : String(e)
  if (/unsupported URL scheme/.test(m)) return "That doesn't look like a database URL. It should start with postgresql://, mysql://, mongodb://, redis://…, or be the path of a SQLite or DuckDB file."
  return text.includes('://') ? `That URL could not be read: ${m}` : `That path could not be opened: ${m}`
}
// colorHex: '' (no colour), a #rgb / #rrggbb code, or a CSS colour name turned into its #rrggbb code (the terminal UI draws hex only); null when it is neither
export function colorHex(v: string): string | null {
  const t = v.trim()
  if (!t || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) return t
  if (!/^[a-z]+$/i.test(t) || /^(transparent|currentcolor|inherit|initial|unset|revert)$/i.test(t)) return null
  const el = document.createElement('i'); el.style.color = t
  if (!el.style.color) return null // the browser did not take it: not a colour name
  document.body.appendChild(el); const m = getComputedStyle(el).color.match(/\d+/g); el.remove()
  return m && m.length >= 3 ? '#' + m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : null
}
// COLORS: the colours the connection picker offers (the terminal UI's own palette); anything else typed before still shows as a custom entry
const COLORS = [['Red', '#f7768e'], ['Orange', '#ff9e64'], ['Amber', '#e0af68'], ['Green', '#9ece6a'], ['Teal', '#73daca'], ['Cyan', '#7dcfff'], ['Blue', '#7aa2f7'], ['Purple', '#bb9af7'], ['Pink', '#f5a3c7'], ['Grey', '#a9b1d6']]
// a new connection starts on this machine, except on the hosted engines, where the host is an account, a name to look up or the provider's own endpoint
const HOSTED = ['snowflake', 'bigquery', 'turso', 'd1', 'athena']
const blank = (driver = 'postgres'): Connection => ({ Name: '', Driver: driver, Host: HOSTED.includes(driver) ? '' : '127.0.0.1', Database: '', SafeMode: '' })

// the safe-mode levels as the safe mode dialog and the terminal name them; a level this list does not know shows as it is written
const SAFE: Record<string, string> = { silent: 'Silent Mode', alert1: 'Alert Mode 1', alert2: 'Alert Mode 2', safe1: 'Safe Mode 1', safe2: 'Safe Mode 2' }
// the page behind the start screen: dots on the window's own background, which a theme can set
const PAGE = 'min-h-full bg-[radial-gradient(var(--rule)_1px,transparent_1px)] bg-[size:22px_22px]'
const COLUMN = 'max-w-[1196px] mx-auto pt-10 px-7 pb-12 max-[760px]:pt-7 max-[760px]:px-4'
// the page heading and its blinking block cursor
const HEADING = "m-0 text-display leading-[1.1] tracking-[-.02em] font-semibold whitespace-nowrap after:content-[''] after:inline-block after:w-[.46em] after:h-[.89em] after:ml-[.18em] after:align-[-.11em] after:bg-accent motion-safe:after:animate-blink"
const ACTION = 'btn-ghost px-2.5 py-[3px]' // a page action: a quiet button as tall as the filled one beside it
const PANEL = 'rounded-[10px] bg-panel border border-rule'
// a form: labels in a fixed column on the left; on a phone each above its field
const FORM = 'grid grid-cols-[128px_minmax(0,1fr)] gap-x-3 gap-y-2 items-center [&>label]:text-ink-2 max-[760px]:grid-cols-1 max-[760px]:gap-y-[3px] max-[760px]:[&>label]:mt-1.5'
const CHECK = 'flex items-center gap-2 min-h-7 text-ink!' // a checkbox with its words: these are the choice, not the field's label

const inGroup = (c: Connection, g: string) => (c.Group ?? '') === g || (c.Group ?? '').startsWith(g + '/')

export function Connections() {
  const qc = useQueryClient()
  const nav = useNavigate()
  const conns = useQuery({ queryKey: ['conns'], queryFn: () => api<Connection[]>('GET', '/connections') })
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity })
  const [edit, setEdit] = useState<{ c: Connection; idx: number } | null>(null)
  const [msg, setMsg] = useState('')
  const [url, setUrl] = useState('')
  const [io, setIo] = useState<'' | 'export' | 'import'>('')
  const [dlg, setDlg] = useState<'' | 'recent' | 'settings' | 'sort' | 'help'>('')
  const urlBox = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState<string | null>(null) // a connection being dragged to another group
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; c: Connection; idx: number } | null>(null) // the ⋯ menu of one connection row
  const [fail, setFail] = useState<{ head: string; advice: string; detail: string; c?: Connection; at?: number } | null>(null) // a connection that did not open: plain words first, the driver's text behind Technical details
  // connections with a workspace open in this browser tab: Connect becomes Resume. The list is this tab's memory, so it
  // is checked against the server once: a session the server no longer has (it restarted) is forgotten, not offered.
  const [open, setOpen] = useState(openSessions)
  useEffect(() => {
    let gone = false
    ;(async () => {
      for (const sid of Object.values(openSessions())) {
        try { await api('GET', `/sessions/${sid}`) } catch (e) { if (e instanceof ApiError && e.status === 404) forget(sid) } // not a 410: the connection was edited, and Resume says so
      }
      if (!gone) setOpen(openSessions())
    })()
    return () => { gone = true }
  }, [])
  const sortQ = useQuery({ queryKey: ['conn-sort'], queryFn: () => api<{ sort: string; default: string }>('GET', '/state/connection-sort'), gcTime: 0 })
  const sortBy = sortQ.data?.sort || sortQ.data?.default || meta.data?.config.general.ConnectionSort || 'name'
  const fileBased = meta.data?.fileBased ?? []

  // the list's version travels back as If-Match: a stale tab gets a 409, reloads, and asks the user to redo the edit
  const [saveErr, setSaveErr] = useState('') // shown in the form; a change made without one (group, delete, duplicate, drag) says it above the list
  const save = useMutation({
    onMutate: () => { setSaveErr(''); setMsg('') },
    mutationFn: (list: Connection[]) => api('PUT', '/connections', list.map(stripLast), undefined, etags['/connections'] ? { 'If-Match': etags['/connections'] } : undefined),
    onSuccess: (_, after) => {
      qc.invalidateQueries({ queryKey: ['conns'] }); setEdit(null)
      // a deleted connection takes its open workspace with it (a renamed one is still there, in its place), and a new one starts empty
      const has = (l: Connection[], c: Connection) => l.some((o) => o.Name === c.Name)
      const renamed = (i: number) => after.length === list.length && !has(list, after[i])
      for (const c of list.filter((c, i) => !has(after, c) && !renamed(i))) {
        const sid = openSessions()[c.Name]
        if (sid) { forget(sid); api('DELETE', `/sessions/${sid}`).catch(() => {}) }
        dropConnection(c.Name)
      }
      if (after.length > list.length) for (const c of after) if (!has(list, c)) dropConnection(c.Name)
      setOpen(openSessions())
    },
    onError: (e) => { if (e instanceof ApiError && e.status === 409) { qc.invalidateQueries({ queryKey: ['conns'] }); setEdit(null); setMsg('The connection list changed elsewhere. It was reloaded: make your change again.') } else if (edit) setSaveErr(e.message); else setMsg(`The change was not saved: ${e.message}`) },
  })
  const connect = useMutation({
    mutationFn: async (name: string) => {
      workspaceCode.get().catch(() => {}) // the page it opens loads meanwhile
      const back = coming.current?.name === name && await coming.current.back.catch((e) => { if (e.message === 'Cancelled' && e !== notWanted) throw e }) // it is being reopened: that one, not a second
      return back || openSession(name, wanted.current)
    },
    onSuccess: (r) => (wanted.current() ? nav({ to: '/s/$sessionId', params: { sessionId: r.id } }) : openSessions()[r.name] === r.id ? undefined : closeSession(r.id)),
    onError: (e, name) => { setMsg(''); setFail(e.message === 'Cancelled' ? null : { head: `Could not connect to ${name}`, advice: adviceOf(e), detail: e.message, c: conns.data?.find((c) => c.Name === name), at: Date.now() }) },
    onSettled: () => { opening.current = false },
  })
  // One connection opens at a time, and nothing above the list comes or goes before it is open or has failed: the second
  // press of a double click would fall on another row. A ref, because that press can come before the page is drawn again.
  const opening = useRef(false)
  const wanted = useRef<() => boolean>(() => true) // the page to come is still the one chosen here (utils/going.ts)
  const connectTo = (name: string) => { if (opening.current) return; opening.current = true; wanted.current = choose(); picked.current.add(name); connect.mutate(name) }

  const list = conns.data ?? []
  // [general] reopen_workspaces: on the first visit of this browser tab, the workspaces that were open last time come back, each on its database.
  // The page goes to the last one only while the user has done nothing else: opened a connection, gone to another page, begun something in a dialog.
  // From then on they come back quietly, as open connections.
  const [reopening, setReopening] = useState('')
  const coming = useRef<{ name: string; back: Promise<SessionInfo> } | null>(null), picked = useRef(new Set<string>())
  const begun = useRef(false); begun.current = !!url.trim()
  useEffect(() => {
    if (!meta.data || !conns.data || !meta.data.config.general.ReopenWorkspaces || !reopenDue()) return
    markReopened()
    const last = Object.entries(lastWorkspaces()).filter(([n]) => conns.data.some((c) => c.Name === n))
    if (!last.length) return
    const still = unlessChosen()
    const reopen = async (name: string, database: string) => {
      const r = await openSession(name, still)
      if (database) await api('POST', `/sessions/${r.id}/database`, { Name: database }).catch((e) => { closeSession(r.id); throw new Error(`it was on ${database}: ${e instanceof Error ? e.message : e}`) }) // not on the default database instead: its tables may have the same names
      if (openSessions()[name]) { closeSession(r.id); throw notWanted } // opened by hand meanwhile
      remember(name, r.id)
      return r
    }
    void (async () => {
      let to = ''
      for (const [name, database] of last) {
        if (picked.current.has(name) || openSessions()[name]) continue
        setReopening(name)
        try { to = (await (coming.current = { name, back: reopen(name, database) }).back).id; setOpen(openSessions()) } catch (e) { if (e !== notWanted) setFail({ head: `Could not reopen ${name}`, advice: adviceOf(e), detail: e instanceof Error ? e.message : String(e), c: conns.data?.find((c) => c.Name === name) }) }
      }
      coming.current = null; setReopening('')
      if (to && still() && !modalOpen() && !begun.current) nav({ to: '/s/$sessionId', params: { sessionId: to } })
    })()
  }, [meta.data, conns.data])
  const viewFile = (f: { name: string; text: string } | null) => { if (!f) return; const still = choose(); viewerCode.get().then((m) => { if (!still()) return; m.addViewerFile(f); nav({ to: '/sql' }) }, () => setMsg('The SQL viewer could not be loaded. Check that manydb is running, then try again, or reload the page.')) }
  // a browser does not tell a page where a dropped file is, so a database cannot be opened by dropping it
  useDropped((f) => { if (/\.sql$/i.test(f.name)) sqlText(f).then((text) => viewFile({ name: f.name, text }), (e) => setMsg(e.message)); else setMsg(`The browser does not say where ${f.name} is. To open a SQLite or DuckDB file, paste its path into the field for a connection URL.`) }, modalOpen)
  useKeymap(meta.data?.keymap, ['open_file', 'open_recent', 'settings', 'help'], (a) => { if (a === 'open_file') openSqlFile().then(viewFile, (e) => setMsg(e.message)); else if (a === 'open_recent') setDlg('recent'); else if (a === 'help') setDlg('help'); else setDlg('settings') })
  // Sort By: the order inside each group; `idx` stays the connection's place in the saved list, which Edit and Delete use
  // tag order is the tag list's, untagged last, like the terminal UI
  const tagRank = (c: Connection) => { const i = (meta.data?.tags ?? []).findIndex((t) => t.name === c.Tag); return String(c.Tag && i >= 0 ? i : 99).padStart(2, '0') }
  const key = (c: Connection) => (sortBy === 'tag' ? tagRank(c) : sortBy === 'driver' ? c.Driver : '')
  const shown = list.map((c, idx) => ({ c, idx })).sort((a, b) => (sortBy === 'recent' ? recentRank(b.c.lastConnected) - recentRank(a.c.lastConnected) : 0) || key(a.c).localeCompare(key(b.c)) || a.c.Name.localeCompare(b.c.Name, undefined, { sensitivity: 'base' }))
  const setSort = (v: string) => api('PUT', '/state/connection-sort', { Sort: v }).then(() => sortQ.refetch(), (e) => setMsg(e.message))
  const renameGroup = async (g: string) => {
    const n = (await ask('Rename group', g))?.trim()
    if (!n || n === g) return
    if (list.some((c) => c.Source && inGroup(c, g))) return setMsg('Some connections in this group come from a connection source file. Edit that file to move them.')
    save.mutate(list.map((c) => (inGroup(c, g) ? { ...c, Group: n + (c.Group ?? '').slice(g.length) } : c)))
  }
  // what deleting connections does to their open workspaces (their unsent changes were asked about on the way to this page)
  const closes = (gone: Connection[]) => {
    const n = gone.filter((c) => open[c.Name]).map((c) => c.Name)
    return n.length ? `${n.length === 1 ? `The open workspace of ${n[0]}` : `The open workspaces of ${n.join(', ')}`} will be closed, with the SQL in the tabs and anything still running there.` : undefined
  }
  const deleteGroup = async (g: string) => {
    const gone = list.filter((c) => inGroup(c, g))
    if (gone.some((c) => c.Source)) return setMsg('Some connections in this group come from a connection source file. Edit that file to remove them.')
    const t = await askMatch(`Type ${g} to delete this group and its ${gone.length} connection${gone.length === 1 ? '' : 's'}`, g, closes(gone))
    if (t === null) return
    if (t !== g) return setMsg('The name did not match; nothing deleted.')
    save.mutate(list.filter((c) => !inGroup(c, g)))
  }
  // Duplicate: a local, editable copy ("name copy", "name copy2" when taken), as the TUI's c
  const duplicate = (c: Connection) => {
    let name = c.Name + ' copy'
    for (let n = 2; list.some((o) => o.Name === name); n++) name = `${c.Name} copy${n}`
    save.mutate([...list, { ...structuredClone(c), Name: name, Source: undefined }])
  }
  // Copy as URL: without the password unless asked for (clipboards are shared and synced), as the TUI's u / U
  const copyUrl = async (c: Connection, withPassword: boolean) => {
    if (withPassword && !(await confirm('Copy the URL with the password to the clipboard? Clipboard managers and synced clipboards keep what is copied.', undefined, 'Copy'))) return
    try {
      const r = await api<{ url: string }>('POST', '/connections/format', { ...c, Password: withPassword ? c.Password : '' })
      try { await navigator.clipboard.writeText(r.url) } catch { return setMsg('Could not copy to the clipboard. Select the text and copy it yourself.') }
      setMsg(`Copied ${c.Name} as URL${withPassword && c.Keychain && !c.Password ? ' without the password: it is in the keychain' : withPassword ? ' with its password' : ' without the password'}.`)
    } catch (e) { setMsg(`Could not copy: ${e instanceof Error ? e.message : e}`) }
  }
  const testConn = async (c: Connection) => {
    setFail(null); setMsg(`Testing ${c.Name}…`)
    const go = (askedPassword?: string) => api<{ serverInfo: string }>('POST', '/connections/test', { ...stripLast(c), Port: c.Port ? Number(c.Port) : undefined, askedPassword })
    try {
      let r
      try { r = await go() } catch (e) {
        if (!(e instanceof ApiError && e.status === 422 && e.body.passwordRequired)) throw e
        const pw = await askSecret(`Password for ${c.Name}`)
        if (pw === null) return setMsg('')
        r = await go(pw)
      }
      setMsg(`Connected to ${c.Name}: ${r.serverInfo}`)
    } catch (e) { setMsg(''); setFail({ head: `Could not connect to ${c.Name}`, advice: adviceOf(e), detail: e instanceof Error ? e.message : String(e), c }) }
  }
  // the connection menu is meta.menus.welcome (labels and order); entries are dispatched by action name, as the terminal does
  const openConn = (c: Connection) => {
    if (!open[c.Name]) return connectTo(c.Name)
    if (opening.current) return
    opening.current = true
    void nav({ to: '/s/$sessionId', params: { sessionId: open[c.Name] } }).finally(() => { opening.current = false })
  }
  const doRow = (a: string, c: Connection, idx: number) => {
    switch (a) {
      case 'connect': return openConn(c)
      case 'edit': return setEdit({ c: structuredClone(c), idx })
      case 'duplicate': return duplicate(c)
      case 'delete_item': return void confirm(`Delete ${c.Name}?`, closes([c]), 'Delete').then((ok) => ok && save.mutate(list.filter((_, i) => i !== idx)))
      case 'test': return void testConn(c)
      case 'copy_url': return void copyUrl(c, false)
      case 'copy_url_password': return void copyUrl(c, true)
      case 'import_url': urlBox.current?.focus(); return void setMsg('Paste a connection URL and press Enter.')
      case 'export_connections': return setIo('export')
      case 'import_connections': return setIo('import')
      case 'sort': return setDlg('sort')
    }
  }
  const rowItems = (c: Connection, idx: number): [string, () => void, string?][] => (meta.data?.menus?.welcome ?? [{ label: 'Connect', action: 'connect' }, { label: 'Edit…', action: 'edit' }, { label: 'Duplicate', action: 'duplicate' }, { label: 'Delete…', action: 'delete_item' }]).map((it) => [it.label, () => doRow(it.action, c, idx),
    c.Source && ['edit', 'delete_item'].includes(it.action) ? 'this connection comes from a connection source file: edit that file' : whyNot(it)])
  // dropping a connection on a group header (or the no-group strip) moves it there; source connections live in their own files
  const moveTo = (name: string, group: string) => {
    const c = list.find((x) => x.Name === name)
    if (!c || (c.Group ?? '') === group) return
    if (c.Source) return setMsg('That connection comes from a connection source file. Edit that file to move it.')
    save.mutate(list.map((x) => (x.Name === name ? { ...x, Group: group || undefined } : x)))
  }
  const tagColor = (c: Connection) => meta.data?.tags?.find((t) => t.name === c.Tag)?.color
  const groups = [...new Set(list.map((c) => c.Group ?? ''))].sort()
  const upsert = (c: Connection, idx: number) => save.mutate(idx < 0 ? [...list, c] : list.map((x, i) => (i === idx ? c : x)), {
    onSuccess: () => { if (idx >= 0 && list[idx].Name !== c.Name) { renameConnection(list[idx].Name, c.Name); setOpen(openSessions()) } }, // what the server keeps per name it moves itself
  })
  // Paste a URL on the start page: the server parses it and the form opens filled in.
  const fromUrl = async () => {
    if (!url.trim()) return
    try { setEdit({ c: { ...blank(), ...(await api<Connection>('POST', '/connections/parse', { url })) }, idx: -1 }); setUrl(''); setMsg('') } catch (e) { setMsg(badUrl(e, url)) }
  }

  if (conns.error) return <div className={PAGE}><div className={COLUMN}><header className="flex flex-wrap items-center gap-3"><Mark size={38} /><h1 className={HEADING}>manydb</h1></header><p className="mt-2.5 mb-0 ml-[50px] max-w-[60ch] text-body text-del wrap-anywhere max-[760px]:ml-0">{conns.error.message}</p><footer className="mt-4 ml-[50px] text-ink-2 text-body max-[760px]:ml-0">Open the URL printed by <code>manydb --frontend</code>. It carries the access token.</footer></div></div>
  return (
    <div className={PAGE}><div className={COLUMN}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2.5"><Favicon /><Mark size={38} /><h1 className={`flex-auto ${HEADING}`}>Connections</h1><div className="flex flex-wrap items-center gap-1 max-[760px]:-ml-2.5"><button className={ACTION} onClick={() => openSqlFile().then(viewFile, (e) => setMsg(e.message))} title="Read a .sql file without connecting">Open file…</button><button className={ACTION} onClick={() => setDlg('settings')}>Settings</button>{(meta.data?.login || meta.data?.secure) && <button className={ACTION} onClick={() => signOut()} title="Forget the access token in this browser tab">Log out</button>}<button className={ACTION} onClick={() => setIo('import')}>Import…</button><button className={ACTION} onClick={() => setIo('export')} disabled={!list.length}>Export…</button><button className="btn-primary ml-2 max-[760px]:ml-2.5" onClick={() => setEdit({ c: blank(), idx: -1 })}>Add connection</button></div></header>
      <p className="mt-2.5 mb-0 ml-[50px] max-w-[60ch] text-body leading-relaxed text-pretty text-ink-2 max-[760px]:ml-0">Pick a database to browse and edit. Each connection's safe mode decides what needs a confirmation or a password before it is sent.</p>
      <p className="sr-only" role="status">{connect.isPending ? `Connecting to ${connect.variables}…` : reopening && `Reopening ${reopening}…`}</p>
      {msg && <p className={`mt-5 mb-0 wrap-anywhere ${/^(Copied|Connected|Testing|Paste)/.test(msg) ? 'text-ink-2' : 'text-del'}`} role={/^(Copied|Connected|Testing|Paste)/.test(msg) ? 'status' : 'alert'}>{msg}</p>}
      {fail && (
        <div key={fail.at} className="mt-5 max-w-[72ch] rounded-[10px] bg-panel border border-del/50 px-3.5 py-2.5 motion-safe:animate-rise" role="alert">
          <div className="flex items-start gap-3"><div className="flex-1 min-w-0"><div className="text-del font-semibold">{fail.head}</div><div className="text-ink-2 mt-0.5 whitespace-pre-wrap wrap-anywhere">{fail.advice || fail.detail}</div></div>
            <button className="btn-ghost btn-icon -mr-1.5 -mt-0.5" aria-label="Dismiss" onClick={() => setFail(null)}><Icon n="x" /></button></div>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {fail.c && !fail.c.Source && <button onClick={() => { const c = fail.c!; setFail(null); setEdit({ c, idx: list.findIndex((o) => o.Name === c.Name) }) }}>Edit connection…</button>}
            {fail.c && <button className={ACTION} disabled={connect.isPending} onClick={() => connectTo(fail.c!.Name)}>{connect.isPending && connect.variables === fail.c.Name ? 'Connecting…' : 'Try again'}</button>}
            {fail.advice && <details className="min-w-0 text-small open:basis-full"><summary className="cursor-pointer text-ink-2 hover:text-ink select-none">Technical details</summary><pre className="m-0 mt-1.5 whitespace-pre-wrap wrap-anywhere text-ink-2 max-h-[30vh] overflow-auto overscroll-contain">{fail.detail}</pre></details>}
          </div>
        </div>
      )}
      {/* two columns; below about 900px the panel for a new connection goes under the saved ones */}
      <div className="flex flex-wrap items-start gap-7 mt-[30px]">
        <div className="flex-[999_1_520px] min-w-0">
          {conns.isLoading && <p className="m-0 text-ink-2">Loading connections…</p>}
          {list.length === 0 && !conns.isLoading && <p className={`m-0 px-5 py-6 text-title text-ink-2 text-pretty ${PANEL}`}>No connections yet. Paste a URL, or pick an engine.</p>}
          {list.length > 1 && <div className="flex items-center gap-2 mx-0.5 mb-2 text-ink-2"><span className="flex-1"><b className="font-semibold text-ink">{list.length}</b> connections</span><label className="flex items-center gap-2">Sort by<Select look="bar" className="py-px" aria-label="Sort by" value={sortBy} onChange={setSort} options={SORTS} /></label></div>}
          {groups.map((g) => (
            <div key={g} className="mt-[26px] first:mt-0 [&:nth-child(2)]:mt-0">
              {!g && drag && <div className="mb-2 px-3 py-2 rounded-md text-ink-2 border border-dashed border-accent" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); moveTo(drag, ''); setDrag(null) }}>Drop here to take it out of its group</div>}
              {g && <div className={`flex items-center gap-1 min-h-6 mx-0.5 mb-2 rounded-sm ${drag ? 'outline outline-1 outline-offset-2 outline-accent/60' : ''}`} onDragOver={(e) => { if (drag) e.preventDefault() }} onDrop={(e) => { if (drag) { e.preventDefault(); moveTo(drag, g); setDrag(null) } }}><span className="flex-1 min-w-0 truncate font-semibold" title={g}>{g}<span className="ml-2 font-normal tabular-nums text-ink-2">{list.filter((c) => (c.Group ?? '') === g).length}</span></span>
                <button className="btn-ghost px-2" onClick={() => renameGroup(g)}>Rename</button><button className="btn-ghost btn-danger px-2" onClick={() => deleteGroup(g)}>Delete</button></div>}
              <div className={PANEL} role="list" aria-label={g ? `Connections in ${g}` : 'Connections'}>
                {shown.map(({ c, idx }) => {
                  if ((c.Group ?? '') !== g) return null
                  const where = fileBased.includes(c.Driver) ? c.Database : `${c.Host}${c.Port ? ':' + c.Port : ''}${c.Database ? '/' + c.Database : ''}`
                  return (
                    <div className="flex items-center gap-3 min-h-[60px] py-2.5 pl-2.5 pr-3 border-t border-rule first:border-t-0 first:rounded-t-[9px] last:rounded-b-[9px] cursor-pointer hover:bg-hover focus-visible:-outline-offset-2 max-[760px]:flex-wrap max-[760px]:gap-y-1.5" key={c.Name} role="listitem" aria-label={`${c.Name}, ${LABELS[c.Driver] ?? c.Driver}${open[c.Name] ? ', open' : ''}`} aria-description={open[c.Name] ? 'Enter resumes it' : 'Enter connects'} style={{ '--c': themed(c.Color || tagColor(c)) } as CSSProperties} tabIndex={0} aria-busy={connect.isPending ? connect.variables === c.Name : reopening === c.Name} draggable={!c.Source} onDragStart={() => setDrag(c.Name)} onDragEnd={() => setDrag(null)}
                      onClick={(e) => { if (e.detail > 1 || (e.target as HTMLElement).closest('button')) return; endClick(); openConn(c) }} // detail 2: the second press of a double click, by now perhaps on another row
                      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter') openConn(c); else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setRowMenu({ x: r.left + 40, y: r.bottom, c, idx }) } }}
                      onContextMenu={(e) => { e.preventDefault(); setRowMenu({ x: e.clientX, y: e.clientY, c, idx }) }}>
                      <div className="w-1 h-[34px] flex-none rounded-[2px] bg-[var(--c,var(--rule-2))]" aria-hidden />
                      <Logo driver={c.Driver} size={20} />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-title leading-[1.3] font-semibold wrap-anywhere">{c.Name}</span>
                          {open[c.Name] && <span className="chip border-new text-new" title="A workspace for this connection is open in this browser tab">● open</span>}
                          {c.Tag && <span className="chip">{c.Tag}</span>}
                          {c.ReadOnly && <span className="chip" title="Every statement that changes data is refused">read only</span>}
                          {c.SafeMode && <span className="chip" title="Safe mode decides what needs a confirmation or a password before it is sent">{SAFE[c.SafeMode] ?? c.SafeMode}</span>}
                          {c.Source && <span className="chip" title={`From the connection source ${c.Source}. Edit that file to change it.`}>source</span>}</div>
                        <div className="mt-[3px] font-mono text-small text-ink-2 truncate" title={where}><span className="mr-2 font-medium text-ink">{LABELS[c.Driver] ?? c.Driver}</span>{where}</div></div>
                      {/* on a phone these have a line of their own, under the name */}
                      <div className="flex items-center gap-2.5 max-[760px]:basis-full max-[760px]:pl-12">
                        {c.lastConnected && <span className="mr-1 text-small text-ink-3 whitespace-nowrap max-[760px]:mr-auto" title={new Date(c.lastConnected).toLocaleString()}>connected {ago(c.lastConnected)}</span>}
                        <button className="btn-ghost btn-icon max-[760px]:ml-auto" aria-label={`More actions for ${c.Name}`} aria-haspopup="menu" title="Connect, edit, duplicate, copy as URL, test, delete" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setRowMenu({ x: r.left, y: r.bottom + 2, c, idx }) }}><Icon n="more" /></button>
                        <button className="min-w-[8.5em]" aria-label={connect.isPending && connect.variables === c.Name ? `Connecting to ${c.Name}…` : open[c.Name] ? `Resume ${c.Name}` : reopening === c.Name ? `Reopening ${c.Name}…` : `Connect to ${c.Name}`} disabled={connect.isPending} onClick={(e) => { if (e.detail < 2) { endClick(); openConn(c) } }}>{connect.isPending && connect.variables === c.Name ? 'Connecting…' : open[c.Name] ? 'Resume' : reopening === c.Name ? 'Reopening…' : 'Connect'}</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <section className="flex-[1_1_320px] min-w-0 rounded-xl bg-panel border border-rule p-4" aria-labelledby="new-conn">
          <div className="flex items-baseline gap-2 mb-3"><h2 id="new-conn" className="m-0 text-body">New connection</h2>{!!meta.data?.drivers.length && <span className="text-small text-ink-2">{meta.data.drivers.length} engines</span>}</div>
          <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); fromUrl() }}>
            {/* the well is a label: a press on the prompt puts the cursor in the field, and the ring is the well's */}
            <label className="flex-1 min-w-0 flex items-center gap-2 h-[34px] px-2.5 rounded-md bg-canvas border border-rule-2 cursor-text focus-within:border-ink focus-within:outline-[3px] focus-within:outline-ink/22"><span className="font-mono font-semibold text-accent-ink" aria-hidden>&gt;</span>
              <input ref={urlBox} className="flex-1 min-w-0 bg-transparent border-0 p-0 focus-visible:outline-0" aria-label="Connection URL" aria-describedby="url-hint" placeholder="Paste a connection URL" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} /></label>
            <button className="h-[34px]" type="submit" disabled={!url.trim()}>Continue</button>
          </form>
          <p id="url-hint" className="mt-1.5 mb-0 text-small text-ink-2">Or the path of a SQLite or DuckDB file.</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(132px,100%),1fr))] gap-x-2 gap-y-0.5 mt-3.5 -mx-1" aria-label="Supported engines">
            {(meta.data?.drivers ?? []).map((d) => <button key={d} className="flex items-center gap-[9px] min-w-0 px-2 py-1 bg-transparent text-left hover:bg-soft" title={`New ${LABELS[d] ?? d} connection`} onClick={() => setEdit({ c: blank(d), idx: -1 })}><Logo driver={d} size={14} /><span className="truncate">{LABELS[d] ?? d}</span></button>)}
          </div>
        </section>
      </div>
      {rowMenu && <TabMenu x={rowMenu.x} y={rowMenu.y} label={rowMenu.c.Name} onClose={() => setRowMenu(null)} items={rowItems(rowMenu.c, rowMenu.idx)} />}
      {dlg === 'sort' && <Dialog title="Sort connections by" onClose={() => setDlg('')}><div className="flex flex-col gap-0.5">{SORTS.map((o) => <button key={o.value} autoFocus={o.value === sortBy} className={`menu-item ${o.value === sortBy ? 'btn-on' : ''}`} aria-pressed={o.value === sortBy} onClick={() => { setSort(o.value); setDlg('') }}>{o.label}</button>)}</div></Dialog>}
      {dlg === 'settings' && <SettingsDialog onClose={() => setDlg('')} notify={setMsg} />}
      {dlg === 'help' && meta.data && <Help km={meta.data.keymap} onClose={() => setDlg('')} />}
      {dlg === 'recent' && <RecentDialog onClose={() => setDlg('')} onPick={(e) => openRecentFile(e).then(viewFile, (e) => setMsg(e.message))} />}
      {io === 'export' && <ExportConnsDialog list={list} groups={groups.filter(Boolean)} onClose={() => setIo('')} />}
      {io === 'import' && <ImportConnsDialog onClose={() => setIo('')} onDone={() => qc.invalidateQueries({ queryKey: ['conns'] })} />}
      {edit && meta.data && <ConnForm meta={meta.data} init={edit.c} isNew={edit.idx < 0} error={saveErr || undefined} onClose={() => { setSaveErr(''); setEdit(null) }} onSave={(c) => upsert(c, edit.idx)} />}
    </div></div>
  )
}

// What a connection's fields mean on engines where they are not a host, a login and a database. Only the words
// change: the fields are the same ones the config file has. `note` says how the engine is reached or signed in to.
type EngineForm = { host?: [string, string]; database?: [string, string]; password?: [string, string]; key?: [string, string]; options?: string; note?: string; noUser?: boolean; noPort?: boolean; noDatabase?: boolean }
const ENGINE: Record<string, EngineForm> = {
  sqlite: { database: ['File path', '~/data/app.db'] },
  duckdb: { database: ['File path', '~/data/analytics.duckdb'], note: 'DuckDB files are opened with the duckdb command-line tool, which has to be installed (brew install duckdb).' },
  mssql: { options: 'instance=SQLEXPRESS (a named instance)' },
  oracle: { database: ['Service name', 'FREEPDB1'], options: 'sid=XE (connect by SID instead of a service name)' },
  snowflake: {
    host: ['Account', 'myorg-myaccount'], password: ['Access token', 'a programmatic access token or OAuth token'], key: ['Private key file', '~/.snowflake/rsa_key.p8 (key-pair sign-in, with User)'],
    options: 'warehouse=COMPUTE_WH ;; role=ANALYST ;; schema=PUBLIC', noPort: true,
    note: 'Snowflake is reached over its SQL API, which takes no password: sign in with an access token, or with a user and a private key file.',
  },
  bigquery: {
    host: ['Endpoint', "empty for Google's; host:port for an emulator"], database: ['Project', 'my-project'], password: ['Access token', 'empty to use a credentials file'],
    options: 'dataset=analytics ;; location=EU ;; credentials=~/keys/reader.json', noUser: true,
    note: "With no token, BigQuery signs in with options.credentials, then GOOGLE_APPLICATION_CREDENTIALS, then gcloud's application-default login. Every statement is a billed query job.",
  },
  libsql: {
    password: ['Auth token', 'empty when the server asks for none'], database: ['Database', 'a name to show; the server has one database'], noUser: true,
    note: 'A server on another machine is reached over https, because the token travels with every request. Set the SSL mode to disable for plain http.',
  },
  turso: {
    host: ['Host', 'name-org.turso.io'], password: ['Database token', 'from turso db tokens create'], noUser: true, noPort: true,
    note: 'The host is the one in the URL that turso db show prints. A token made with --read-only cannot change anything.',
  },
  d1: {
    host: ['Account ID', '32 characters, from the Cloudflare dashboard'], database: ['Database', 'its name or its id'], password: ['API token', 'a token with the D1 permission'], noUser: true, noPort: true,
    note: 'D1 is reached over the Cloudflare API with an API token that has D1 Read, or D1 Edit to change data.',
  },
  athena: {
    host: ['Endpoint', "empty for the region's own"], database: ['Database', 'default'], password: ['Secret access key', 'empty: the AWS environment or profile'],
    options: 'region=eu-west-1 ;; output_location=s3://my-bucket/', noPort: true,
    note: 'User is the access key ID. For temporary keys, write the secret as secret:session-token. The options are region, workgroup, output_location and catalog; without an output_location the workgroup needs one. Athena bills every query by the data it reads, and browsing a table is a query.',
  },
  elasticsearch: {
    password: ['Password or API key', 'without a user this is an API key'], noDatabase: true,
    note: 'Elasticsearch and OpenSearch. With a user this is a login; without one the password is sent as an API key.',
  },
  influxdb: {
    database: ['Database', 'telegraf'], password: ['Password or token', 'without a user this is a token'], options: 'version=3 (empty: the server says)',
    note: 'InfluxDB 1.x and 2.x are queried with InfluxQL, InfluxDB 3 with SQL.',
  },
}

function ConnForm({ meta, init, isNew, error, onSave, onClose }: { meta: Meta; init: Connection; isNew: boolean; error?: string; onSave: (c: Connection) => void; onClose: () => void }) {
  const [c, setC] = useState<Connection>(init)
  const [test, setTest] = useState(''), [testDetail, setTestDetail] = useState('') // what to check, and the driver's text
  const [url, setUrl] = useState('')
  const [urlErr, setUrlErr] = useState('')
  const [showUrl, setShowUrl] = useState(false)
  const dirty = useRef(false) // the URL box holds unparsed typing; don't overwrite it
  // Keep the URL in step with the fields (debounced); the server formats it so it matches the terminal UI.
  useEffect(() => {
    if (dirty.current) return
    const t = setTimeout(() => {
      api<{ url: string }>('POST', '/connections/format', { ...c, Port: c.Port ? Number(c.Port) : undefined }).then((r) => { if (!dirty.current) setUrl(r.url) }, () => {})
    }, 300)
    return () => clearTimeout(t)
  }, [c])
  // returns the connection with the URL applied, or undefined when the URL does not parse
  // one parse per URL text: Save during a blur parse waits for it, and gets its result until the merged fields have rendered
  const inflight = useRef<{ text: string; p: Promise<Connection | undefined> } | null>(null)
  useEffect(() => { inflight.current = null }, [c])
  const parseUrl = (text = url): Promise<Connection | undefined> => {
    if (inflight.current?.text === text) return inflight.current.p
    const p = parseNow(text)
    inflight.current = { text, p }
    return p
  }
  const parseNow = async (text: string): Promise<Connection | undefined> => {
    if (!dirty.current) return c
    if (!text.trim()) { dirty.current = false; return c }
    try {
      const p = await api<Connection>('POST', '/connections/parse', { url: text })
      dirty.current = false
      setOptText(Object.entries(p.Options ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(' ;; '))
      setUrlErr('')
      const merge = (x: Connection): Connection => ({ ...x, Driver: p.Driver, Host: p.Host, Port: p.Port, User: p.User, Password: p.Password, Database: p.Database, SSLMode: p.SSLMode, Options: p.Options, SSH: p.SSH ?? x.SSH,
        Name: x.Name || p.Name, Tag: p.Tag || x.Tag, Color: p.Color || x.Color })
      setC(merge)
      return merge(c)
    } catch (e) { inflight.current = null; setUrlErr(badUrl(e, text)) } // a failed parse can be retried
  }
  const pasteUrl = async () => { // the URL box is masked, so a pasted URL comes in through a prompt and replaces it whole
    const u = (await ask('Paste a connection URL'))?.trim(); if (!u) return
    dirty.current = true; setUrl(u); parseUrl(u)
  }
  const presets = meta.passwordCmdPresets?.length ? meta.passwordCmdPresets : PRESETS
  const set = <K extends keyof Connection>(k: K, v: Connection[K]) => setC((x) => ({ ...x, [k]: v }))
  const file = (meta.fileBased ?? []).includes(c.Driver)
  // options and bootstrap are edited as text separated by ' ;; ', like the TUI form
  const [optText, setOptText] = useState(() => Object.entries(init.Options ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(' ;; '))
  const [bootText, setBootText] = useState(() => (init.Bootstrap ?? []).join(' ;; '))
  const parts = (t: string) => t.split(';;').map((x) => x.trim()).filter(Boolean)
  const optsOf = (t: string) => Object.fromEntries(parts(t).map((o) => { const i = o.indexOf('='); return i < 0 ? [o, ''] : [o.slice(0, i).trim(), o.slice(i + 1).trim()] }))
  const clean = (x = c): Connection => ({ ...x, Port: x.Port ? Number(x.Port) : undefined, SSH: x.SSH?.Host ? x.SSH : null, Mask: x.Mask?.map((m) => m.trim()).filter(Boolean), Color: colorHex(x.Color ?? '') ?? x.Color })
  const colorBad = colorHex(c.Color ?? '') === null
  const [customColor, setCustomColor] = useState(false) // 'Custom…' picked: the code or name can be typed
  const picked = (c.Color ?? '').trim().toLowerCase(), isPreset = !picked || COLORS.some(([, h]) => h === picked)
  const why = !c.Name?.trim() ? 'A name is required.' : colorBad ? 'Use a colour name like teal or a code like #7aa2f7.' : ''
  const save = async () => { const m = await parseUrl(); if (m) onSave(clean(m)) }
  // closing a form that differs from what it opened with asks first (Escape, the backdrop, ✕ and Cancel all come here)
  const close = async () => { if ((dirty.current || JSON.stringify(c) !== JSON.stringify(init)) && !(await confirm('Discard the changes to this connection?', undefined, 'Discard'))) return; onClose() }
  const uid = useId()
  const showSSL = !!c.SSLMode && c.SSLMode !== 'disable'
  const field = (label: string, k: keyof Connection, type = 'text', placeholder?: string) => (
    <>
      <label htmlFor={uid + k}>{label}</label>
      <input id={uid + k} type={type} placeholder={placeholder} value={(c[k] as string | number | undefined) ?? ''} onChange={(e) => set(k, (type === 'number' ? Number(e.target.value) : e.target.value) as never)} />
    </>
  )
  const eng = ENGINE[c.Driver] ?? {}
  // the groups of the form, listed beside it. A file has no sign-in, so that group and its entry are not there
  const sections = ['Where', ...(file ? [] : ['Sign-in']), 'Network', 'Organise', 'Safety']
  const groupsBox = useRef<HTMLDivElement>(null)
  const [here, setHere] = useState('Where')
  const landed = useRef(-1) // where a pick in the list scrolled to: that entry stays the current one, also when its group is too near the end to reach the top
  const goTo = (n: string) => {
    const el = groupsBox.current, page = el?.closest('[data-dialog-body]')
    el?.children[sections.indexOf(n)]?.scrollIntoView({ block: 'start' })
    landed.current = page?.scrollTop ?? -1; setHere(n)
  }
  useEffect(() => { // the dialog's body is what scrolls
    const el = groupsBox.current, page = el?.closest('[data-dialog-body]')
    if (!el || !page) return
    const on = () => {
      if (page.scrollTop === landed.current) return
      landed.current = -1
      const top = page.getBoundingClientRect().top - page.scrollTop, l = [...el.children] as HTMLElement[]
      setHere(l[sectionAt(l.map((g) => g.getBoundingClientRect().top - top), page.scrollTop, page.clientHeight, page.scrollHeight)]?.dataset.group ?? 'Where')
    }
    page.addEventListener('scroll', on, { passive: true })
    return () => page.removeEventListener('scroll', on)
  }, [])
  const group = (name: string, fields: ReactNode) => (
    <div key={name} data-group={name} role="group" aria-labelledby={uid + 'g' + name} className="scroll-mt-1">
      <h3 id={uid + 'g' + name} className="m-0 mb-2 text-body font-semibold">{name}</h3>
      <div className={FORM}>{fields}</div>
    </div>
  )
  const port = meta.defaultPorts?.[c.Driver]
  return (
    <Dialog title={isNew || !init.Name ? 'New connection' : `Edit ${init.Name}`} onClose={close} wide="mid">
      <div className="flex items-stretch gap-5" onKeyDown={(e) => { if (!e.repeat && (e.target as HTMLInputElement).type !== 'search') enterSubmits(e, () => { if (why) setTest(''); else save() }) }}>{/* what is missing stands where the result of a test does; the search field is the filter of a Select */}
        <div className="w-[138px] flex-none -ml-2 pr-2 border-r border-rule max-[760px]:hidden"><nav className="sticky top-0 flex flex-col gap-px" aria-label="Sections">{sections.map((n) => <button key={n} type="button" className={`btn-still px-2 text-left ${here === n ? 'bg-tint hover:bg-tint' : 'bg-transparent text-ink-2 hover:text-ink hover:bg-hover'}`} aria-current={here === n || undefined} onClick={() => goTo(n)}>{n}</button>)}</nav></div>
        {/* the scroll margin: a field reached with Tab comes to rest above the button row, not under it */}
        <div ref={groupsBox} className="flex-1 min-w-0 flex flex-col gap-6 pt-1 pb-3 [&_:is(input,button)]:scroll-mb-18">
          {group('Where', <>
            <label htmlFor={uid + 'url'}>Connection URL</label>
            <div className="flex gap-1.5">
              {/* masked because it carries the password: a click selects all of it, so typing or pasting replaces the URL instead of landing inside it */}
              <input id={uid + 'url'} className="flex-1 min-w-0" type={showUrl ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder="postgresql://user:password@host:5432/database" value={url}
                onFocus={(e) => e.target.select()} onMouseUp={(e) => e.preventDefault()}
                onChange={(e) => { dirty.current = true; setUrl(e.target.value) }} onBlur={() => { parseUrl() }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); parseUrl() } }} />
              <button type="button" onClick={pasteUrl} title="Fill the form from a connection URL">Paste URL…</button>
              <button type="button" onClick={() => setShowUrl(!showUrl)}>{showUrl ? 'Hide' : 'Show'}</button>
            </div>
            {urlErr && <p className="m-0 text-del col-start-2 max-[760px]:col-start-1">{urlErr}</p>}
            {field('Name', 'Name')}
            <label>Driver</label>
            <Select look="choice" className="w-full" aria-label="Driver" value={c.Driver} onChange={(v) => set('Driver', v)} options={meta.drivers.map((d) => ({ value: d, label: LABELS[d] ?? d }))} />
            {eng.note && <p className="m-0 text-small text-ink-2 text-pretty col-start-2 max-[760px]:col-start-1">{eng.note}</p>}
            {file ? field(eng.database?.[0] ?? 'File path', 'Database', 'text', eng.database?.[1]) : <>
              {eng.noPort ? field(eng.host?.[0] ?? 'Host', 'Host', 'text', eng.host?.[1]) : <>
                <label htmlFor={uid + 'Host'}>{eng.host?.[0] ?? 'Host'}</label>
                <div className="flex items-center gap-2 [&>label]:text-ink-2 max-[760px]:flex-wrap"><input id={uid + 'Host'} className="flex-1 min-w-0 max-[760px]:basis-full" placeholder={eng.host?.[1]} value={c.Host ?? ''} onChange={(e) => set('Host', e.target.value)} />
                  <label className="ml-1 max-[760px]:ml-0" htmlFor={uid + 'Port'}>Port</label><input id={uid + 'Port'} className="w-[132px] max-[760px]:flex-1" type="number" placeholder={port ? `${port} (default)` : undefined} value={c.Port ?? ''} onChange={(e) => set('Port', Number(e.target.value))} /></div>
              </>}
              {!eng.noDatabase && field(eng.database?.[0] ?? 'Database', 'Database', 'text', eng.database?.[1])}
            </>}
            <label htmlFor={uid + 'opts'}>Options</label><input id={uid + 'opts'} aria-label="Options" placeholder={eng.options ?? 'key=value ;; key=value (driver extras)'} value={optText} onChange={(e) => { setOptText(e.target.value); set('Options', optsOf(e.target.value)) }} />
          </>)}
          {!file && group('Sign-in', <>
            {!eng.noUser && field('User', 'User')}
            <label htmlFor={uid + 'pw'}>{eng.password?.[0] ?? 'Password'}</label>
            <div className="flex items-center gap-3"><input id={uid + 'pw'} className="flex-1 min-w-0" type="password" autoComplete="new-password" aria-label={eng.password?.[0] ?? 'Password'} placeholder={init.Keychain && c.Keychain ? 'in the keychain; type to replace it' : eng.password?.[1]} disabled={c.Password === 'ask'} value={c.Password === 'ask' ? '' : c.Password ?? ''} onChange={(e) => set('Password', e.target.value)} />
              <label className="flex items-center gap-[7px] whitespace-nowrap"><input type="checkbox" checked={c.Password === 'ask'} onChange={(e) => set('Password', e.target.checked ? 'ask' : '')} />Ask every time</label></div>
            <label>Keychain</label>
            <label className={CHECK}><input type="checkbox" checked={!!c.Keychain} onChange={(e) => set('Keychain', e.target.checked ? init.Keychain || 'new' : '')} />Save passwords in the system keychain of the computer running manydb</label>
            <label htmlFor={uid + 'pwcmd'}>Password command</label>
            <div className="min-w-0">
              <div className="flex gap-2">
                <input id={uid + 'pwcmd'} className="flex-1 min-w-0" aria-label="Password command" value={c.PasswordCmd ?? ''} placeholder="a command that prints the password" onChange={(e) => set('PasswordCmd', e.target.value)} />
                {/* the secret stores nobody should have to type a command for; <name> becomes this connection's name */}
                <Select look="choice" className="w-[132px]" aria-label="Password command presets" value="" onChange={(v) => { const p = presets.find((x) => x.name === v); if (p) set('PasswordCmd', p.command.split('<name>').join(c.Name || 'name')) }} options={[{ value: '', label: 'Presets…' }, ...presets.map((p) => p.name)]} />
              </div>
              {presets.find((p) => c.PasswordCmd && c.PasswordCmd === p.command.split('<name>').join(c.Name || 'name'))?.note && <div className="mt-1 text-small text-ink-2 wrap-anywhere">{presets.find((p) => c.PasswordCmd === p.command.split('<name>').join(c.Name || 'name'))!.note.split('<name>').join(c.Name || 'name')}</div>}
            </div>
            {eng.key && field(eng.key[0], 'SSLKey', 'text', eng.key[1])}
            {['postgres', 'mysql', 'mariadb'].includes(c.Driver) && <><label>AWS IAM auth</label><label className={CHECK}><input type="checkbox" checked={!!c.IAMAuth} onChange={(e) => set('IAMAuth', e.target.checked)} />Use an RDS IAM token instead of the password</label></>}
          </>)}
          {group('Network', <>
            {!file && <>
              <label>SSL mode</label>
              <Select look="choice" className="w-full" aria-label="SSL mode" value={c.SSLMode ?? ''} onChange={(v) => set('SSLMode', v)} options={[{ value: '', label: 'default' }, ...meta.sslModes]} />
              {showSSL && <>{field('CA cert', 'SSLCA')}{field('Client cert', 'SSLCert')}{!eng.key && field('Client key', 'SSLKey')}</>}
              {field('SOCKS5 proxy', 'SocksProxy')}
              <label htmlFor={uid + 'ssh'}>SSH tunnel host</label>
              <input id={uid + 'ssh'} value={c.SSH?.Host ?? ''} onChange={(e) => set('SSH', { Port: 22, User: '', Key: '', Password: '', ...c.SSH, Host: e.target.value })} />
              {c.SSH?.Host && <>
                <label htmlFor={uid + 'ssh-user'}>SSH user</label><input id={uid + 'ssh-user'} value={c.SSH.User} onChange={(e) => set('SSH', { ...c.SSH!, User: e.target.value })} />
                <label htmlFor={uid + 'ssh-port'}>SSH port</label><input id={uid + 'ssh-port'} type="number" value={c.SSH.Port || ''} placeholder="22" onChange={(e) => set('SSH', { ...c.SSH!, Port: Number(e.target.value) })} />
                <label htmlFor={uid + 'ssh-key'}>SSH key file</label><input id={uid + 'ssh-key'} value={c.SSH.Key} placeholder="empty = password or agent" onChange={(e) => set('SSH', { ...c.SSH!, Key: e.target.value })} />
                <label htmlFor={uid + 'ssh-pw'}>SSH password</label><input id={uid + 'ssh-pw'} type="password" autoComplete="new-password" value={c.SSH.Password} onChange={(e) => set('SSH', { ...c.SSH!, Password: e.target.value })} />
              </>}
            </>}
            <label htmlFor={uid + 'enc'}>Encoding</label><input id={uid + 'enc'} className="w-full" aria-label="Encoding" placeholder="server default" value={c.Encoding ?? ''} onChange={(e) => set('Encoding', e.target.value)} />
            <label htmlFor={uid + 'boot'}>Bootstrap SQL</label><input id={uid + 'boot'} aria-label="Bootstrap SQL" placeholder="statements run on every new connection, separated by ;;" value={bootText} onChange={(e) => { setBootText(e.target.value); set('Bootstrap', parts(e.target.value)) }} />
          </>)}
          {group('Organise', <>
            {field('Group', 'Group')}
            <label>Tag</label>
            <Select look="choice" className="w-full" aria-label="Tag" value={c.Tag ?? ''} onChange={(v) => set('Tag', v)} options={[{ value: '', label: 'none' }, ...(meta.tags ?? []).map((t) => t.name), ...(c.Tag && !meta.tags?.some((t) => t.name === c.Tag) ? [c.Tag] : [])]} />
            <label htmlFor={uid + 'Color'}>Color</label>
            <div className="flex items-center gap-2">
              <span className="w-[18px] h-[18px] flex-none rounded-sm border border-rule-2" style={{ background: themed(colorHex(c.Color ?? '') || undefined) || 'transparent' }} aria-hidden />
              <Select id={uid + 'Color'} look="choice" className="flex-1" aria-label="Color" value={customColor ? '__custom' : isPreset ? picked : (c.Color as string)}
                onChange={(v) => { if (v === '__custom') { setCustomColor(true); return } setCustomColor(false); set('Color', v) }}
                options={[{ value: '', label: 'none' }, ...COLORS.map(([label, value]) => ({ value, label })), ...(isPreset ? [] : [{ value: c.Color as string, label: `Custom ${c.Color}` }]), { value: '__custom', label: 'Custom…' }]} />
              {customColor && <input aria-label="Color code or name" className="w-40" placeholder="#7aa2f7 or teal" autoFocus value={c.Color ?? ''} onChange={(e) => set('Color', e.target.value)} />}
            </div>
            {colorBad && <p className="m-0 text-del col-start-2 max-[760px]:col-start-1" role="alert">Use a colour name like teal or a code like #7aa2f7.</p>}
          </>)}
          {group('Safety', <>
            <label>Read only</label>
            <label className={CHECK}><input type="checkbox" checked={!!c.ReadOnly} onChange={(e) => set('ReadOnly', e.target.checked)} />Refuse every statement that changes data</label>
            <label htmlFor="conn-mask">Mask columns</label>
            <input id="conn-mask" value={(c.Mask ?? []).join(', ')} placeholder="email, users.token, *.secret_*" title="Values of these columns are hidden in everything read over this connection: column, table.column or schema.table.column, with * and ?"
              onChange={(e) => set('Mask', e.target.value.split(',').map((m) => m.trimStart()).filter((m, i, a) => m.trim() !== '' || i === a.length - 1))}
              onBlur={() => { // tidied only when there is something to tidy, and once the focus has landed: a render while it is between two fields makes the dialog take it
                const was = c.Mask ?? [], tidy = was.map((m) => m.trim()).filter(Boolean)
                if (tidy.join() !== was.join()) setTimeout(() => set('Mask', tidy))
              }} />
            <label>Safe mode</label>
            <Select look="choice" className="w-full" aria-label="Safe mode" value={c.SafeMode ?? ''} onChange={(v) => set('SafeMode', v)} options={[{ value: '', label: 'default' }, ...meta.safeModes]} />
          </>)}
        </div>
      </div>
      {/* no margin above: the line beside the section list runs into the row's own */}
      <div className={`${ACTIONS} mt-0!`}>
        {/* in the row that stays in view: the form is longer than the window, and an error under its last field was never seen */}
        {error && <p className="basis-full m-0 text-del [overflow-wrap:anywhere]" role="alert">{error}</p>}
        {test ? <span className={`flex-1 min-w-0 text-left ${test.startsWith('Connected') || test.startsWith('Testing') ? 'text-ink-2' : 'text-del'}`}>{test}{testDetail && <span className="block mt-0.5 max-h-[9em] overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere text-small text-ink-2">{testDetail}</span>}</span> : why && <span className="flex-1 min-w-0 text-left text-ink-2">{why}</span>}
        <button onClick={async () => {
          setTest('Testing…'); setTestDetail('')
          const go = (askedPassword?: string) => api<{ serverInfo: string }>('POST', '/connections/test', { ...clean(), askedPassword })
          try {
            let r
            try { r = await go() } catch (e) {
              if (!(e instanceof ApiError && e.status === 422 && e.body.passwordRequired)) throw e
              const pw = await askSecret(`Password for ${c.Name || 'this connection'}`)
              if (pw === null) return setTest('')
              r = await go(pw)
            }
            setTest('Connected: ' + r.serverInfo)
          } catch (e) { const m = e instanceof Error ? e.message : String(e), advice = adviceOf(e); setTest(advice || m); if (advice) setTestDetail(m) }
        }}>Test</button>
        <button onClick={close}>Cancel</button>
        <button className="btn-primary" disabled={!!why} title={why || undefined} onClick={save}>Save</button>
      </div>
    </Dialog>
  )
}

// ---- export / import of the connection list ------------------------------------------------------------

const b64 = (b: Uint8Array) => { let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t) }

function ExportConnsDialog({ list, groups, onClose }: { list: Connection[]; groups: string[]; onClose: () => void }) {
  const [pass, setPass] = useState(''), [withPw, setWithPw] = useState(false), [group, setGroup] = useState(''), [err, setErr] = useState('')
  const left = list.filter((c) => c.Source && (!group || inGroup(c, group))).length
  const go = async () => {
    try { const f = await download('/connections/export', { Passphrase: pass, Passwords: withPw, Group: group }); saveBlob(f.blob, f.name); onClose() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <Dialog title="Export connections" onClose={onClose}>
      <div className={FORM}>
        <label>Which</label><Select look="choice" className="w-full" aria-label="Group" value={group} onChange={setGroup} options={[{ value: '', label: 'All connections' }, ...groups.map((g) => ({ value: g, label: `Group ${g}` }))]} />
        <label>Passphrase</label><input type="password" autoComplete="new-password" aria-label="Passphrase" placeholder="empty = a plain, unencrypted file" value={pass} onChange={(e) => { setPass(e.target.value); if (!e.target.value) setWithPw(false) }} />
        <span className="max-[760px]:hidden" /><label className={CHECK}><input type="checkbox" checked={withPw} disabled={!pass} onChange={(e) => setWithPw(e.target.checked)} />Include passwords (needs a passphrase)</label>
      </div>
      {left > 0 && <p className="mt-3 mb-0 text-ink-2 text-small text-pretty">{left === 1 ? '1 connection from a connection source is left out: it lives in its own file.' : `${left} connections from a connection source are left out: they live in their own files.`}</p>}
      {err && <p className="mt-3 mb-0 text-del wrap-anywhere" role="alert">{err}</p>}
      <div className={ACTIONS}><button onClick={onClose}>Cancel</button><button className="btn-primary" onClick={go}>Export</button></div>
    </Dialog>
  )
}

function ImportConnsDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null), [pass, setPass] = useState(''), [err, setErr] = useState('')
  const [res, setRes] = useState<{ added: string[]; renamed: string[]; dropped: string[] } | null>(null)
  const go = async () => {
    if (!file) return
    try { setRes(await api('POST', '/connections/import', { ContentBase64: b64(new Uint8Array(await file.arrayBuffer())), Passphrase: pass })); onDone() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  const list = (t: string, l: string[]) => l.length > 0 && <p className="my-1.5"><b className="font-semibold">{t}</b> <span className="text-ink-2 wrap-anywhere">{l.join(', ')}</span></p>
  return (
    <Dialog title="Import connections" onClose={onClose}>
      {res ? <>
        {list(`Added ${res.added.length}:`, res.added)}{list('Renamed, the name was taken:', res.renamed)}
        {list('Dropped from the file, they could run programs or read keys on this machine:', res.dropped)}
        {!res.added.length && <p className="m-0 text-ink-2">The file had no connections.</p>}
        <div className={ACTIONS}><button className="btn-primary" autoFocus onClick={onClose}>Close</button></div>
      </> : <>
        <div className={FORM}>
          <label>File</label><input type="file" aria-label="Connections file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <label>Passphrase</label><input type="password" autoComplete="off" aria-label="Passphrase" placeholder="if the file is encrypted" value={pass} onChange={(e) => setPass(e.target.value)} />
        </div>
        <p className="mt-3 mb-0 text-ink-2 text-small text-pretty">Password commands, bootstrap statements and SSH keys in the file are always dropped: a file from someone else must not be able to run a program here. A connection whose name is taken gets “(imported)” after its name.</p>
        {err && <p className="mt-3 mb-0 text-del wrap-anywhere" role="alert">{err}</p>}
        <div className={ACTIONS}><button onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!file} onClick={go}>Import</button></div>
      </>}
    </Dialog>
  )
}

