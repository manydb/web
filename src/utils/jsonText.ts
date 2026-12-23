// JSON shown and re-indented as text. JSON.stringify(JSON.parse(x)) is not the same document: 9007199254740993 becomes …992, 1.0
// becomes 1 and a repeated key disappears. These keep every number, string and key as it was written.
const TOKEN = /"(?:\\.|[^"\\])*"|[[\]{},:]|[^\s[\]{},:"]+/g
const tokens = (text: string): string[] | null => { try { JSON.parse(text) } catch { return null } return text.match(TOKEN) }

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
  let i = 0
  const read = (): JsonNode => {
    const t = ts[i++]
    if (t !== '{' && t !== '[') return { leaf: t }
    const list = t === '[', items: [string, JsonNode][] = []
    while (!/^[\]}]$/.test(ts[i])) {
      if (ts[i] === ',') { i++; continue }
      let key = String(items.length)
      if (!list) { key = JSON.parse(ts[i]); i += 2 } // the key and its colon
      items.push([key, read()])
    }
    i++
    return { list, items }
  }
  return read()
}
