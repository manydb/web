// Something wrote to tables: their open tabs read the rows again, or say that they are behind when they hold unsent changes (DataTab).
import type { QueryClient } from '@tanstack/react-query'
import type { ObjRef } from './api'

export const WRITTEN = 'manydb:written' // window event with Written in it
export type Written = { sid: string; tables: ObjRef[] | null; texts?: string[]; from?: string } // tables: null for any of them; texts: statements that wrote, instead of tables; from: the tab that did it, which reads its rows itself

export const written = (w: Written) => { window.dispatchEvent(new CustomEvent<Written>(WRITTEN, { detail: w })) }
export const isWritten = (w: Written, sid: string, own: string, obj: ObjRef) => w.sid === sid && w.from !== own &&
  (w.texts ? w.texts.some((t) => names(t, obj.Name)) : !w.tables || w.tables.some((t) => t.Schema === obj.Schema && t.Name === obj.Name))

// names: has text the name in it as a whole word? As in the terminal (written.go).
export function names(text: string, name: string): boolean {
  if (!name) return false
  const t = text.toLowerCase(), n = name.toLowerCase(), part = /[\p{L}\p{N}_$]/u
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + n.length)) {
    if (!part.test([...t.slice(Math.max(0, i - 2), i)].at(-1) ?? '') && !part.test([...t.slice(i + n.length, i + n.length + 2)][0] ?? '')) return true
  }
  return false
}

const ROWS = ['rows', 'docs', 'count0', 'count'] // what a table tab reads of its rows
// planWritten reads the page again after a plan: everything, or, when its tables are known, all but the rows of the others
export function planWritten(qc: QueryClient, sid: string, tables?: ObjRef[]) {
  if (!tables) return void qc.invalidateQueries()
  qc.invalidateQueries({ predicate: (q) => !ROWS.includes(String(q.queryKey[0])) })
  written({ sid, tables })
}
