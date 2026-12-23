// The query builder's model: what BuilderTab edits and POST /sessions/{sid}/builder/sql turns into SQL. The names and
// the rules of remove and rename are the engine's (internal/querybuild), so both screens build the same query.

export type On = { column: string; ref: string; refColumn: string }
export type Table = { schema: string; name: string; kind: string; alias: string; join: string; on: On[] }
export type Column = { table: string; name: string; agg: string; as: string }
export type Filter = { table: string; name: string; agg: string; op: string; value: string }
export type Group = { or: boolean; filters: Filter[] }
export type Sort = { table: string; name: string; agg: string; desc: boolean }
export type Query = { tables: Table[]; columns: Column[]; groups: Group[]; or: boolean; sort: Sort[]; distinct: boolean; limit: number }

export const emptyQuery = (): Query => ({ tables: [], columns: [], groups: [], or: false, sort: [], distinct: false, limit: 0 })

export const at = <T,>(list: T[], i: number, p: Partial<T>): T[] => list.map((x, j) => (j === i ? { ...x, ...p } : x))
export const without = <T,>(list: T[], i: number): T[] => list.filter((_, j) => j !== i)
export const move = <T,>(list: T[], i: number, d: number): T[] => {
  if (i + d < 0 || i + d >= list.length) return list
  const l = [...list];[l[i], l[i + d]] = [l[i + d], l[i]]
  return l
}

/** onText reads like the join cell of the terminal: customer_id = customers.id and … */
export const onText = (on: On[]) => on.map((o) => `${o.column} = ${o.ref}.${o.refColumn}`).join(' and ')
export const noValue = (op: string) => op === 'IS NULL' || op === 'IS NOT NULL'
export const valueHint = (op: string) => (/BETWEEN$/.test(op) ? 'low AND high' : /^(NOT )?IN$/.test(op) ? 'a, b, c' : 'value')

/** toggleColumn ticks a plain column on or off; the entries with a function stay as they are. */
export function toggleColumn(q: Query, table: string, name: string): Query {
  const i = q.columns.findIndex((c) => !c.agg && c.table === table && c.name === name)
  return { ...q, columns: i < 0 ? [...q.columns, { table, name, agg: '', as: '' }] : without(q.columns, i) }
}

export function setFilter(q: Query, g: number, f: number, p: Partial<Filter>): Query {
  return { ...q, groups: at(q.groups, g, { filters: at(q.groups[g].filters, f, p) }) }
}

/** addFilter adds an unfinished filter (left out of the SQL until it has a column) to group g, or to a new group. */
export function addFilter(q: Query, g: number): Query {
  const f: Filter = { table: '', name: '', agg: '', op: '=', value: '' }
  return { ...q, groups: g < q.groups.length ? at(q.groups, g, { filters: [...q.groups[g].filters, f] }) : [...q.groups, { or: false, filters: [f] }] }
}

/** removeFilter takes a filter out, and its group with the last one. */
export function removeFilter(q: Query, g: number, f: number): Query {
  const filters = without(q.groups[g].filters, f)
  return { ...q, groups: filters.length ? at(q.groups, g, { filters }) : without(q.groups, g) }
}

/** removeTable takes table i out with everything that mentions it. */
export function removeTable(q: Query, i: number): Query {
  const gone = q.tables[i].alias
  const keep = (x: { table: string }) => x.table !== gone
  return {
    ...q,
    tables: without(q.tables, i).map((t) => ({ ...t, on: t.on.filter((o) => o.ref !== gone) })),
    columns: q.columns.filter(keep), sort: q.sort.filter(keep),
    groups: q.groups.map((g) => ({ ...g, filters: g.filters.filter(keep) })).filter((g) => g.filters.length),
  }
}

/** renameTable gives table i another alias everywhere. It throws when the name is empty or taken. */
export function renameTable(q: Query, i: number, name: string): Query {
  const alias = name.trim(), old = q.tables[i].alias
  if (!alias) throw new Error('the alias cannot be empty')
  if (q.tables.some((t, j) => j !== i && t.alias.toLowerCase() === alias.toLowerCase())) throw new Error(`there is already a table called ${alias} in the query`)
  const set = <T extends { table: string }>(x: T): T => (x.table === old ? { ...x, table: alias } : x)
  return {
    ...q,
    tables: q.tables.map((t, j) => ({ ...t, alias: j === i ? alias : t.alias, on: t.on.map((o) => (o.ref === old ? { ...o, ref: alias } : o)) })),
    columns: q.columns.map(set), sort: q.sort.map(set),
    groups: q.groups.map((g) => ({ ...g, filters: g.filters.map(set) })),
  }
}
