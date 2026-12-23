// normItem: the server sends cells/columns as null for a failed statement; the result tabs always hold arrays.
export const normItem = <T extends { cells?: unknown[] | null; columns?: unknown[] | null }>(x: T): T => ({ ...x, cells: x.cells ?? [], columns: x.columns ?? [] })

// startsWith: whether the rows of a second run begin with old, the ones of the first.
export const startsWith = (rows: (string | null)[][], old: (string | null)[][]): boolean =>
  rows.length >= old.length && old.every((r, i) => r.length === rows[i].length && r.every((c, j) => c === rows[i][j]))

// stmtAt picks the statement around offset from POST /split ranges, like db.StatementAt: the one holding it, else the last one before it, else the first.
export function stmtAt(ranges: [number, number][], offset: number): [number, number] | null {
  let prev: [number, number] | null = null
  for (const r of ranges) {
    if (offset >= r[0] && offset <= r[1]) return r
    if (r[1] < offset) prev = r
  }
  return prev ?? ranges[0] ?? null
}

const NUMBER = /^\s*([-+]?)(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i
// compareValues orders cell values: NULL first, two numbers by value (exactly: 9007199254740993 comes after ...992), anything else as text.
export function compareValues(x: string | null, y: string | null): number {
  if (x === y) return 0
  if (x === null) return -1
  if (y === null) return 1
  const a = NUMBER.exec(x), b = NUMBER.exec(y)
  if (!a || !b) return x.localeCompare(y, undefined, { numeric: true })
  const d = Number(x) - Number(y)
  if (d || a[3] || b[3]) return d || 0 // an exponent: the double is what there is to compare
  // equal as doubles: compare the digits, both sides at the same scale
  const [ai, af = ''] = a[2].split('.'), [bi, bf = ''] = b[2].split('.'), scale = Math.max(af.length, bf.length)
  const n = (sign: string, i: string, f: string) => BigInt(i + f.padEnd(scale, '0')) * (sign === '-' ? -1n : 1n)
  const p = n(a[1], ai, af), q = n(b[1], bi, bf)
  return p < q ? -1 : p > q ? 1 : 0
}

// pinIdOf names a query tab's own connection on the server. Two browser tabs can show the same session and both have a "Query 1",
// so the name carries a part made once per page: otherwise they would share one connection, and a COMMIT in one would commit the other's work.
const PAGE = Math.random().toString(36).slice(2, 10)
export const pinIdOf = (tabKey: string, page = PAGE) => `${tabKey.replace(/[^A-Za-z0-9_-]/g, '_')}_${page}`

// rowOrder is the keys of rows in their order as one string, worked out once per array. The grid asks for it on every
// render (each cursor key and scroll step) to notice re-ordered rows; rows arrays are replaced, never changed in
// place, so the array itself tells whether the answer is still good. Building it anew each time made a key press in
// a 100,000-row result cost twenty times what it costs in a small one.
const orders = new WeakMap<object, string>()
export function rowOrder(rows: readonly { key: string }[]): string {
  let o = orders.get(rows)
  if (o === undefined) { o = rows.map((r) => r.key).join('\x00'); orders.set(rows, o) }
  return o
}
