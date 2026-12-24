// JSON shown and re-indented as text. JSON.stringify(JSON.parse(x)) is not the same document: 9007199254740993 becomes …992, 1.0
// becomes 1 and a repeated key disappears. These keep every number, string and key as it was written.
const TOKEN = /[[\]{},:]|[^\s[\]{},:"]+|"/g
// tokens splits the text of a document; null = it is not JSON. A string is walked to its end here: a pattern for it throws at some millions of characters.
function tokens(text: string): string[] | null {
  try { JSON.parse(text) } catch { return null }
  const out: string[] = []
  TOKEN.lastIndex = 0
  for (let m; (m = TOKEN.exec(text));) {
    if (m[0] !== '"') { out.push(m[0]); continue }
    let end = m.index + 1
    for (let c; (c = text.charCodeAt(end)) !== 34; end++) if (c === 92) end++ // JSON.parse has read it, so the closing quote is there
    out.push(text.slice(m.index, (TOKEN.lastIndex = end + 1)))
  }
  return out
}

// reformat pretty-prints with indent spaces, or minifies with 0; null = the text is not JSON.
export function reformat(text: string, indent: number): string | null {
  const ts = tokens(text)
  if (!ts) return null
  const pad = ' '.repeat(indent), out: string[] = []
  let depth = 0
  const line = () => { if (indent) out.push('\n', pad.repeat(depth)) }
  ts.forEach((t, i) => {
    if (t === '{' || t === '[') { out.push(t); depth++; if (!/^[\]}]$/.test(ts[i + 1])) line() }
    else if (t === '}' || t === ']') { depth--; if (!/^[[{]$/.test(ts[i - 1])) line(); out.push(t) }
    else if (t === ',') { out.push(t); line() }
    else if (t === ':') out.push(indent ? ': ' : ':')
    else out.push(t)
  })
  return out.join('')
}

// JsonNode is a parsed document whose leaves keep their source text ("a string" with its quotes, 1.0, null).
export type JsonNode = { leaf: string } | { list: boolean; items: [string, JsonNode][] }
export function jsonTree(text: string): JsonNode | null {
  const ts = tokens(text)
  if (!ts) return null
  const top: [string, JsonNode][] = [], open: { list: boolean; items: [string, JsonNode][] }[] = [{ list: true, items: top }] // the open branches, not calls: a document can be nested deeper than calls can be
  for (let i = 0; i < ts.length; i++) {
    if (ts[i] === ',') continue
    if (ts[i] === ']' || ts[i] === '}') { open.pop(); continue }
    const at = open[open.length - 1]
    let key = String(at.items.length)
    if (!at.list) { key = JSON.parse(ts[i]); i += 2 } // the key and its colon
    const t = ts[i]
    if (t !== '{' && t !== '[') { at.items.push([key, { leaf: t }]); continue }
    const node = { list: t === '[', items: [] as [string, JsonNode][] }
    at.items.push([key, node]); open.push(node)
  }
  return top[0][1]
}
