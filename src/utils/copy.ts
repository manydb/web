// "Copy as" formats for rows and cells, shared by the data grid and query results.
import type { Meta, ResultCol } from './api'
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { BINARY, cellText, clipTexts, isRaw, notUTF8, type Cell } from './rawtext.ts'
// @ts-ignore: as above
import { isBinCell } from './binary.ts'

export const COPY_FORMATS = ['Plain', 'JSON', 'HTML', 'Markdown Table', 'CSV', 'CSV with Header', 'INSERT Statement'] as const
export type CopyFormat = (typeof COPY_FORMATS)[number]
type Cells = Cell[][] // a text that is not UTF-8 stays one for the app's own paste; in the copied text it is \x and hex digits
type Texts = (string | null)[][]
const texts = (rows: Cells): Texts => rows.map((r) => r.map(cellText))

// clipCell is a cell's text on the clipboard: a value that a spreadsheet would run as a formula gets a ' in front, a number
// stays a number. The same rule as clipCell in the terminal (export.Neutralize). A value that has the ' already gets one
// more, so that unclipCell, for the app's own paste, always gives back the value that was copied.
const FORMULA = /^'*[=+\-@\t\r]/
const isNumber = (s: string) => /^[+-]?((\d+\.?\d*|\.\d+)(e[+-]?\d+)?|inf(inity)?)$/i.test(s.trim())
export const clipCell = (v: string | null) => (v === null ? 'NULL' : FORMULA.test(v) && !isNumber(v) ? "'" + v : v)
export const unclipCell = (s: string) => (s[0] === "'" && FORMULA.test(s) ? s.slice(1) : s)

// A row as the CSV export writes it: NULL is null_as, a number of a column with decimals gets the decimal separator (export.CSVDecimal). types is
// missing for the line of names. The same rule as export.CSVField: quote_mode "always" quotes every non-empty field, otherwise only fields that need it,
// here also, for a paste, one with a tab, or the text would read as tab separated, and a text that is the word for NULL (null_as)
const DECIMALS = /numeric|decimal|number|money|float|double|real/i
const csvLine = (cells: (string | null)[], c: Meta['config']['csv'], types?: string[]) => {
  const q = c.Quote || '"', d = c.Delimiter || ','
  if (cells.length === 1 && !(cells[0] ?? c.NullAs)) return q + q // an empty line is no row when it is read again
  return cells.map((v, i) => {
    const t = v === null ? c.NullAs ?? '' : c.Decimal && DECIMALS.test(types?.[i] ?? '') && isNumber(v) ? v.replace('.', c.Decimal) : clipCell(v)
    return (c.QuoteMode === 'always' && t !== '') || t.includes(d) || t.includes(q) || /[\t\r\n]/.test(t) || (v !== null && t !== '' && t === c.NullAs) ? q + t.split(q).join(q + q) + q : t
  }).join(d)
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const md = (s: string | null) => (s ?? 'NULL').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

// The app's last copy of grid cells: when the clipboard still holds that text, a paste gives those cells back, whatever is in them. The terminal
// does the same (lastClip in internal/ui/grid.go).
let last: { text: string; cells: Cells } | null = null
const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '') // a clipboard may change the line breaks
export function keepCopy(text: string, cells: Cells): string { last = { text: norm(text), cells }; return text }
export const readClip = (text: string, rows?: Pick<Meta['config']['csv'], 'Delimiter' | 'Quote' | 'NullAs'>): Cells => (last && norm(text) === last.text ? last.cells : parseClip(text, rows))

// withoutHeader leaves out a first row that is the names of the grid's first columns: the header line of "CSV with Header" is not a row to insert.
// The rule of the terminal (PasteRows and isHeader in internal/ui/grid.go); one row alone is always data.
export const withoutHeader = (rows: Cells, names: string[]): Cells =>
  rows.length > 1 && rows[0].length <= names.length && rows[0].every((v, i) => v === names[i]) ? rows.slice(1) : rows

// tabField is a cell in tab separated text. A value with a tab or a line break in it, or one that starts with a quote, is quoted as spreadsheets do,
// and so is the word NULL, which without quotes is a real NULL (clipWord of the terminal, internal/ui/grid.go).
const tabField = (v: string | null) => { const t = clipCell(v); return /^"|[\t\r\n]/.test(t) || v === 'NULL' ? '"' + t.replace(/"/g, '""') + '"' : t }

// bareBreak: there is a \n without a \r before it.
const bareBreak = (s: string) => /(^|[^\r])\n/.test(s)
// a \n at the end says that the \r\n in the one row is data, see parseClip
const breaksKept = (s: string) => (s.includes('\r\n') && !bareBreak(s) ? s + '\n' : s)

// plainText is rows as tab separated text, which a paste reads back as the same cells. One value alone is copied as it is. types are those of the
// columns, and dialect the connection's, for clipTexts.
export function plainText(rows: Cells, types: (string | undefined)[] = [], dialect = ''): string {
  if (rows.length === 1 && rows[0].length === 1) return keepCopy(clipCell(cellText(rows[0][0])), rows)
  return keepCopy(breaksKept(rows.map((r) => clipTexts(dialect, types, r).map(tabField).join('\t')).join('\n')), rows)
}

// quotedField is the "…" field that starts at i: its text and where it ends. Null when the quotes do not enclose the whole field.
function quotedField(s: string, i: number, sep: string, quote: string): { text: string; end: number } | null {
  if (!s.startsWith(quote, i)) return null
  const q = quote.length
  for (let at = i + q; ;) {
    const n = s.indexOf(quote, at)
    if (n < 0) return null
    at = n + q
    if (s.startsWith(quote, at)) { at += q; continue }
    return at === s.length || s.startsWith(sep, at) || s[at] === '\n' || s.startsWith('\r\n', at) ? { text: s.slice(i + q, n).split(quote + quote).join(quote), end: at } : null
  }
}

// tabbed: there is a tab that is not inside a quoted field, of CSV with this delimiter and quote.
function tabbed(s: string, delim: string, quote: string): boolean {
  for (let i = 0, start = true; i < s.length;) {
    const q = start && quotedField(s, i, delim, quote)
    if (q) { i = q.end; start = false; continue }
    if (s[i] === '\t') return true
    const d = s.startsWith(delim, i)
    start = d || s[i] === '\n'
    i += d ? delim.length : 1
  }
  return false
}

// split reads fields that stand between separators and rows that stand between line breaks. A field quoted as a whole is unquoted; a quote
// inside a field is text. word without quotes is null, if there is such a word: both programs copy it like that, and a text that is the same word
// with quotes.
function split(s: string, sep: string, quote: string, word?: string): Texts {
  const recs: Texts = []
  let rec: (string | null)[] = []
  for (let i = 0; ;) {
    const q = quotedField(s, i, sep, quote)
    let end = q ? q.end : i
    if (!q) {
      while (end < s.length && s[end] !== '\n' && !s.startsWith(sep, end)) end++
      if (end > i && s[end] === '\n' && s[end - 1] === '\r') end--
    }
    const text = q ? q.text : s.slice(i, end)
    rec.push(!q && word && text === word ? null : unclipCell(text))
    if (end === s.length) return [...recs, rec]
    if (s.startsWith(sep, end)) { i = end + sep.length; continue }
    recs.push(rec); rec = []
    i = end + (s[end] === '\r' ? 2 : 1)
  }
}

// parseClip reads clipboard text as cells: ParseClip of the terminal (internal/ui/grid.go) does the same, and tests/clip.json holds the cases
// that both are tested with. It is tab separated (spreadsheets, Copy rows of both programs), every line a row. rows is given for a paste of
// rows, with the [csv] settings: text without a tab between two fields is CSV then, when every line has the same number of fields, two at
// least. Otherwise it is one value per line: a comma in a name must not split it.
export function parseClip(text: string, rows?: Pick<Meta['config']['csv'], 'Delimiter' | 'Quote' | 'NullAs'>): Texts {
  // When every line break is \r\n, the clipboard may have made them so (Windows). With a bare \n among them nobody touched them, and a \r\n
  // inside a value is data.
  const s = (bareBreak(text) ? text : text.replace(/\r\n/g, '\n')).replace(/\r?\n$/, '')
  if (!s) return []
  const blank = (r: (string | null)[]) => r.length === 1 && r[0] === ''
  const delim = rows?.Delimiter || ',', quote = rows?.Quote || '"'
  if (rows && !tabbed(s, delim, quote)) {
    const recs = split(s, delim, quote, rows.NullAs).filter((r) => !blank(r))
    if (recs.length && recs[0].length > 1 && recs.every((r) => r.length === recs[0].length)) return recs
  }
  const recs = split(s, '\t', '"', 'NULL')
  if (recs.some((r) => r.length > 1)) while (blank(recs[recs.length - 1])) recs.pop() // of one column they are empty values, after several columns they are no rows
  return recs
}

// bytesLit is Dialect.BytesLiteral
const bytesLit = (dialect: string, hex: string) => {
  switch (dialect) {
    case 'mysql': case 'mariadb': case 'sqlite': case 'clickhouse': case 'snowflake': case 'athena': case 'influxsql': return `X'${hex}'`
    case 'mssql': case 'cql': return '0x' + hex
    case 'oracle': return `HEXTORAW('${hex}')`
    case 'duckdb': return `from_hex('${hex}')`
    case 'bigquery': return `FROM_HEX('${hex}')`
  }
  return `'\\x${hex}'`
}

export function formatRows(fmt: CopyFormat, cols: ResultCol[], held: Cells, csv: Meta['config']['csv'], dialect: string, table = 'table_name'): string {
  const names = cols.map((c) => c.name), rows = texts(held)
  const nl = csv.LineBreak || '\n', types = cols.map((x) => x.type ?? ''), lines = () => held.map((r) => csvLine(clipTexts(dialect, types, r), csv, types))
  switch (fmt) {
    case 'Plain': return plainText(held, types, dialect)
    // written by hand: an object would move integer-like column names ("2024") to the front
    case 'JSON': return rows.length ? `[\n${rows.map((r) => `  {\n${names.map((n, i) => `    ${JSON.stringify(n)}: ${JSON.stringify(r[i] ?? null)}`).join(',\n')}\n  }`).join(',\n')}\n]` : '[]'
    case 'HTML': return `<table>\n<tr>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>\n${rows.map((r) => `<tr>${r.map((v) => `<td>${v === null ? '' : esc(v)}</td>`).join('')}</tr>`).join('\n')}\n</table>`
    case 'Markdown Table': return [`| ${names.map(md).join(' | ')} |`, `| ${names.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(md).join(' | ')} |`)].join('\n')
    case 'CSV': return keepCopy(breaksKept(lines().join(nl)), held)
    case 'CSV with Header': return keepCopy(breaksKept([csvLine(names, csv), ...lines()].join(nl)), [names, ...held])
    case 'INSERT Statement': {
      const q = (id: string) => (dialect === 'mssql' ? '[' + id.replace(/]/g, ']]') + ']'
        : dialect === 'bigquery' ? '`' + id.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`'
        : dialect === 'mysql' || dialect === 'mariadb' || dialect === 'clickhouse' ? '`' + id.replace(/`/g, '``') + '`' : '"' + id.replace(/"/g, '""') + '"')
      const bs = dialect === 'mysql' || dialect === 'mariadb' || dialect === 'clickhouse' || dialect === 'snowflake' || dialect === 'bigquery' || dialect === 'influxql' // these read \ as an escape, like db.Bind
      const lit = (v: string | null) => (v === null ? 'NULL' : (dialect === 'mssql' && /[^\0-\x7f]/.test(v) ? "N'" : "'") + (bs ? v.replace(/\\/g, '\\\\') : v).replace(/'/g, "''") + "'") // without the N, SQL Server reads the text in the database's code page
      const text = (v: string | null) => (dialect === 'bigquery' && v !== null ? "'" + v.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + "'" : lit(v)) // '' does not escape a quote there, and a string is one line
      const value = (v: Cell, i: number) => (notUTF8(v) ? (dialect === 'sqlite' ? `CAST(${bytesLit(dialect, v.$text)} AS TEXT)` : bytesLit(dialect, v.$text)) // X'…' alone is a BLOB there
        : isRaw(v) ? ('$bytes' in v ? bytesLit(dialect, v.$bytes) : text(cellText(v)))
        : isBinCell(v) && BINARY.test(types[i]) ? bytesLit(dialect, v.slice(2)) : text(v))
      const set = names.map((_, i) => i).filter((i) => !cols[i].computed), at = set.length ? set : names.map((_, i) => i) // without the columns that an INSERT cannot set, unless there are no others
      return held.map((r) => `INSERT INTO ${q(table)} (${at.map((i) => q(names[i])).join(', ')}) VALUES (${at.map((i) => value(r[i], i)).join(', ')});`).join('\n')
    }
  }
}

// a refused write (no permission, no secure context) says what to do instead of the browser's DOM text
const NO_COPY = 'Could not copy to the clipboard. Select the text and copy it yourself.'
export const copyText = (t: string) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => { throw Object.assign(new Error(NO_COPY), { toString: () => NO_COPY }) }) // callers show String(e) or e.message

// copiedColumn is what is said after Copy all column values: how many, and where the rest is when only a part is loaded
export const copiedColumn = (n: number, column: string, more: string) => `Copied ${more ? 'only the loaded ' : ''}${n.toLocaleString()} value${n === 1 ? '' : 's'} of ${column}${more ? `: ${more}` : ''}`
