// "Copy as" formats for rows and cells, shared by the data grid and query results.
import type { Meta, ResultCol } from './api'

export const COPY_FORMATS = ['Plain', 'JSON', 'HTML', 'Markdown Table', 'CSV', 'CSV with Header', 'INSERT Statement'] as const
export type CopyFormat = (typeof COPY_FORMATS)[number]
type Cells = (string | null)[][]

// clipCell is a cell's text on the clipboard: a value that a spreadsheet would run as a formula gets a ' in front, a number
// stays a number. The same rule as clipCell in the terminal (export.Neutralize). A value that has the ' already gets one
// more, so that unclipCell, for the app's own paste, always gives back the value that was copied.
const FORMULA = /^'*[=+\-@\t\r]/
const isNumber = (s: string) => /^[+-]?((\d+\.?\d*|\.\d+)(e[+-]?\d+)?|inf(inity)?)$/i.test(s.trim())
export const clipCell = (v: string | null) => (v === null ? 'NULL' : FORMULA.test(v) && !isNumber(v) ? "'" + v : v)
export const unclipCell = (s: string) => (s[0] === "'" && FORMULA.test(s) ? s.slice(1) : s)

// A row as the CSV export writes it: NULL is null_as, a number of a column with decimals gets the decimal separator (export.CSVDecimal). types is
// missing for the line of names. The same rule as export.CSVField: quote_mode "always" quotes every non-empty field, otherwise only fields that need it
const DECIMALS = /numeric|decimal|number|money|float|double|real/i
const csvLine = (cells: (string | null)[], c: Meta['config']['csv'], types?: string[]) => {
  const q = c.Quote || '"', d = c.Delimiter || ','
  if (cells.length === 1 && !(cells[0] ?? c.NullAs)) return q + q // an empty line is no row when it is read again
  return cells.map((v, i) => {
    const t = v === null ? c.NullAs ?? '' : c.Decimal && DECIMALS.test(types?.[i] ?? '') && isNumber(v) ? v.replace('.', c.Decimal) : clipCell(v)
    return (c.QuoteMode === 'always' && t !== '') || t.includes(d) || t.includes(q) || /[\r\n]/.test(t) ? q + t.split(q).join(q + q) + q : t
  }).join(d)
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const md = (s: string | null) => (s ?? 'NULL').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

// The app's last copy of grid cells: when the clipboard still holds that text, a paste gives those cells back, whatever is in them. The terminal
// does the same (lastClip in internal/ui/grid.go).
let last: { text: string; cells: Cells } | null = null
const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '') // a clipboard may change the line breaks
export function keepCopy(text: string, cells: Cells): string { last = { text: norm(text), cells }; return text }
export const readClip = (text: string): Cells => (last && norm(text) === last.text ? last.cells : parseTabs(text))

// withoutHeader leaves out a first row that is the names of the grid's first columns: the header line of "CSV with Header" is not a row to insert.
// The rule of the terminal (PasteRows and isHeader in internal/ui/grid.go); one row alone is always data.
export const withoutHeader = (rows: Cells, names: string[]): Cells =>
  rows.length > 1 && rows[0].length <= names.length && rows[0].every((v, i) => v === names[i]) ? rows.slice(1) : rows

// tabField is a cell in tab separated text. A value with a tab or a line break in it, or one that starts with a quote, is quoted as spreadsheets do,
// and so is the word NULL, which without quotes is a real NULL (clipWord of the terminal, internal/ui/grid.go).
const tabField = (v: string | null) => { const t = clipCell(v); return /^"|[\t\r\n]/.test(t) || v === 'NULL' ? '"' + t.replace(/"/g, '""') + '"' : t }

// plainText is rows as tab separated text, which a paste reads back as the same cells. One value alone is copied as it is.
export function plainText(rows: Cells): string {
  if (rows.length === 1 && rows[0].length === 1) return keepCopy(clipCell(rows[0][0]), rows)
  return keepCopy(rows.map((r) => r.map(tabField).join('\t')).join('\n'), rows)
}

// parseTabs reads such text back (parseTabs of the terminal, internal/ui/grid.go): split at tabs only, a comma in a name must not split it. A field
// quoted as a whole is unquoted; a quote inside a field is text. NULL without quotes is null.
export function parseTabs(text: string): Cells {
  const recs: Cells = []
  let rec: (string | null)[] = [], rest = text.replace(/\r\n/g, '\n').replace(/\n+$/, '') // every trailing blank line, or each becomes an empty row
  if (!rest) return []
  for (;;) {
    const q = /^"((?:[^"]|"")*)"(?=[\t\n]|$)/.exec(rest), raw = q ? q[0] : /^[^\t\n]*/.exec(rest)![0]
    rec.push(raw === 'NULL' ? null : unclipCell(q ? q[1].replace(/""/g, '"') : raw))
    const sep = rest[raw.length]
    rest = rest.slice(raw.length + 1)
    if (sep !== '\t') { recs.push(rec); rec = [] }
    if (sep === undefined) return recs
  }
}

export function formatRows(fmt: CopyFormat, cols: ResultCol[], rows: Cells, csv: Meta['config']['csv'], dialect: string, table = 'table_name'): string {
  const names = cols.map((c) => c.name)
  const nl = csv.LineBreak || '\n', types = cols.map((x) => x.type ?? '')
  switch (fmt) {
    case 'Plain': return plainText(rows)
    // written by hand: an object would move integer-like column names ("2024") to the front
    case 'JSON': return rows.length ? `[\n${rows.map((r) => `  {\n${names.map((n, i) => `    ${JSON.stringify(n)}: ${JSON.stringify(r[i] ?? null)}`).join(',\n')}\n  }`).join(',\n')}\n]` : '[]'
    case 'HTML': return `<table>\n<tr>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>\n${rows.map((r) => `<tr>${r.map((v) => `<td>${v === null ? '' : esc(v)}</td>`).join('')}</tr>`).join('\n')}\n</table>`
    case 'Markdown Table': return [`| ${names.map(md).join(' | ')} |`, `| ${names.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(md).join(' | ')} |`)].join('\n')
    case 'CSV': return keepCopy(rows.map((r) => csvLine(r, csv, types)).join(nl), rows)
    case 'CSV with Header': return keepCopy([csvLine(names, csv), ...rows.map((r) => csvLine(r, csv, types))].join(nl), [names, ...rows])
    case 'INSERT Statement': {
      const q = (id: string) => (dialect === 'mssql' ? '[' + id.replace(/]/g, ']]') + ']'
        : dialect === 'bigquery' ? '`' + id.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`'
        : dialect === 'mysql' || dialect === 'mariadb' || dialect === 'clickhouse' ? '`' + id.replace(/`/g, '``') + '`' : '"' + id.replace(/"/g, '""') + '"')
      const bs = dialect === 'mysql' || dialect === 'mariadb' || dialect === 'clickhouse' || dialect === 'snowflake' || dialect === 'bigquery' || dialect === 'influxql' // these read \ as an escape, like db.Bind
      const lit = (v: string | null) => (v === null ? 'NULL' : (dialect === 'mssql' && /[^\0-\x7f]/.test(v) ? "N'" : "'") + (bs ? v.replace(/\\/g, '\\\\') : v).replace(/'/g, "''") + "'") // without the N, SQL Server reads the text in the database's code page
      const text = (v: string | null) => (dialect === 'bigquery' && v !== null ? "'" + v.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + "'" : lit(v)) // '' does not escape a quote there, and a string is one line
      return rows.map((r) => `INSERT INTO ${q(table)} (${names.map(q).join(', ')}) VALUES (${r.map(text).join(', ')});`).join('\n')
    }
  }
}

// a refused write (no permission, no secure context) says what to do instead of the browser's DOM text
const NO_COPY = 'Could not copy to the clipboard. Select the text and copy it yourself.'
export const copyText = (t: string) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => { throw Object.assign(new Error(NO_COPY), { toString: () => NO_COPY }) }) // callers show String(e) or e.message

// copiedColumn is what is said after Copy all column values: how many, and where the rest is when only a part is loaded
export const copiedColumn = (n: number, column: string, more: string) => `Copied ${more ? 'only the loaded ' : ''}${n.toLocaleString()} value${n === 1 ? '' : 's'} of ${column}${more ? `: ${more}` : ''}`
