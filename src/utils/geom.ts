// The text of a geometry (SRID=4326;POINT(1 2)) is written and read by the engine alone (db.WKT, db.EditedValue), so that it is the same in the
// terminal. A result has it beside its cells, which hold the bytes: ResultData.shown, by row and column.
import type { Val } from './api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { cellText, isRaw } from './rawtext.ts'

export type Shown = Record<number, Record<number, string>>

// addShown adds b, the texts (or the marks, see rawtext.ts) of the rows that come after the first n, to a: in place, a result can arrive in a thousand parts
export function addShown<T>(a: Record<number, T> | undefined, n: number, b: Record<number, T> | undefined): Record<number, T> | undefined {
  if (!b) return a
  const out = a ?? {}
  for (const [i, row] of Object.entries(b)) out[n + Number(i)] = row
  return out
}

type Row = { cells: (string | null)[]; geom?: Record<number, string> }
// copiedGeom: a new row that is the copy of src shows the geometries it still has from it as src does
export function copiedGeom(columns: { name: string }[], vals: Record<string, Val>, src: Row | undefined): Record<number, string> | undefined {
  const textOf = (v: Val | undefined) => (isRaw(v) ? cellText(v) : v)
  const same = Object.entries(src?.geom ?? {}).filter(([i]) => textOf(vals[columns[Number(i)]?.name]) === src!.cells[Number(i)])
  return same.length ? Object.fromEntries(same) : undefined
}

// geomText is the text of cell i of a row that holds val; undefined when it is no geometry, or was changed: what was typed shows as it was typed
export const geomText = (row: Row & { state?: string }, i: number, val: string | null): string | undefined =>
  row.geom && (row.state === 'new' || val === row.cells[i]) ? row.geom[i] : undefined

// rowGeom is geomText for all of a row
export function rowGeom(row: Row & { state?: string } | undefined, shown: (i: number) => string | null): Record<number, string> | undefined {
  return row?.geom && Object.fromEntries(Object.keys(row.geom).flatMap((i) => { const t = geomText(row, Number(i), shown(Number(i))); return t === undefined ? [] : [[i, t]] }))
}

// isCutGeom: a very long text comes as its start. The engine refuses it as a value.
export const isCutGeom = (t: string) => t.endsWith('…')
