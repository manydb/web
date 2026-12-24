// The structure editor's draft and the TableDef it posts (db.TableDef JSON, Go field names). Mirrors oldDef / newDef in internal/ui/struct_view.go.
// Pure, so it is tested without a browser.

export type ForeignKey = { Name: string; Columns: string[]; RefSchema: string; RefTable: string; RefColumns: string[]; OnUpdate: string; OnDelete: string; Options?: string }
export type DefColumn = { Name: string; OrigName: string; Type: string; Nullable: boolean; Default: string; HasDef: boolean; PK: boolean; Extra: string; FK: null }
export type DefIndex = { Name: string; Columns: string[]; Unique: boolean; Primary: boolean; Algorithm: string; Condition: string; Options?: string }
export type TableDef = { Schema: string; Name: string; Columns: DefColumn[]; PrimaryKey: string[]; Indexes: DefIndex[]; ForeignKeys: ForeignKey[] }

export const FK_ACTIONS = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT']

// the draft rows: `orig` is the server's name ('' = added here), `gone` marks a delete
export type DraftCol = { orig: string; name: string; type: string; nullable: boolean; def: string; pk: boolean; extra: string; gone?: boolean }
export type DraftIdx = { orig: string; name: string; cols: string; unique: boolean; algorithm: string; condition: string; options?: string; gone?: boolean }
export type DraftFk = { orig: string; name: string; cols: string; refSchema: string; refTable: string; refCols: string; onUpdate: string; onDelete: string; options?: string; gone?: boolean }
export type Draft = { name: string; cols: DraftCol[]; idx: DraftIdx[]; fks: DraftFk[] }

// An entry of Index.Columns is a column, a column with what follows it ("city(10) DESC") or an expression; the same rules as db.KeyPart, JoinKeys and SplitKeys.
const KEY = /^(.*?)((?:\(\d+\))?(?: COLLATE (?:"(?:[^"]|"")*"|\w+)(?:\.(?:"(?:[^"]|"")*"|\w+))?)?(?: \w+_ops)?(?: ASC| DESC)?(?: NULLS (?:FIRST|LAST))?)$/i
const keyPart = (k: string, isCol: (n: string) => boolean): [string, string] => { const m = isCol(k) ? null : KEY.exec(k); return m ? [m[1], m[2]] : [k, ''] }
const dq = (n: string) => `"${n.replaceAll('"', '""')}"`
const anyName = () => true

// joinKeys: a name that would not come back from splitKeys is put into double quotes
export const joinKeys = (keys: string[], isCol: (n: string) => boolean = anyName) => keys.map((k) => {
  const [base, rest] = keyPart(k, isCol)
  return isCol(base) && (/["'`,()[\]]/.test(base) || base.trim() !== base) ? dq(base) + rest : k
}).join(', ')

// splitOn cuts at a separator that is not inside brackets or quotes
function splitOn(s: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0, from = 0, q = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === q) q = '' }
    else if (c === '"' || c === "'" || c === '`') q = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === sep && depth <= 0) { out.push(s.slice(from, i)); from = i + 1 }
  }
  return [...out, s.slice(from)]
}

// splitKeys: commas inside brackets and quotes belong to an expression or a name; MySQL's backticks quote a name as well
export const splitKeys = (s: string, isCol: (n: string) => boolean = anyName) => splitOn(s, ',').map((x) => x.trim()).filter(Boolean).map((x) => {
  const m = /^(?:"((?:[^"]|"")*)"|`((?:[^`]|``)*)`)(.*)$/.exec(x), name = m?.[1]?.replaceAll('""', '"') ?? m?.[2]?.replaceAll('``', '`')
  return m && isCol(name!) ? name + m[3] : x
})

// a referenced table of another schema is written schema.table; a dot inside a name needs double quotes
const refPart = (n: string) => (/[."]/.test(n) || n.trim() !== n ? dq(n) : n)
export const refText = (schema: string, table: string, own: string) => (schema && schema !== own ? refPart(schema) + '.' : '') + refPart(table)
function refOf(text: string): [string | null, string] {
  const p = splitOn(text.trim(), '.').map((x) => (/^".*"$/.test(x) ? x.slice(1, -1).replaceAll('""', '"') : x))
  return p.length > 1 ? [p[0], p.slice(1).join('.')] : [null, p[0]]
}
// a name keeps the blanks the server has; only what was typed is trimmed
const nameOf = (name: string, orig: string) => (name === orig ? name : name.trim())

type ServerCol = { Name: string; Type: string; Nullable: boolean; Default: string; HasDef: boolean; PK: boolean; Extra: string }

// draftOf turns what the server sent into the editable draft (primary-key indexes are the PK checkboxes, not index rows)
export function draftOf(name: string, cols: ServerCol[], idx: Partial<DefIndex>[], fks: Partial<ForeignKey>[], own = ''): Draft {
  const has = new Set(cols.map((c) => c.Name)), isCol = (n: string) => has.has(n)
  return {
    name,
    cols: cols.map((c) => ({ orig: c.Name, name: c.Name, type: c.Type, nullable: c.Nullable, def: c.HasDef ? c.Default : '', pk: c.PK, extra: c.Extra ?? '' })),
    idx: idx.filter((i) => !i.Primary).map((i) => ({ orig: i.Name ?? '', name: i.Name ?? '', cols: joinKeys(i.Columns ?? [], isCol), unique: !!i.Unique, algorithm: i.Algorithm ?? '', condition: i.Condition ?? '', options: i.Options ?? '' })),
    fks: fks.map((f) => ({ orig: f.Name ?? '', name: f.Name ?? '', cols: joinKeys(f.Columns ?? []), refSchema: own, refTable: refText(f.RefSchema ?? '', f.RefTable ?? '', own), refCols: joinKeys(f.RefColumns ?? []), onUpdate: f.OnUpdate ?? '', onDelete: f.OnDelete ?? '', options: f.Options ?? '' })),
  }
}

// refSchema is the schema of a referenced table that names none
const fkOf = (f: DraftFk): ForeignKey => { const [schema, table] = refOf(f.refTable); return { Name: nameOf(f.name, f.orig), Columns: splitKeys(f.cols), RefSchema: schema ?? f.refSchema, RefTable: table, RefColumns: splitKeys(f.refCols), OnUpdate: f.onUpdate, OnDelete: f.onDelete, Options: f.options ?? '' } }

// oldDef is the table as loaded: the "old" of the diff. Null when the table is being created.
export function oldDef(schema: string, d0: Draft): TableDef {
  const has = new Set(d0.cols.map((c) => c.name))
  return {
    Schema: schema, Name: d0.name,
    Columns: d0.cols.map((c) => ({ Name: c.name, OrigName: c.name, Type: c.type, Nullable: c.nullable, Default: c.def, HasDef: c.def !== '', PK: c.pk, Extra: c.extra, FK: null })),
    PrimaryKey: d0.cols.filter((c) => c.pk).map((c) => c.name),
    Indexes: d0.idx.map((i) => ({ Name: i.name, Columns: splitKeys(i.cols, (n) => has.has(n)), Unique: i.unique, Primary: false, Algorithm: i.algorithm, Condition: i.condition, Options: i.options ?? '' })),
    ForeignKeys: d0.fks.map(fkOf),
  }
}

// newDef validates the draft and builds the "new" side. Throws Error with the sentence to show.
export function newDef(schema: string, d: Draft, d0?: Draft): TableDef {
  const cols = d.cols.filter((c) => !c.gone)
  if (!d.name.trim()) throw new Error('A table needs a name')
  if (!cols.length) throw new Error('A table needs at least one column')
  const seen = new Set<string>()
  for (const c of cols) {
    const untyped = c.orig !== '' && d0?.cols.find((x) => x.orig === c.orig)?.type === '' // SQLite allows a column without a type
    if (!c.name.trim() || (!c.type.trim() && !untyped)) throw new Error('Every column needs a name and a data type')
    const k = nameOf(c.name, c.orig) // exact: PostgreSQL has "ID" next to "id", and a server that does not says so itself
    if (seen.has(k)) throw new Error(`Duplicate column name "${k}"`)
    seen.add(k)
  }
  const names = new Set(cols.map((c) => nameOf(c.name, c.orig))), renamed = new Map(cols.filter((c) => c.orig && c.orig !== nameOf(c.name, c.orig)).map((c) => [c.orig, nameOf(c.name, c.orig)]))
  const known = (n: string) => names.has(n) || d.cols.some((c) => c.orig === n) // a row that was not touched still says the old name; the planner follows the rename
  const out: TableDef = { Schema: schema, Name: d0 ? nameOf(d.name, d0.name) : d.name.trim(), Columns: [], PrimaryKey: [], Indexes: [], ForeignKeys: [] }
  for (const c of cols) {
    const def = c.def.trim()
    out.Columns.push({ Name: nameOf(c.name, c.orig), OrigName: c.orig, Type: c.type.trim(), Nullable: c.nullable, Default: def, HasDef: def !== '', PK: c.pk, Extra: c.extra, FK: null })
    if (c.pk) out.PrimaryKey.push(nameOf(c.name, c.orig))
  }
  for (const i of d.idx.filter((x) => !x.gone)) {
    const cs = splitKeys(i.cols, known)
    if (!i.name.trim() || !cs.length) throw new Error('Every index needs a name and at least one column')
    // an entry that is not a plain identifier is an expression (Postgres reports lower(email) as text), and rows the user did not touch are the server's own
    const o = d0?.idx.find((x) => x.orig !== '' && x.orig === i.orig)
    const untouched = !!o && o.name === i.name && o.cols === i.cols
    if (!untouched && cs.some((c) => /^\w+$/.test(c) && !names.has(c) && !renamed.has(c))) throw new Error(`Index ${i.name.trim()} names a column that is not in the table`)
    out.Indexes.push({ Name: nameOf(i.name, i.orig), Columns: cs, Unique: i.unique, Primary: false, Algorithm: i.algorithm.trim(), Condition: i.condition.trim(), Options: i.options ?? '' })
  }
  const deleted = new Set(d.cols.filter((c) => c.gone).map((c) => c.orig))
  for (const f of d.fks.filter((x) => !x.gone)) {
    const v = fkOf(f)
    const loaded = d0?.fks.some((x) => x.cols === f.cols && x.orig === f.orig && (f.orig !== '' || x.refTable === f.refTable && x.refCols === f.refCols)) // SQLite's keys may have no name
    if (loaded && v.Columns.some((c) => deleted.has(c))) continue // a deleted column takes its foreign keys with it
    if (!v.Columns.length || !v.RefTable || !v.RefColumns.length) throw new Error('Every foreign key needs columns, a referenced table and referenced columns')
    if (v.Columns.length !== v.RefColumns.length) throw new Error(`Foreign key ${v.Name || v.RefTable}: ${v.Columns.length} column(s) cannot reference ${v.RefColumns.length}`)
    if (v.Columns.some((c) => !names.has(c) && !renamed.has(c))) throw new Error(`Foreign key ${v.Name || v.RefTable} names a column that is not in the table`)
    out.ForeignKeys.push(v)
  }
  return out
}

// dirty: the draft differs from the loaded one (a column renamed keeps its OrigName, so the planner renames instead of dropping and adding)
// changeCount: how many columns, indexes and keys Discard would put back (a moved column counts with the ones it passed)
export const changeCount = (a: Draft, b: Draft) => Number(a.name !== b.name) + (['cols', 'idx', 'fks'] as const).reduce((n, k) => {
  for (let i = 0; i < Math.max(a[k].length, b[k].length); i++) if (JSON.stringify(a[k][i]) !== JSON.stringify(b[k][i])) n++
  return n
}, 0)
export const dirty = (a: Draft, b: Draft) => JSON.stringify(a) !== JSON.stringify(b)

// ---- a draft of a table that changed meanwhile ----
type Row = { orig: string; name: string; gone?: boolean }
type Kind = 'cols' | 'idx' | 'fks'
const KINDS: [Kind, string][] = [['cols', 'column'], ['idx', 'index'], ['fks', 'foreign key']]
// keysOf names the rows of a list by what the server calls them. SQLite's foreign keys have no name: such a row is what it says, and one that is not in was (the table the draft was made on) is the user's own ('')
function keysOf(l: Row[], was: Row[]): string[] {
  const unnamed = new Set(was.filter((r) => !r.orig).map((r) => JSON.stringify(r)))
  return l.map((r) => r.orig || (unnamed.has(JSON.stringify(r)) ? JSON.stringify(r) : ''))
}
const called = (r: Row) => r.name || 'without a name'

// changedMeanwhile says what is different between two readings of a table
export function changedMeanwhile(was: Draft, now: Draft): string[] {
  const out: string[] = was.name === now.name ? [] : [`it is called ${now.name} now`]
  for (const [k, what] of KINDS) {
    const a = was[k] as Row[], b = now[k] as Row[], ak = keysOf(a, a), bk = keysOf(b, b)
    b.forEach((r, i) => { const j = ak.indexOf(bk[i]); if (j < 0) out.push(`${what} ${called(r)} is new`); else if (JSON.stringify(a[j]) !== JSON.stringify(r)) out.push(`${what} ${called(r)} is another one`) })
    a.forEach((r, i) => { if (!bk.includes(ak[i])) out.push(`${what} ${called(r)} is gone`) })
  }
  return out.length ? out : ['its columns have another order']
}

// carryOver makes the draft d, which was made on was, a draft of the table as it is now: what the user changed is changed there too, and what
// changed on the server is taken. left names the changes that have no place any more; both those that change what the server changed as well (they win).
export function carryOver(d: Draft, was: Draft, now: Draft): { d: Draft; left: string[]; both: string[] } {
  const left: string[] = [], both: string[] = []
  const list = (k: Kind, what: string): Row[] => {
    const mine = d[k] as Row[], a = was[k] as Row[], b = now[k] as Row[], mk = keysOf(mine, a), ak = keysOf(a, a), bk = keysOf(b, a)
    const merged = new Map<string, Row>() // by key: the rows of now, with the user's changes
    b.forEach((r, i) => {
      const old = a[ak.indexOf(bk[i])] as Record<string, unknown> | undefined, my = mine[mk.indexOf(bk[i])] as Record<string, unknown> | undefined, key = bk[i] || JSON.stringify(r)
      if (!old) return void merged.set(key, r)
      if (!my) return // an unnamed one that the user took out
      const edits = Object.entries(my).filter(([f, v]) => v !== old[f])
      if (edits.some(([f, v]) => f !== 'gone' && old[f] !== (r as Record<string, unknown>)[f] && (r as Record<string, unknown>)[f] !== v)) both.push(`${what} ${called(r)}`)
      merged.set(key, { ...r, ...Object.fromEntries(edits) })
    })
    mine.forEach((r, i) => { if (mk[i] && !bk.includes(mk[i]) && !r.gone && JSON.stringify(r) !== JSON.stringify(a[ak.indexOf(mk[i])])) left.push(`${what} ${called(a[ak.indexOf(mk[i])])}`) })
    // the order of the server, unless the user has moved rows; what the other side does not have goes behind the row it stood behind
    const added = mine.map((r, i) => ({ r, key: mk[i] || `+${i}` }))
    for (const x of added) if (x.key[0] === '+' && !mk.includes(x.key)) merged.set(x.key, x.r)
    const theirs = b.map((r, i) => bk[i] || JSON.stringify(r)), ours = added.map((x) => x.key)
    const moved = JSON.stringify(ours.filter((x) => ak.includes(x))) !== JSON.stringify(ak.filter((x) => ours.includes(x)))
    const [order, others] = moved ? [ours, theirs] : [theirs, ours]
    const out = order.filter((x) => merged.has(x))
    others.forEach((x, i) => { if (merged.has(x) && !out.includes(x)) out.splice(others.slice(0, i).reduce((at, y) => { const n = out.indexOf(y); return n < 0 ? at : n + 1 }, 0), 0, x) })
    return out.map((x) => merged.get(x)!)
  }
  const [cols, idx, fks] = KINDS.map(([k, what]) => list(k, what))
  // a column that the draft knew and the table does not have any more takes what the draft puts on it along
  const names = (l: Row[]) => new Set(l.flatMap((c) => (c.orig ? [c.orig, c.name] : [c.name]))), has = names(cols), knew = names(d.cols), known = (n: string) => has.has(n) || knew.has(n)
  const lost = (k: 'idx' | 'fks', what: string, l: Row[]) => l.flatMap((r) => {
    const base = r.orig ? (now[k] as Row[]).find((x) => x.orig === r.orig) : undefined, on = (r as DraftIdx | DraftFk).cols
    if (r.gone || (now[k] as Row[]).includes(r) || on === (base as DraftIdx | undefined)?.cols) return [r]
    if (!splitKeys(on, known).some((c) => { const n = keyPart(c, known)[0]; return knew.has(n) && !has.has(n) })) return [r]
    const name = `${what} ${base ? called(base) : r.name || `on ${on}`}`, at = both.indexOf(name)
    if (at >= 0) both.splice(at, 1)
    left.push(name)
    return base ? [base] : []
  })
  return { d: { name: d.name === was.name ? now.name : d.name, cols: cols as DraftCol[], idx: lost('idx', 'index', idx) as DraftIdx[], fks: lost('fks', 'foreign key', fks) as DraftFk[] }, left, both }
}
