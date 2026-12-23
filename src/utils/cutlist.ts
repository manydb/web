// An engine whose object list stops at Caps.ObjectLimit (Redis keys). The server finds the names the list leaves out.
import type { Caps, DbObject } from './api'

type Limit = Pick<Caps, 'ObjectLimit'>

export const atLimit = (caps: Limit, list: DbObject[] | undefined) => !!caps.ObjectLimit && (list?.length ?? 0) >= caps.ObjectLimit
// isCut: total is undefined when the server did not say how many there are
export const isCut = (caps: Limit, list: DbObject[] | undefined, total: number | undefined) => atLimit(caps, list) && (total === undefined || total > list!.length)
// asksServer: a list that is cut cannot answer for the text, and a pattern (text with a *) only the server reads
export const asksServer = (caps: Limit, cut: boolean, text: string) => !!caps.ObjectLimit && text !== '' && (cut || text.includes('*'))

// withFound is the list with the found objects in their places; the same list when they are all in it.
export function withFound(list: DbObject[], found: DbObject[]): DbObject[] {
  const have = new Set(list.map((o) => o.Name)), add = found.filter((o) => !have.has(o.Name))
  return add.length ? [...list, ...add].sort((a, b) => (a.Name < b.Name ? -1 : a.Name > b.Name ? 1 : 0)) : list
}

// redisArg writes a key as one argument of a command line (db.RedisKeyArg). A name that starts with a quote is written that way already.
export function redisArg(name: string): string {
  if (/^[\w\-.:/@%+=,*]+$/.test(name) || name.startsWith('"')) return name
  const hex = (c: string) => [...new TextEncoder().encode(c)].map((b) => '\\x' + b.toString(16).padStart(2, '0')).join('')
  return '"' + name.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/[^\P{C}]|[^\P{Z} ]/gu, hex) + '"'
}

// redisWord is where the argument that ends the line begins: a key holds colons, dots and dashes, and blanks inside quotes.
export function redisWord(line: string): number {
  let st = 0, quote = ''
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote === '"' && c === '\\') i++
    else if (quote) { if (c === quote) quote = '' } else if (/\s/.test(c)) st = i + 1
    else if ((c === '"' || c === "'") && i === st) quote = c
  }
  return st
}
