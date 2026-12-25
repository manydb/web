// Pending grid changes (edits, deletes, new rows) and the /plan request they become. Pure, so it can be tested without a browser.
// Rows are keyed 'r<index>' for a row the server returned and 'n<id>' for a new one. Query results use this; the table tab keeps its own PK-keyed copy.
import type { Val } from './api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { cellText, held, isRaw, type Kind } from './rawtext.ts'

export type Edits = Record<string, Record<string, Val>>
export type Insert = { id: number; vals: Record<string, Val>; like?: string; from?: string; under?: string } // under = the key of the loaded row it stands under (the last row without it). Of a copy, for the types its text does not show: like = the document of the row behind it, from = the key of that row
export type Pend = { edits: Edits; deletes: Set<string>; inserts: Insert[] }
type Col = { name: string; pk?: boolean; auto?: boolean; computed?: boolean }

export const emptyPend = (): Pend => ({ edits: {}, deletes: new Set(), inserts: [] })
// pendOf is the pending state of result id: its own, or the one empty state all unchanged results share. It has to be
// the same object from render to render: the rows of a query result are worked out from it, and with a fresh one
// every cursor key and every typed character built all rows of the result again. A state is never changed in place.
const noPend: Pend = Object.freeze(emptyPend())
export const pendOf = (m: Record<string, Pend>, id: string): Pend => m[id] ?? noPend
export const pendCount = (p: Pend | undefined) => (p ? Object.keys(p.edits).length + p.deletes.size + p.inserts.length : 0)
// what to ask before discarding (undo cannot bring the edits back); '' for a single row, which goes without a question
export const discardQuestion = (n: number) => (n > 1 ? `Discard the changes in ${n} rows?` : '')
export const rowsText = (n: number) => (n > 1 ? `${n} rows` : 'row') // for "Delete row", "Delete 3 rows"
export const rowNo = (key: string) => Number(key.slice(1))

// setEdit stores one cell value: on a new row it goes into that row's values, on a server row into edits.
export function setEdit(p: Pend, key: string, col: string, v: Val): Pend {
  if (key[0] === 'n') return { ...p, inserts: p.inserts.map((n) => ('n' + n.id === key ? { ...n, vals: { ...n.vals, [col]: v } } : n)) }
  return { ...p, edits: { ...p.edits, [key]: { ...p.edits[key], [col]: v } } }
}

// editedMap is what the grid shows over the server values: edits plus the new rows' values.
export function editedMap(p: Pend): Edits {
  const m: Edits = { ...p.edits }
  for (const n of p.inserts) m['n' + n.id] = n.vals
  return m
}

// computedNote says why the cells of a generated column take no value, '' for any other column (Grid.fixed in the engine's internal/ui)
export const computedNote = (c: Col | undefined) => (c?.computed ? `${c.name} is a generated column: the server computes its value` : '')

// besideCell is the cell that Tab goes to from (r, c), and Shift+Tab with -1: at the ends of a row the neighbouring one, and never a
// generated column. The row may be one that is not there.
export function besideCell(columns: Col[], r: number, c: number, move: 1 | -1): { r: number; c: number } {
  for (let n = 0; n < columns.length; n++) {
    c += move
    if (c >= columns.length) { c = 0; r++ } else if (c < 0) { c = columns.length - 1; r-- }
    if (!columns[c].computed) break
  }
  return { r, c }
}

// selectedRows: the rows a row action works on. The rows marked with their boxes when there are any (any rows of the page, in the order
// they stand in), else the shift-selected rectangle's, else the cursor row.
export function selectedRows<R extends { key: string }>(rows: R[], range: { r0: number; r1: number } | null, cursor: string | null, marked?: ReadonlySet<string>): R[] {
  if (marked?.size) { const l = rows.filter((r) => marked.has(r.key)); if (l.length) return l } // marks of rows that are gone count for nothing
  return range ? rows.slice(range.r0, range.r1 + 1) : rows.filter((r) => r.key === cursor)
}

// addUnder stages new rows right under the row with the key under, a loaded or a new one, as the terminal does; behind the last row without one.
// What stands under the same loaded row is in the list in the order of the page.
export function addUnder(ins: Insert[], add: Insert[], under?: string | null): Insert[] {
  const isNew = under?.[0] === 'n', i = under ? ins.findIndex((n) => (isNew ? 'n' + n.id : n.under) === under) : -1
  const row = isNew ? ins[i]?.under : under, at = i < 0 ? ins.length : isNew ? i + 1 : i
  return [...ins.slice(0, at), ...(row ? add.map((n) => ({ ...n, under: row })) : add), ...ins.slice(at)]
}
// withNew puts the new rows between the loaded ones; one whose loaded row is not there goes last.
export function withNew<R extends { key: string }>(rows: R[], ins: Insert[], make: (n: Insert) => R): R[] {
  if (!ins.length) return rows
  const by = new Map<string, Insert[]>(), out: R[] = [], placed = new Set<Insert>()
  for (const n of ins) if (n.under) by.set(n.under, [...(by.get(n.under) ?? []), n])
  for (const r of rows) { out.push(r); for (const n of by.get(r.key) ?? []) { out.push(make(n)); placed.add(n) } }
  return [...out, ...ins.filter((n) => !placed.has(n)).map(make)]
}
// rowAbove is the row for the cursor when a step takes the new row it is on away: the one above, which it was made on. undefined when its row stays.
export function rowAbove(rows: { key: string }[], cursor: string | null, next: Pend): string | undefined {
  return cursor?.[0] === 'n' && !next.inserts.some((n) => 'n' + n.id === cursor) ? rows[rows.findIndex((r) => r.key === cursor) - 1]?.key : undefined
}
// inPlace is p with its new rows in the order of the page, which is the order the terminal sends them in.
export function inPlace(p: Pend, rows: { key: string }[]): Pend {
  if (p.inserts.length < 2) return p
  const by = new Map(p.inserts.map((n) => ['n' + n.id, n]))
  return { ...p, inserts: rows.flatMap((r) => by.get(r.key) ?? []) }
}
// storedRow is where a new row that was sent stands among the rows read since, found by the key that was typed; -1 when the server made the key.
export function storedRow(n: Insert, columns: Col[], cells: (string | null)[][]): number {
  const pk = columns.flatMap((c, i) => (c.pk ? [i] : [])), key = pk.map((i) => { const v = n.vals[columns[i].name]; return isRaw(v) ? cellText(v) : v })
  return pk.length && key.every((v) => typeof v === 'string') ? cells.findIndex((r) => pk.every((c, i) => r[c] === key[i])) : -1
}

// toggleMarks marks rows for deletion, or unmarks them when all of them are marked already.
export function toggleMarks(marks: Set<string>, keys: string[]): Set<string> {
  const d = new Set(marks), all = keys.every((k) => d.has(k))
  for (const k of keys) if (all) d.delete(k); else d.add(k)
  return d
}

// toggleDelete: new rows are dropped, server rows are marked (or unmarked).
export function toggleDelete(p: Pend, ...keys: string[]): Pend {
  return { ...p, inserts: p.inserts.filter((n) => !keys.includes('n' + n.id)), deletes: toggleMarks(p.deletes, keys.filter((k) => k[0] !== 'n')) }
}

// Undo and redo are two stacks of earlier states, shared by all result tabs. takeStep pops tab id's latest state from
// one stack, puts the current state on the other and returns the popped one.
export type Step = { id: string; p: Pend }
export function takeStep(from: Step[], to: Step[], id: string, cur: Pend): Pend | undefined {
  const i = from.map((s) => s.id).lastIndexOf(id)
  if (i < 0) return undefined
  to.push({ id, p: cur })
  return from.splice(i, 1)[0].p
}

// leftOver is what is still to send once `sent` was committed: the changes made while it was on its way. A new row that was
// changed after it was sent exists in the database already, so sending it again would add it twice: it is counted in late instead.
export function leftOver(sent: Pend, now: Pend): { p: Pend; late: number } {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const edits: Edits = {}
  for (const [k, set] of Object.entries(now.edits)) {
    if (sent.deletes.has(k)) continue // the row is gone
    const rest = Object.entries(set).filter(([c, v]) => !(sent.edits[k] && c in sent.edits[k] && same(sent.edits[k][c], v)))
    if (rest.length) edits[k] = Object.fromEntries(rest)
  }
  const was = new Map(sent.inserts.map((n) => [n.id, n]))
  return { p: { edits, deletes: new Set([...now.deletes].filter((k) => !sent.deletes.has(k))), inserts: now.inserts.filter((n) => !was.has(n.id)) }, late: now.inserts.filter((n) => was.has(n.id) && !same(was.get(n.id)!.vals, n.vals)).length }
}

// savedPart is the part of sent that a commit saved before it failed: saved has the places of its changes in the request, which
// lists the deletes, the updates and the inserts (dels: the deletes in the order they were sent in).
export function savedPart(sent: Pend, saved: number[], dels: string[] = [...sent.deletes]): Pend {
  const updates = Object.keys(sent.edits).filter((k) => !sent.deletes.has(k)), done = new Set(saved)
  const is = (i: number) => done.has(i)
  return {
    deletes: new Set(dels.filter((_, i) => is(i))),
    edits: Object.fromEntries(updates.filter((_, i) => is(dels.length + i)).map((k) => [k, sent.edits[k]])),
    inserts: sent.inserts.filter((_, i) => is(dels.length + updates.length + i)),
  }
}

// rowsMoved tells which key a server row of a result has in the rows that take their place, found by its primary key; undefined for a row that
// is not among them. sent is what was saved between the two: a key value that was changed names the row by its new value from then on, and
// a row that was deleted is gone, even when a new one has its key.
export function rowsMoved(columns: Col[], old: (string | null)[][], next: (string | null)[][], sent: Pend = noPend): (key: string) => string | undefined {
  const pk = columns.flatMap((c, i) => (c.pk ? [i] : [])), id = (r: Val[]) => JSON.stringify(pk.map((i) => r[i] ?? null))
  const at = new Map(pk.length ? next.map((r, i) => [id(r), 'r' + i]) : [])
  return (k) => {
    const r = k[0] === 'r' ? old[rowNo(k)] : undefined
    return r && !sent.deletes.has(k) ? at.get(id(columns.map((c, i) => sent.edits[k]?.[c.name] ?? r[i]))) : undefined
  }
}

// onNewRows moves changes keyed by row number to the same rows of the reloaded result (rowsMoved); lost counts the rows that are not in it, uncopied the copies whose row is not (moveSources).
export function onNewRows(p: Pend, columns: Col[], old: (string | null)[][], next: (string | null)[][], sent?: Pend): { p: Pend; lost: number; uncopied: number } {
  const to = rowsMoved(columns, old, next, sent)
  const keys = new Set([...Object.keys(p.edits), ...p.deletes]), { inserts, lost: uncopied } = moveSources(p.inserts, to)
  return {
    p: { edits: Object.fromEntries(Object.entries(p.edits).flatMap(([k, v]) => (to(k) ? [[to(k)!, v]] : []))), deletes: new Set([...p.deletes].flatMap((k) => to(k) ?? [])), inserts },
    lost: [...keys].filter((k) => !to(k)).length,
    uncopied,
  }
}

// dupVals: the values of a duplicated row. What the server fills by itself (an auto increment key) is left out;
// any other key is copied, so sending fails until the user has changed it. A NULL stays NULL, but a field that doc (the
// row's document, ResultData.docs) does not hold only reads as one: the copy must not get it. kind: what the cell of a column is where its text does not say it.
export function dupVals(columns: Col[], cells: (string | null)[], edited: Record<string, Val> | undefined, shown: (v: Val | undefined, server: string | null) => string | null, doc?: string, kind?: (i: number) => Kind): Record<string, Val> {
  const vals: Record<string, Val> = {}
  let has: object | undefined
  try { has = doc ? JSON.parse(doc) : undefined } catch { /* not a document */ }
  columns.forEach((c, i) => {
    if (c.auto) return
    const v = held(edited?.[c.name], cells[i] ?? null, kind?.(i), shown)
    if (v === null && has && !Object.hasOwn(has, c.name) && !(edited && c.name in edited)) return
    vals[c.name] = v === null ? { $: 'null' } : v
  })
  return vals
}

// wholeRows finds rows that were read without the hidden columns in the same page read with all of them (WholeRows in the engine's
// internal/db/wholerow.go): the index of each, or -1 when no row has its values any more, or several have that differ in a hidden column.
export function wholeRows(columns: Col[], rows: (string | null)[][], full: { columns: Col[]; cells: (string | null)[][] }): number[] {
  const place = columns.map((c) => full.columns.findIndex((f) => f.name === c.name)), id = (r: (string | null)[]) => JSON.stringify(r.map((v) => v ?? null))
  const found = new Map<string, number>()
  full.cells.forEach((r, i) => {
    const k = id(place.map((p) => r[p])), j = found.get(k)
    found.set(k, j !== undefined && (j < 0 || id(full.cells[j]) !== id(r)) ? -1 : i)
  })
  return rows.map((r) => found.get(id(columns.map((_, i) => r[i]))) ?? -1)
}

// insertsBody: rowOf is the row number a key has in the result that is sent along, below 0 = it is not in it.
export const insertsBody = (ins: Insert[], rowOf: (key: string) => number) => ({
  inserts: ins.map((n) => n.vals),
  like: ins.some((n) => n.like) ? ins.map((n) => n.like ?? '') : undefined,
  from: ins.some((n) => n.from) ? ins.map((n) => (n.from ? rowOf(n.from) : -1)) : undefined,
})
// moveSources gives the new rows the new keys of the rows they stand under, and the copies those of the rows behind them, after a reload; to answers undefined for a row that is not loaded
// any more. lost counts those: such a copy is sent as the text it shows.
export function moveSources(ins: Insert[], to: (key: string) => string | undefined): { inserts: Insert[]; lost: number } {
  const moves = (k?: string) => !!k && to(k) !== k
  const inserts = ins.map((n) => (moves(n.from) || moves(n.under) ? { ...n, ...(n.from && { from: to(n.from) }), ...(n.under && { under: to(n.under) }) } : n))
  return { inserts, lost: inserts.filter((n, i) => ins[i].from && !n.from).length }
}
export const lostSources = (n: number) => `The row behind ${n === 1 ? 'a copy' : `${n} copies`} is no longer loaded: check binary values and numbers in it before you send it`

// The key of a list on Redis is the place of an element (db.PlaceKey in the engine): another client that adds one gives it to another
// element, and a change must not follow it there. elements has what stands at each place, by row key; undefined where a key is a name.
export type Elements = Record<string, string>
const MASKED = '••••••' // db.Masked: it says nothing about what is behind it
export function elements(dialect: string, res: { columns: Col[]; cells: (string | null)[][] } | undefined): Elements | undefined {
  if (dialect !== 'redis' || !res?.columns.some((c) => c.pk && c.name === 'index')) return undefined
  const key = (cells: (string | null)[]) => 'r' + JSON.stringify(res.columns.flatMap((c, i) => (c.pk ? [cells[i] ?? null] : [])))
  return Object.fromEntries(res.cells.map((cells) => [key(cells), res.columns.some((c) => !c.pk) ? JSON.stringify(cells) : MASKED])) // the value can be a hidden column
}
// sameElement: the row k is still the one that the change was made on
export const sameElement = (was: Elements | undefined, now: Elements | undefined, k: string) => !now || (was?.[k] !== undefined && was[k] === now[k] && !now[k].includes(MASKED))

export const DROP_ROW_EDITS = 'manydb:drop-row-edits' // window event, detail = the table: its tabs drop their unsent row edits, which the user agreed to
// goneColumns: the columns of p's values that the rows, read again, do not have any more
export const goneColumns = (p: Pend, columns: string[]): string[] => [...new Set([...Object.values(p.edits), ...p.inserts.map((n) => n.vals)].flatMap(Object.keys))].filter((c) => !columns.includes(c)).sort()
export const withoutColumns = (e: Edits, gone: string[]): Edits => Object.fromEntries(Object.entries(e).flatMap(([k, set]) => { const l = Object.entries(set).filter(([c]) => !gone.includes(c)); return l.length ? [[k, Object.fromEntries(l)]] : [] }))
// what a reload says about the edits it had no place for ('' when all have one), in the words of the terminal (droppedEdits in internal/ui)
export function droppedEdits(rows: number, columns: string[]): string {
  const what = [rows > 0 && 'pending changes to rows that moved or are gone were dropped', columns.length > 0 && `pending values of ${columns.join(', ')} were dropped: the rows have no such column now`].filter(Boolean)
  return what.length ? `The table was reloaded: ${what.join('; ')}` : ''
}

// newerValues says which staged changes stand on another value now than they were made on, after their rows were read again ('' = none); the
// words are the terminal's (newerValues in internal/ui). was and now give the cells of a row by its key, before and after.
export function newerValues(p: Pend, columns: Col[], was: (key: string) => (string | null)[] | undefined, now: (key: string) => (string | null)[] | undefined): string {
  const short = (v: string | null) => { const s = v === null ? 'NULL' : v.replace(/\s+/g, ' '), r = [...s]; return r.length > 40 ? r.slice(0, 39).join('') + '…' : s }
  const text = (v: Val) => (v === null || typeof v !== 'object' ? short(v === null ? null : String(v)) : isRaw(v) ? short(cellText(v)) : '$expr' in v ? short(String(v.$expr)) : v.$ === 'null' ? 'NULL' : v.$ === 'default' ? 'DEFAULT' : '')
  const out: string[] = []
  for (const k of new Set([...p.deletes, ...Object.keys(p.edits)])) {
    const a = was(k), b = now(k), gone = p.deletes.has(k)
    if (!a || !b) continue
    columns.forEach((c, i) => {
      const x = a[i] ?? null, y = b[i] ?? null
      if ((!gone && !(c.name in p.edits[k])) || x === y || y?.includes(MASKED)) return
      const key = columns.flatMap((d, j) => (d.pk ? [`${d.name}=${short(b[j] ?? null)}`] : [])).join(', ')
      out.push(`${c.name} of ${key} is ${short(y)} now (it was ${short(x)})${gone ? ', and the row is still marked to be deleted' : `, yours is ${text(p.edits[k][c.name])}`}`)
    })
  }
  return out.length ? `Reloaded: ${out[0]}${out.length > 1 ? ` (and ${out.length - 1} more)` : ''}` : ''
}

// deleteOrder is the order planBody sends the deletes in
export const deleteOrder = (p: Pend) => [...p.deletes].sort((a, b) => rowNo(a) - rowNo(b))

// planBody is the POST .../plan request: the PK values the user saw ride along so the server rejects a stale snapshot.
export function planBody(resultId: string | undefined, columns: Col[], cells: (string | null)[][], p: Pend) {
  const keyOf = (k: string) => {
    const row = cells[rowNo(k)] ?? []
    return Object.fromEntries(columns.flatMap((c, i) => (c.pk ? [[c.name, row[i] ?? '']] : [])))
  }
  const dels = deleteOrder(p)
  return {
    resultId,
    updates: Object.entries(p.edits).filter(([k]) => !p.deletes.has(k)).map(([k, set]) => ({ row: rowNo(k), set, key: keyOf(k) })),
    deletes: dels.map(rowNo),
    deleteKeys: dels.map(keyOf),
    ...insertsBody(p.inserts, rowNo),
  }
}

// The actions that read or change the rows of a grid; the terminal has the same list (onRows in internal/ui/workspace.go).
const ON_ROWS = new Set(['add_row', 'duplicate_rows', 'delete_rows', 'set_value', 'paste_rows', 'paste_cells', 'copy_rows', 'copy_cells', 'copy_rows_as', 'copy_cells_as', 'copy_column',
  'column_menu', 'quick_look', 'find', 'undo', 'redo', 'commit', 'discard'])
// rowsAway refuses such an action while something else is shown in place of the rows (away, "" = the rows are there): it would copy or
// change a row that nobody sees. preview shows the SQL, so it stays. back is the button or the choice that shows the rows again.
export const rowsAway = (action: string, away: string, back: string, pending: number) =>
  away && ON_ROWS.has(action) && (pending > 0 || (action !== 'commit' && action !== 'discard')) ? `The ${away} is shown, not the rows: ${back} goes back to them` : ''
