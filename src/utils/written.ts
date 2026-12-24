// Something wrote to tables: their open tabs read the rows again, or say that they are behind when they hold unsent changes (DataTab).
import type { QueryClient } from '@tanstack/react-query'
import type { ObjRef } from './api'

export const WRITTEN = 'manydb:written' // window event with Written in it
export type Written = { sid: string; tables: ObjRef[] | null; from?: string } // tables: null for any of them; from: the tab that did it, which reads its rows itself

export const written = (w: Written) => { window.dispatchEvent(new CustomEvent<Written>(WRITTEN, { detail: w })) }
export const isWritten = (w: Written, sid: string, own: string, obj: ObjRef) => w.sid === sid && w.from !== own && (!w.tables || w.tables.some((t) => t.Schema === obj.Schema && t.Name === obj.Name))

const ROWS = ['rows', 'docs', 'count0', 'count'] // what a table tab reads of its rows
// planWritten reads the page again after a plan: everything, or, when its tables are known, all but the rows of the others
export function planWritten(qc: QueryClient, sid: string, tables?: ObjRef[]) {
  if (!tables) return void qc.invalidateQueries()
  qc.invalidateQueries({ predicate: (q) => !ROWS.includes(String(q.queryKey[0])) })
  written({ sid, tables })
}
