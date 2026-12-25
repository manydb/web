// Copy the selected cell rectangle in any of the seven "Copy as" formats, and a whole column.
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { formatRows, plainText, type CopyFormat } from './copy.ts'
import type { Meta, ResultCol } from './api'
import type { Cell } from './rawtext'

export type Rect = { r0: number; r1: number; c0: number; c1: number }
// the shift-selected rectangle, else the one cursor cell
export const rectOf = (range: Rect | null | undefined, row: number, col: number): Rect => range ?? { r0: row, r1: row, c0: col, c1: col }
export const rectSize = (r: Rect) => (r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1)

// cell(r, c) is the value as shown (edits applied), null = NULL
export function cellsAs(fmt: CopyFormat, rect: Rect, cols: ResultCol[], cell: (r: number, c: number) => Cell, csv: Meta['config']['csv'], dialect: string, table?: string): string {
  const sub = cols.slice(rect.c0, rect.c1 + 1)
  const rows: Cell[][] = []
  for (let r = rect.r0; r <= rect.r1; r++) rows.push(sub.map((_, i) => cell(r, rect.c0 + i)))
  return formatRows(fmt, sub, rows, csv, dialect, table)
}

// one value per line, quoted where Copy cells quotes it: a value with a line break in it is one value for the paste too
export function columnText(n: number, c: number, cell: (r: number, c: number) => Cell, type?: string, dialect?: string): string {
  const out: Cell[][] = []
  for (let r = 0; r < n; r++) out.push([cell(r, c)])
  return plainText(out, [type], dialect)
}

// columnIds names each result column once: a join returns two "id" columns, the second is "id (2)". A column without a name
// (SELECT count(*) on SQL Server) is "(no name)": an empty id means no column, or any. The grid,
// its sort and its menus address columns by these, so an action never lands on the first column of that name.
export function columnIds(names: string[]): string[] {
  const used = new Set(names), seen = new Set<string>()
  return names.map((name) => {
    const n = name || '(no name)'
    let id = n
    for (let k = 2; seen.has(id) || (!name && used.has(id)); k++) if (!used.has(`${n} (${k})`)) id = `${n} (${k})`
    seen.add(id)
    return id
  })
}
