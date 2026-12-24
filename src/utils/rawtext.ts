// A text that is not UTF-8 (SQLite and ClickHouse take one). The server sends it as \x and hex digits, as binary data, and marks the cell
// (ResultData.notText, cellMarks in the engine's internal/web): a text can read the same. What a copy, a new row or a staged change holds of it is
// RawText, which goes back to the server as those bytes.
import type { Val } from './api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { bytesOfHex, isBinCell, textOf } from './binary.ts'

export type RawText = { $text: string } // hex digits
export type Cell = string | null | RawText
export type Marks = Record<number, number[]> // the columns of the marked cells, by row

export const isRaw = (v: Val | undefined): v is RawText => typeof v === 'object' && v !== null && '$text' in v
export const cellText = (v: Cell): string | null => (isRaw(v) ? '\\x' + v.$text : v)
// held is what a cell holds: ed is its staged value, server what the server sent, marked whether that is such a text; shown is the text of any other staged value
export const held = (ed: Val | undefined, server: string | null, marked: boolean | undefined, shown: (v: Val | undefined, server: string | null) => string | null): Cell =>
  isRaw(ed) ? ed : ed === undefined && marked && server !== null ? { $text: server.slice(2) } : shown(ed, server)
// typedOver is what was typed (or loaded from a file) in the place of old: there hex digits are the bytes of a text
export function typedOver(old: Cell, v: Val): Val {
  if (!isRaw(old) || typeof v !== 'string' || !isBinCell(v)) return v
  const t = textOf(bytesOfHex(v.slice(2))!)
  return t === null || t.startsWith('\\x') ? { $text: v.slice(2) } : t
}
