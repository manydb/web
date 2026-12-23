// Which columns sit flush right, like a ledger. Free of React, so the tests import it as it is.

// by the type: the names are the drivers' own
const NUMERIC = /^(small|big|tiny|medium|u)?int|^int\d|numeric|decimal|float|double|real|money|serial|^number|^dec\b|^fixed|^uint/i
const ES_NUMERIC = /^((unsigned_)?long|short|byte|(half|scaled)_float)$/ // Elasticsearch's own; in lower case only, for Oracle's LONG is text
export const isNumeric = (type: string) => NUMERIC.test(type) || ES_NUMERIC.test(type)

// by the values: a computed column (count(*), round(sum(x)) in SQLite) comes without a type
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i
/** numericColumn: column i of the loaded rows holds numbers, by its type, or without one because every value that is not NULL is a number (and there is one). */
export function numericColumn(type: string, i: number, rows: { cells: (string | null)[]; state?: string }[]): boolean {
  if (type) return isNumeric(type)
  let some = false
  for (const r of rows) {
    const v = r.cells[i]
    if (r.state === 'new' || v === null || v === undefined) continue // a new row has no values of the server's yet
    if (!NUMBER.test(v)) return false
    some = true
  }
  return some
}
