// Pure helpers for in-app links: the token fragment and the deep-link paths. No browser globals, so node can test them.

// linkWithToken adds `#token=<token>` to a link so a second browser tab signs in; a link that has the token already is kept as it is.
export function linkWithToken(url: string, token: string): string {
  if (!token || /[#&]token=/.test(url)) return url
  const at = url.indexOf('#')
  if (at < 0) return `${url}#token=${token}`
  return url.endsWith('#') ? `${url}token=${token}` : `${url}&token=${token}`
}

const enc = (s: string) => encodeURIComponent(s)

// tableLink: /s/<sid>/t/<schema>/<table>?db=<database>&filter=<json FilterSet>; a schema-less engine uses "-" for the schema segment.
// The database is part of it: by the time the link is opened the session may be on another one with a table of the same name.
export function tableLink(sid: string, schema: string, table: string, database: string, filter?: unknown): string {
  return `/s/${enc(sid)}/t/${enc(schema || '-')}/${enc(table)}` + [database && `db=${enc(database)}`, filter && `filter=${enc(JSON.stringify(filter))}`].filter(Boolean).map((p, i) => (i ? '&' : '?') + p).join('')
}

// keyOf names an object in pins, groups and marks, as the terminal's objKey does (both write the same state file). An Oracle trigger can have the name of a table, so the kind is in its key.
export const keyOf = (r: { Schema: string; Name: string; Kind: string }) => (r.Schema ? r.Schema + '.' : '') + r.Name + (r.Kind === 'package' || r.Kind === 'trigger' ? ` (${r.Kind})` : '')

// refOfKey reads a stored "schema.name" back. A schema may hold a dot itself, so the longest known schema wins; without one it is the first dot.
export function refOfKey(key: string, schemas: string[]): { Schema: string; Name: string } {
  const known = schemas.filter((s) => key.startsWith(s + '.')).sort((a, b) => b.length - a.length)[0], at = known === undefined ? key.indexOf('.') : known.length
  return { Schema: key.slice(0, Math.max(0, at)), Name: key.slice(at + 1) }
}

// queryLink: /s/<sid>/q/<saved query path>, the path keeping its slashes.
export const queryLink = (sid: string, path: string) => `/s/${enc(sid)}/q/${path.split('/').map(enc).join('/')}`

// The filter-column event names its tab (session + table key); a FilterBar answers only its own, so hidden table tabs do not gain a row.
export const forThisTab = (detail: { sid?: string; key?: string } | undefined, sid: string, key: string): boolean => !!detail && detail.sid === sid && detail.key === key

export type Filters = { Filters: { Column: string; Op: string; Value: string; Enabled: boolean }[]; Or: boolean }

// parseFilter reads the ?filter= value; anything that is not a FilterSet is ignored (a hand-edited link must not break the page).
export function parseFilter(raw: unknown): Filters | undefined {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!v || !Array.isArray(v.Filters)) return undefined
    const fs = v.Filters.filter((f: any) => f && typeof f.Column === 'string' && typeof f.Op === 'string').map((f: any) => ({ Column: f.Column, Op: f.Op, Value: String(f.Value ?? ''), Enabled: f.Enabled !== false }))
    return fs.length ? { Filters: fs, Or: !!v.Or } : undefined
  } catch { return undefined }
}

// Token hand-off to a window this tab opens (WU-5): the token goes through storage, never the address bar or history.
// The storage is any Storage-like object (localStorage in the browser, a Map in tests); the entry lives 15 seconds.
export const HANDOFF_KEY = 'manydb-handoff'
type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export function handoffPut(st: StorageLike, token: string, now = Date.now()): void {
  if (token) st.setItem(HANDOFF_KEY, JSON.stringify({ t: token, at: now }))
}
export function handoffTake(st: StorageLike, now = Date.now()): string {
  const raw = st.getItem(HANDOFF_KEY)
  if (raw === null) return ''
  st.removeItem(HANDOFF_KEY)
  try { const v = JSON.parse(raw); return v && typeof v.t === 'string' && now - Number(v.at) < 15_000 ? v.t : '' } catch { return '' }
}

// reloaded: this page was reloaded (F5), not opened by a link
const arrival = () => performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
export const reloaded = (): boolean => arrival()?.type === 'reload'
// followed: the page was opened by the link it is on. Asked once: whoever comes to it again in the same page went Back or Forward to it
let asked = false
export const followed = (): boolean => {
  const a = arrival(), bare = (url: string) => url.split('#')[0]
  if (asked || a?.type !== 'navigate' || bare(a.name) !== bare(location.href)) return false
  return (asked = true)
}
