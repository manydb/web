// Editor completion for the query tab. It follows queryTab.complete in internal/ui/tab_query.go: the same candidates
// (objects, the columns of the tables the statement reads, `alias.` / `schema.` qualifiers, saved-query keywords, keywords)
// and the same ranking (fuzzy subsequence score, +20 for a prefix match, best 50).
import { acceptCompletion, closeCompletion, completionStatus, moveCompletionSelection, selectedCompletionIndex, setSelectedCompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import type { DbObject } from '../../utils/api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { redisArg, redisWord, withFound } from '../../utils/cutlist.ts'

// same rule as fuzzy() in internal/ui/util.go
export function fuzzy(pattern: string, s: string): number | null {
  if (!pattern) return 0
  const p = pattern.toLowerCase(), t = s.toLowerCase()
  let score = 0, pi = 0, last = -2
  for (let ti = 0; ti < t.length && pi < p.length; ti++) {
    if (t[ti] !== p[pi]) continue
    score += 1
    if (ti === last + 1) score += 3
    if (ti === 0 || '_. :'.includes(t[ti - 1])) score += 2
    last = ti; pi++
  }
  return pi < p.length ? null : score - Math.floor(t.length / 8)
}

export type Cand = { text: string; kind: string; insert?: string }
export function rank(word: string, all: Cand[], limit = 50): Cand[] {
  const hits: { c: Cand; s: number }[] = []
  for (const c of all) {
    let s = fuzzy(word, c.text)
    if (s === null) continue
    if (c.text.toLowerCase().startsWith(word.toLowerCase())) s += 20
    hits.push({ c, s })
  }
  return hits.sort((a, b) => b.s - a.s).slice(0, limit).map((h) => h.c) // Array.sort is stable
}

// The tables a statement names after FROM, JOIN, UPDATE, INTO and TABLE, with every table of a comma-separated FROM or
// UPDATE list (`from a x, b y`). The key keeps the schema as written (`shop.customers`), so `c.` on `shop.customers c`
// offers shop's columns, not the current schema's customers. Same rules as tableRefs in internal/ui/completion.go.
const REF_KW = /\b(from|join|update|into|table)\s+/gi
const REF_ITEM = /\s*(?:only\s+)?((?:"[^"]+"|\w+)(?:\.(?:"[^"]+"|\w+))?)(?:\s+(?:as\s+)?(\w+))?/iy
const NOT_ALIAS = new Set(['where', 'on', 'using', 'join', 'inner', 'left', 'right', 'full', 'outer', 'cross', 'natural', 'group', 'order', 'limit', 'offset', 'having', 'union', 'except', 'intersect', 'window', 'returning', 'set', 'values', 'select', 'lateral', 'for', 'default'])
// the words that end a FROM list; JOIN, ON and USING do not (`from a join b on a.id = b.id, c`)
const ENDS_LIST = new Set(['where', 'group', 'order', 'having', 'limit', 'offset', 'window', 'union', 'except', 'intersect', 'set', 'select', 'values', 'returning', 'for', 'fetch', 'from'])
// what nextListItem steps over in one go: quoted text, comments, words, then any single character
const LIST_TOKEN = /'[^']*'|"[^"]*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?\*\/|\w+|[\s\S]/y
function nextListItem(sql: string, from: number): number { // the index after the list's next comma, -1 when the list ends first
  let depth = 0
  for (LIST_TOKEN.lastIndex = from; ;) {
    const t = LIST_TOKEN.exec(sql)?.[0]
    if (t === undefined || t === ';') return -1
    if (t === '(') depth++
    else if (t === ')') { if (--depth < 0) return -1 } else if (depth === 0 && t === ',') return LIST_TOKEN.lastIndex
    else if (depth === 0 && ENDS_LIST.has(t.toLowerCase())) return -1
  }
}
export function tableRefs(sql: string): { key: string; alias: string }[] {
  const out: { key: string; alias: string }[] = []
  for (const kw of sql.matchAll(REF_KW)) {
    const list = /^(from|update)$/i.test(kw[1])
    for (let pos = kw.index + kw[0].length; pos >= 0;) {
      REF_ITEM.lastIndex = pos
      const m = REF_ITEM.exec(sql)
      if (m) {
        const a = m[2]?.toLowerCase(), alias = a && !NOT_ALIAS.has(a) ? a : ''
        out.push({ key: m[1].replace(/"/g, '').toLowerCase(), alias })
        pos = REF_ITEM.lastIndex - (m[2] && !alias ? m[2].length : 0) // a word that is no alias may end the list
      }
      if (!list) break
      pos = nextListItem(sql, pos)
    }
  }
  return out
}
export function aliasesIn(sql: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { key, alias } of tableRefs(sql)) { out[key.split('.').pop()!] = key; if (alias) out[alias] = key }
  return out
}
// the tables an unqualified column may come from, schema-qualified as written
export const tablesRead = (sql: string) => [...new Set(tableRefs(sql).map((r) => r.key))]
// splitRef turns `shop.customers` into ['shop', 'customers'] and `customers` into ['', 'customers']
export const splitRef = (ref: string): [string, string] => { const i = ref.lastIndexOf('.'); return [i < 0 ? '' : ref.slice(0, i), ref.slice(i + 1)] }

// Mongo shell methods offered after `db.<collection>.` and after a closing `)` (a chained cursor method)
export const MONGO_METHODS = ['find', 'findOne', 'aggregate', 'count', 'insertOne', 'insertMany', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'sort', 'limit', 'skip', 'project']

// Redis commands, the terminal's list (internal/ui/lexer.go)
export const REDIS_COMMANDS = ('GET SET DEL MGET MSET INCR DECR INCRBY EXPIRE TTL PTTL PERSIST KEYS SCAN TYPE EXISTS RENAME COPY HGET HSET HGETALL HDEL HKEYS HVALS HLEN HMGET HINCRBY LPUSH RPUSH LPOP RPOP LRANGE LLEN LINDEX LSET LREM ' +
  'SADD SREM SMEMBERS SCARD SISMEMBER ZADD ZREM ZRANGE ZSCORE ZCARD ZRANK XADD XRANGE XLEN XREAD PUBLISH SUBSCRIBE INFO PING DBSIZE FLUSHDB FLUSHALL SELECT CONFIG CLIENT MULTI EXEC DISCARD WATCH EVAL SCRIPT OBJECT MEMORY SETEX SETNX APPEND STRLEN GETSET').split(' ')

// The SQL keywords and the words of the MongoDB shell, the terminal's lists (internal/ui/lexer.go). Its parity test reads them here.
export const SQL_KEYWORDS = ('SELECT FROM WHERE AND OR NOT NULL IS IN LIKE ILIKE BETWEEN JOIN LEFT RIGHT INNER OUTER FULL CROSS NATURAL ON USING GROUP BY ORDER HAVING LIMIT OFFSET ' +
  'UNION ALL DISTINCT AS INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX UNIQUE PRIMARY KEY FOREIGN REFERENCES CONSTRAINT DEFAULT ' +
  'CASE WHEN THEN ELSE END EXISTS ASC DESC WITH RECURSIVE RETURNING TRUNCATE BEGIN COMMIT ROLLBACK EXPLAIN ANALYZE SHOW DESCRIBE USE DATABASE SCHEMA ADD ' +
  'COLUMN RENAME TO TRIGGER FUNCTION PROCEDURE IF TRUE FALSE CAST OVER PARTITION INTERSECT EXCEPT ANY SOME ESCAPE COLLATE TEMPORARY TEMP MATERIALIZED ' +
  'SEQUENCE CASCADE RESTRICT GRANT REVOKE VACUUM REPLACE IGNORE ENGINE FINAL PREWHERE FORMAT SETTINGS ARRAY LATERAL FETCH FIRST NEXT ROWS ONLY FOR SHARE ' +
  'LOCK').split(' ')
export const MONGO_WORDS = ('db find findOne aggregate countDocuments count distinct insertOne insertMany updateOne updateMany replaceOne deleteOne deleteMany createIndex ' +
  'dropIndex drop getIndexes getCollection getCollectionNames sort limit skip project toArray show use ObjectId ISODate NumberLong NumberInt ' +
  'NumberDecimal true false null runCommand').split(' ')
// keywordsFor: own is what the editor's dialect knows beside the common ones. Only those of PostgreSQL and MySQL say.
export const keywordsFor = (editor: string, own = '') => (editor === 'mongo' ? MONGO_WORDS : editor === 'sql' ? [...SQL_KEYWORDS, ...own.split(/\s+/).filter(Boolean)] : [])

// the statement around the cursor, so an alias from another statement does not leak in (statements split at ';')
export function statementAt(doc: string, pos: number): string {
  const a = doc.lastIndexOf(';', pos - 1) + 1, b = doc.indexOf(';', pos)
  return doc.slice(a, b < 0 ? doc.length : b)
}

export type Env = {
  kind: 'sql' | 'mongo' | 'redis'
  objects: DbObject[]
  colsOf: (schema: string, table: string) => Promise<string[]>
  schemaObjects: (schema: string) => Promise<DbObject[]>
  findKeys?: (text: string, signal: AbortSignal) => Promise<DbObject[]> // Redis: keys that start with text, when objects does not hold them all
  saved: { SQL: string; Keywords: string[] | null }[]
  keywords: string[]
  opts: { tables: boolean; functions: boolean; keywords: boolean; prefixSchema: boolean; addSpace: boolean; upper: boolean }
}

const TABLE_KINDS = ['table', 'view', 'matview']
const typeOf = (kind: string) => (kind === 'column' ? 'property' : kind === 'function' || kind === 'procedure' || kind === 'method' ? 'function' : kind === 'keyword' ? 'keyword' : kind === 'table' || kind === 'collection' ? 'class' : kind === 'snippet' || kind === 'saved' ? 'text' : 'type')

export function completionSource(env: () => Env) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const e = env()
    const chain = e.kind === 'mongo' ? ctx.matchBefore(/\)\.\w*/) : null // db.c.find(...).sort
    if (chain) return { from: chain.from + chain.text.lastIndexOf('.') + 1, options: MONGO_METHODS.map((label) => ({ label, type: 'method', apply: label + '(' })), validFor: /^\w*$/ }
    if (e.kind === 'redis') return redisCompletion(e, ctx)
    const w = ctx.matchBefore(/[\w$"]*(?:\.[\w$"]*)*/)
    if (!w || (w.from === w.to && !ctx.explicit)) return null
    const dot = w.text.lastIndexOf('.'), word = w.text.slice(dot + 1).replace(/"/g, '')
    let qual = dot >= 0 ? w.text.slice(0, dot).replace(/"/g, '').toLowerCase() : ''
    const stmt = statementAt(ctx.state.doc.toString(), ctx.pos)
    if (qual) qual = aliasesIn(stmt)[qual] ?? qual // "c." where c is an alias of customers
    let all: Cand[] = []
    if (qual) {
      if (e.kind === 'mongo') {
        if (/^db\.\w+$/i.test(qual)) all = MONGO_METHODS.map((text) => ({ text, kind: 'method', insert: text + '(' }))
        else if (qual === 'db') all = e.objects.map((o) => ({ text: o.Name, kind: 'collection' }))
      } else {
        const [schema, table] = splitRef(qual)
        for (const c of await e.colsOf(schema, table)) all.push({ text: c, kind: 'column' })
        let inSchema = e.objects.filter((o) => o.Schema.toLowerCase() === qual) // schema.table
        if (!inSchema.length && !all.length) inSchema = await e.schemaObjects(qual)
        for (const o of inSchema) all.push({ text: o.Name, kind: o.Kind })
      }
    } else {
      const seen = new Set<string>()
      const add = (c: Cand) => { const k = c.text.toLowerCase(); if (!seen.has(k)) { seen.add(k); all.push(c) } }
      for (const o of e.objects) {
        const fn = o.Kind === 'function' || o.Kind === 'procedure'
        if (fn ? !e.opts.functions : !e.opts.tables) continue
        add({ text: o.Name, kind: o.Kind, insert: e.opts.prefixSchema && o.Schema ? `${o.Schema}.${o.Name}` : undefined })
      }
      if (e.kind === 'sql') for (const t of tablesRead(stmt)) for (const c of await e.colsOf(...splitRef(t))) add({ text: c, kind: 'column' })
      for (const q of e.saved) for (const k of q.Keywords ?? []) {
        if (seen.has(k.toLowerCase())) continue
        seen.add(k.toLowerCase())
        const sn = k.startsWith('snippet:') // a saved query keyworded snippet:<trigger> expands from <trigger>
        all.push({ text: sn ? k.slice(8) : k, kind: sn ? 'snippet' : 'saved', insert: q.SQL })
      }
      if (e.opts.keywords) for (const k of e.keywords) add({ text: e.kind === 'mongo' ? k : e.opts.upper ? k.toUpperCase() : k.toLowerCase(), kind: 'keyword' }) // the shell tells upper from lower case
    }
    const options: Completion[] = rank(word, all).map((c) => {
      const base = c.insert ?? c.text
      return { label: c.text, type: typeOf(c.kind), detail: c.kind, apply: e.opts.addSpace && TABLE_KINDS.includes(c.kind) && !c.insert?.includes('\n') ? base + ' ' : base }
    })
    // filter:false keeps the terminal's order; the list is rebuilt on each keystroke (columns are cached)
    return options.length ? { from: dot >= 0 ? w.from + dot + 1 : w.from, options, filter: false } : null
  }
}

// redisCompletion completes the whole argument before the cursor: a key is one word with its colons, dots and quotes.
async function redisCompletion(e: Env, ctx: CompletionContext): Promise<CompletionResult | null> {
  const line = ctx.state.doc.lineAt(ctx.pos), before = line.text.slice(0, ctx.pos - line.from), at = redisWord(before)
  const word = before.slice(at).replace(/^["']/, ''), quote = before.slice(at, at + 1)
  if (at === before.length && !ctx.explicit) return null
  let keys = e.opts.tables ? e.objects : []
  if (e.findKeys && e.opts.tables && word.length > 1 && !word.includes('*')) {
    const ac = new AbortController()
    ctx.addEventListener('abort', () => ac.abort(), { onDocChange: true })
    keys = withFound(keys, await e.findKeys(word, ac.signal))
    if (ctx.aborted) return null
  }
  const saved = e.saved.flatMap((q) => (q.Keywords ?? []).map((k): Cand => (k.startsWith('snippet:') ? { text: k.slice(8), kind: 'snippet', insert: q.SQL } : { text: k, kind: 'saved', insert: q.SQL })))
  const words = e.opts.keywords ? REDIS_COMMANDS.map((k): Cand => ({ text: e.opts.upper ? k : k.toLowerCase(), kind: 'keyword' })) : []
  const options: Completion[] = rank(word, [...keys.map((o) => ({ text: o.Name, kind: o.Kind, insert: redisArg(o.Name) })), ...saved, ...words]).map((c) => {
    const text = c.insert ?? c.text, add = e.opts.addSpace && c.kind === 'table' ? ' ' : ''
    return { label: c.text, type: typeOf(c.kind), detail: c.kind, apply: (v, _c, from, to) => { // the entry brings its own quotes: the closing one the editor added goes
      const end = /["']/.test(quote) && v.state.sliceDoc(to, to + 1) === quote ? to + 1 : to
      v.dispatch({ changes: { from, to: end, insert: text + add }, selection: { anchor: from + text.length + add.length }, userEvent: 'input.complete' })
    } }
  })
  return options.length ? { from: line.from + at, options, filter: false } : null
}

// openCompletion opens the list on request (Ctrl-Space, the complete action): its first entry is highlighted, so Enter takes it.
const asked = new WeakSet<EditorView>()
export const openCompletion = (v: EditorView) => { asked.add(v); return startCompletion(v) }
const highlightAsked = EditorView.updateListener.of((u) => {
  if (!asked.has(u.view)) return
  if (u.docChanged) { asked.delete(u.view); return }
  if (completionStatus(u.state) !== 'active') return
  asked.delete(u.view)
  queueMicrotask(() => { if (completionStatus(u.view.state) === 'active' && selectedCompletionIndex(u.view.state) === null) u.view.dispatch({ effects: setSelectedCompletion(0) }) })
})

// preselect: is the first entry highlighted as the list opens? Not with enter_or_tab: there Enter takes an entry picked with the arrows and
// otherwise breaks the line, so the word just typed (an alias, a column) stays. Tab takes the first entry. The terminal does the same.
export const preselect = (completeKey: string) => completeKey !== 'enter_or_tab'

// [editor] complete_key: enter_or_tab | enter | tab accept the highlighted entry. Used with autocompletion({ defaultKeymap: false, selectOnOpen: preselect(key) }).
export const completionKeys = (completeKey: string) => [highlightAsked, Prec.highest(keymap.of([
  { key: 'Ctrl-Space', run: openCompletion }, { key: 'Escape', run: closeCompletion },
  { key: 'ArrowDown', run: moveCompletionSelection(true) }, { key: 'ArrowUp', run: moveCompletionSelection(false) },
  { key: 'PageDown', run: moveCompletionSelection(true, 'page') }, { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
  ...(completeKey !== 'tab' ? [{ key: 'Enter', run: acceptCompletion }] : []),
  ...(completeKey !== 'enter' ? [{ key: 'Tab', run: (v: EditorView) => acceptCompletion(v) || (completionStatus(v.state) === 'active' && moveCompletionSelection(true)(v) && acceptCompletion(v)) }] : []),
]))]
