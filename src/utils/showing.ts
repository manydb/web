// The database each open session is on, as this page shows it. Two browser tabs can share a session, so every request that reads or
// writes on it names this database (and the schema, for SQL that may use bare names); when the other tab has switched the session
// since, the server answers 409 instead of running there. A session this page does not show has no entry and sends nothing.
export type Place = { database: string; schema: string }
const places: Record<string, Place> = {}
const names: Record<string, string> = {} // the connection's name of each of them, for the line in a confirmation
export const named = (sid: string, name: string) => { names[sid] = name }
// whereIs names the connection, database and schema that a confirmation is about: other databases have tables of the same names.
// schema: the schema of the object in question, when it is not the current one ('' for none).
export function whereIs(sid: string, schema?: string, at: Place | undefined = places[sid]): string {
  if (!at) return ''
  return [names[sid], [at.database, schema ?? at.schema].filter(Boolean).join('.')].filter(Boolean).join(' · ')
}
export const onPlace = (sid: string, schema?: string): string => { const w = whereIs(sid, schema); return w && `On ${w}` }
export const showing = (sid: string): Place | undefined => places[sid]
export function show(sid: string, p: Place | null) { if (p) places[sid] = { database: p.database, schema: p.schema }; else delete places[sid] }

// requests that work on any database, or are how the page finds out about and changes the database
const ANY = /^\/(database|databases|ping|safe-mode|color|jobs|chats|cursors|pin|results|notices)(\/|\?|$)/
const BARE = /^\/(exec|exec\/stream|explain|import)(\?|$)/ // SQL and files whose table names may have no schema
const split = (path: string) => /^\/sessions\/([^/?]+)(\/.*)$/.exec(path)

export function placeHeaders(path: string): Record<string, string> {
  const m = split(path), p = m && places[m[1]]
  if (!p || ANY.test(m[2])) return {}
  return { 'X-Manydb-Database': encodeURIComponent(p.database), ...(BARE.test(m[2]) ? { 'X-Manydb-Schema': encodeURIComponent(p.schema) } : {}) }
}

// movedTo is the place an answer says the session is on when that is not the one this page shows: a refused request, or a run that ended with USE.
export function movedTo(path: string, body: any): { sid: string; place: Place } | null {
  const m = split(path), p = m && places[m[1]]
  if (!p || typeof body?.database !== 'string' || typeof body.schema !== 'string' || !(body.moved || BARE.test(m[2]))) return null
  return body.database === p.database && body.schema === p.schema ? null : { sid: m[1], place: { database: body.database, schema: body.schema } }
}
