// Values whose text does not say what they are. A text that is not UTF-8 (SQLite and ClickHouse take one) comes from the server as \x and hex
// digits, as binary data does, and ResultData.notText marks its cell. In SQLite any column can hold binary data, and a BLOB column a text such
// as \x00ff: ResultData.isText marks a text that can read like binary data (cellMarks in the engine's internal/web). What a copy, a new row or a
// staged change holds of such a cell is RawText, which goes back to the server as those bytes.
import type { Val } from './api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { bytesOfHex, hexOfBytes, isBinCell, textOf } from './binary.ts'

export type RawText = { $text: string } | { $bytes: string } // hex digits, of a text or of binary data
export type Cell = string | null | RawText
export type Marks = Record<number, number[]> // the columns of the marked cells, by row
export type Kind = 'notText' | 'text' | 'bytes' | undefined // what a cell of the server is where its text does not say it; undefined = its text and its column do

export const isRaw = (v: Val | undefined): v is RawText => typeof v === 'object' && v !== null && ('$text' in v || '$bytes' in v)
const utf8Of = (v: RawText) => ('$text' in v ? textOf(bytesOfHex(v.$text)!) : null)
// notUTF8: v is a text that is shown by its bytes
export const notUTF8 = (v: Val | undefined): v is { $text: string } => isRaw(v) && '$text' in v && utf8Of(v) === null
export const cellText = (v: Cell): string | null => (!isRaw(v) ? v : '$bytes' in v ? '\\x' + v.$bytes : utf8Of(v) ?? '\\x' + v.$text)
const asText = (s: string): RawText => ({ $text: hexOfBytes(new TextEncoder().encode(s), '') })

type Marked = { cells: (string | null)[]; notText?: number[]; isText?: number[] }
// kindOf is the kind of cell i of a row; server is its text when the row has only the start of it
export function kindOf(dialect: string, r: Marked, i: number, server = r.cells[i] ?? null): Kind {
  if (r.notText?.includes(i)) return 'notText'
  if (dialect !== 'sqlite') return undefined
  return r.isText?.includes(i) ? 'text' : isBinCell(server) ? 'bytes' : undefined
}
// held is what a cell holds: ed is its staged value, server what the server sent, of that kind; shown is the text of any other staged value
export function held(ed: Val | undefined, server: string | null, kind: Kind, shown: (v: Val | undefined, server: string | null) => string | null): Cell {
  if (isRaw(ed)) return ed
  if (ed !== undefined || !kind || server === null) return shown(ed, server)
  return kind === 'text' ? asText(server) : kind === 'bytes' ? { $bytes: server.slice(2) } : { $text: server.slice(2) }
}
// typedOver is what was typed (or loaded from a file) in the place of old: the text that old shows is no other value, and over a text that is not
// UTF-8 hex digits are the bytes of a text
export function typedOver(old: Cell, v: Val): Val {
  if (!isRaw(old) || typeof v !== 'string') return v
  if (v === cellText(old)) return old
  if (!notUTF8(old) || !isBinCell(v)) return v
  const t = textOf(bytesOfHex(v.slice(2))!)
  return t === null || t.startsWith('\\x') ? { $text: v.slice(2) } : t
}

// The types whose cells are bytes where they read \x and hex digits: binaryType in internal/db/format.go
export const BINARY = /^((tiny|medium|long)?blob|(var)?binary|bytea|bytes|image|(long )?raw)\b/i
// mixes: a column of this type holds bytes, and can hold a text too
const mixes = (dialect: string, type: string | undefined) => dialect === 'sqlite' && BINARY.test(type ?? '')
const readsBinary = (s: string) => /^\\+x/.test(s) && isBinCell(s.replace(/^\\+/, '\\'))
// clipTexts is the text of cells for the clipboard, where binary data is \x and hex digits. In a BLOB column of SQLite a text can read the same: it
// gets one more backslash, as in a CSV export, which the paste of another manydb takes away. The same rule as clipMarked in the terminal.
export const clipTexts = (dialect: string, types: (string | undefined)[], row: Cell[]): (string | null)[] =>
  row.map((v, i) => { const t = cellText(v); return t !== null && !(isRaw(v) && '$bytes' in v) && mixes(dialect, types[i]) && (isRaw(v) ? !notUTF8(v) : t.startsWith('\\\\')) && readsBinary(t) ? '\\' + t : t })
// pasted is a pasted cell as it is staged in a column of this type. In SQLite, where any column takes any kind of value, a copied cell stays the
// text or the bytes it is; elsewhere the type of the column says what its text is.
export function pasted(dialect: string, type: string | undefined, v: Cell): Val {
  if (v === null) return { $: 'null' }
  if (isRaw(v)) return dialect === 'sqlite' || notUTF8(v) ? v : cellText(v)
  return mixes(dialect, type) && v.startsWith('\\\\') && readsBinary(v) ? asText(v.slice(1)) : v
}
