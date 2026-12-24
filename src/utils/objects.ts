// The object lists of a session changed (a CREATE, DROP, ALTER or RENAME ran): the sidebar and the completion read them again.
import type { QueryClient } from '@tanstack/react-query'

const LISTS = ['objects', 'schemas', 'sidecols', 'cols', 'dbs', 'acobjects', 'palette-objs', 'fk-tables', 'obj'] // obj: the indexes, keys and triggers of a table
export const OBJECTS = 'manydb:objects' // the editors drop the columns they know

export function objectsChanged(qc: QueryClient, sid: string) {
  for (const k of LISTS) qc.invalidateQueries({ queryKey: [k, sid] })
  window.dispatchEvent(new CustomEvent(OBJECTS, { detail: { sid } }))
}
