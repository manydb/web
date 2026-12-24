// Right-to-left text (Hebrew, Arabic) beside other text. The browser draws two right-to-left words with only signs between them as one
// run, from right to left: `"שם" = 'דוד'` shows the value before its column, and two values of an INSERT change places. So every value,
// name and comment is drawn apart (<bdi>): it turns only within itself, and the statement around it reads from left to right.
const RTL = '\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc\\u{10800}-\\u{10fff}\\u{1e800}-\\u{1efff}'
const RTL_RE = new RegExp(`[${RTL}]`, 'u')
export const hasRtl = (s: string) => RTL_RE.test(s)
// a name or number without quotes; the joiners are letters of Persian words
export const WORD = `[\\p{L}\\p{M}\\p{N}_$\\u200c\\u200d${RTL}]+`

// A backslash before a quote: it escapes the quote in some dialects and is a character in the others. Where the dialect is not known it
// counts as an escape only when the text goes on behind it. A string that is taken for too short is drawn in pieces, still in their
// order; one taken for too long would hold two values, and they could change places.
const ESCAPES = new Set(['mysql', 'clickhouse', 'bigquery', 'snowflake', 'influxql', 'redis', 'mongo', 'elasticsearch'])
const quoted = (q: string, esc: string) => `${q}[^${q}\\\\]*(?:(?:${q}${q}|${esc})[^${q}\\\\]*)*${q}`
const lexer = (esc: (q: string) => string) => new RegExp([
  `(?<![\\p{L}\\p{N}_])[eE]${quoted("'", '\\\\[^]')}`, // PostgreSQL's E'…'
  ...["'", '"', '`'].map((q) => quoted(q, esc(q))),
  '--(?=\\s)[^\\n]*', '/\\*[^]*?\\*/', WORD,
].join('|'), 'gu')
const LEXERS = { yes: lexer(() => '\\\\[^]'), no: lexer(() => '\\\\'), unknown: lexer((q) => `\\\\${q}(?=[\\p{L}\\p{N}])|\\\\`) }

// inside is where the text of a string, quoted name or comment starts and ends: the signs around it stay outside, where the statement has
// them. On a line of its own the end of a right-to-left comment would else look like its start.
export function inside(s: string): [number, number] {
  const open = /^(?:--|\/\*|#|[a-z]{0,2}['"`])/i.exec(s)?.[0] ?? '', close = open === '/*' ? '*/' : /['"`]$/.exec(open)?.[0] ?? ''
  const body = s.slice(open.length, close && s.length > open.length && s.endsWith(close) ? s.length - close.length : undefined), from = open.length + body.length - body.trimStart().length
  return [from, from + body.trim().length]
}

// sqlParts cuts a statement into the texts to draw one after the other; apart: this one goes into an element of its own direction
export function sqlParts(sql: string, dialect?: string): { text: string; apart: boolean }[] {
  if (!hasRtl(sql)) return [{ text: sql, apart: false }]
  const out: { text: string; apart: boolean }[] = []
  let at = 0
  for (const m of sql.matchAll(LEXERS[!dialect ? 'unknown' : ESCAPES.has(dialect) ? 'yes' : 'no'])) {
    if (!hasRtl(m[0])) continue
    const [a, b] = inside(m[0])
    if (m.index + a > at) out.push({ text: sql.slice(at, m.index + a), apart: false })
    out.push({ text: m[0].slice(a, b), apart: true })
    at = m.index + b
  }
  if (at < sql.length) out.push({ text: sql.slice(at), apart: false })
  return out
}

// ownWay: a value that is read from its own side (dir="auto"). JSON is not: its brackets, keys and signs stand from left to right.
export const ownWay = (v: string) => !/^\s*[[{]/.test(v) && hasRtl(v.slice(0, 200))

// hardToType: a plain text box would show this value as another one. It obeys the characters that reorder text, and draws a right-to-left
// key of a JSON text and its value as one run.
export const hardToType = (v: string) => /[\u202a-\u202e\u2066-\u2069]/.test(v) || (/^\s*[[{]/.test(v) && hasRtl(v))

// apart does the same for a value or name inside a plain string (a tooltip, a line put together from several), with the characters for it
export const apart = (s: string) => (hasRtl(s) ? `\u2068${s}\u2069` : s)
