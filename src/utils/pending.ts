// Pending grid changes (edits, deletes, new rows) and the /plan request they become. Pure, so it can be tested without a browser.
// Rows are keyed 'r<index>' for a row the server returned and 'n<id>' for a new one. Query results use this; the table tab keeps its own PK-keyed copy.
import type { Val } from './api'

export type Edits = Record<string, Record<string, Val>>
export type Insert = { id: number; vals: Record<string, Val>; like?: string } // like: the document this row is a copy of, for the types its text does not show
export type Pend = { edits: Edits; deletes: Set<string>; inserts: Insert[] }
type Col = { name: string; pk?: boolean; auto?: boolean }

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

// selectedRows: the rows a row action works on. The rows marked with their boxes when there are any (any rows of the page, in the order
// they stand in), else the shift-selected rectangle's, else the cursor row.
export function selectedRows<R extends { key: string }>(rows: R[], range: { r0: number; r1: number } | null, cursor: string | null, marked?: ReadonlySet<string>): R[] {
  if (marked?.size) { const l = rows.filter((r) => marked.has(r.key)); if (l.length) return l } // marks of rows that are gone count for nothing
  return range ? rows.slice(range.r0, range.r1 + 1) : rows.filter((r) => r.key === cursor)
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

// onNewRows moves changes keyed by row number to the same rows of the reloaded result, found by their primary key; lost counts the rows that are not in it.
export function onNewRows(p: Pend, columns: Col[], old: (string | null)[][], next: (string | null)[][]): { p: Pend; lost: number } {
  const pk = columns.flatMap((c, i) => (c.pk ? [i] : [])), id = (r: (string | null)[] | undefined) => JSON.stringify(pk.map((i) => r?.[i] ?? null))
  const at = new Map(pk.length ? next.map((r, i) => [id(r), 'r' + i]) : [])
  const to = (k: string) => at.get(id(old[rowNo(k)]))
  const keys = new Set([...Object.keys(p.edits), ...p.deletes])
  return {
    p: { edits: Object.fromEntries(Object.entries(p.edits).flatMap(([k, v]) => (to(k) ? [[to(k)!, v]] : []))), deletes: new Set([...p.deletes].flatMap((k) => to(k) ?? [])), inserts: p.inserts },
    lost: [...keys].filter((k) => !to(k)).length,
  }
}

// dupVals: the values of a duplicated row. What the server fills by itself (an auto increment key) is left out;
// any other key is copied, so sending fails until the user has changed it. A NULL stays NULL, but a field that doc (the
// row's document, ResultData.docs) does not hold only reads as one: the copy must not get it.
export function dupVals(columns: Col[], cells: (string | null)[], edited: Record<string, Val> | undefined, shown: (v: Val | undefined, server: string | null) => string | null, doc?: string): Record<string, Val> {
  const vals: Record<string, Val> = {}
  let has: object | undefined
  try { has = doc ? JSON.parse(doc) : undefined } catch { /* not a document */ }
  columns.forEach((c, i) => {
    if (c.auto) return
    const v = shown(edited?.[c.name], cells[i] ?? null)
    if (v === null && has && !Object.hasOwn(has, c.name) && !(edited && c.name in edited)) return
    vals[c.name] = v === null ? { $: 'null' } : v
  })
  return vals
}

export const insertsBody = (ins: Insert[]) => ({ inserts: ins.map((n) => n.vals), like: ins.some((n) => n.like) ? ins.map((n) => n.like ?? '') : undefined })

// planBody is the POST .../plan request: the PK values the user saw ride along so the server rejects a stale snapshot.
export function planBody(resultId: string | undefined, columns: Col[], cells: (string | null)[][], p: Pend) {
  const keyOf = (k: string) => {
    const row = cells[rowNo(k)] ?? []
    return Object.fromEntries(columns.flatMap((c, i) => (c.pk ? [[c.name, row[i] ?? '']] : [])))
  }
  const dels = [...p.deletes].sort((a, b) => rowNo(a) - rowNo(b))
  return {
    resultId,
    updates: Object.entries(p.edits).filter(([k]) => !p.deletes.has(k)).map(([k, set]) => ({ row: rowNo(k), set, key: keyOf(k) })),
    deletes: dels.map(rowNo),
    deleteKeys: dels.map(keyOf),
    ...insertsBody(p.inserts),
  }
}
