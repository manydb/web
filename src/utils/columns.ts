// The columns of a grid that are drawn: those in view, some px on each side, and a few that have to stay in the page.
export type View = { left: number; width: number } // how far the grid is scrolled sideways, and how wide it is

const AROUND = 320 // px drawn on each side of the view
const SLACK = 160 // px the view may move before the columns are worked out again, so AROUND - SLACK is always drawn

// moved: the view left what is drawn around old. A view that only got narrower is still covered.
export const moved = (old: View, now: View) => now.left < old.left - SLACK || now.left + now.width > old.left + old.width + SLACK

// columnsIn lists the indexes to draw, in order. keep: columns drawn wherever they are (the cursor's, the one with the focus).
export function columnsIn(lefts: number[], widths: number[], view: View, keep: number[]): number[] {
  const from = view.left - AROUND, to = view.left + view.width + AROUND
  return lefts.flatMap((l, i) => ((l < to && l + widths[i] > from) || keep.includes(i) ? [i] : []))
}

// gridNames are the columns that the grid can show: SELECT * leaves an INVISIBLE one (Oracle, MySQL, CockroachDB, SQL Server, ClickHouse) out.
export const gridNames = (names: string[], cols: { Name: string; Invisible?: boolean }[]) => names.filter((n) => !cols.some((c) => c.Invisible && c.Name === n))

// mayHide: the engine has columns that SELECT * leaves out, and so an export too unless asked. hiddenWord is what its users know them as.
export const mayHide = (dialect: string, driver?: string) => ['oracle', 'mysql', 'mssql', 'clickhouse'].includes(dialect) || driver === 'cockroachdb'
export const hiddenWord = (dialect: string) => (dialect === 'clickhouse' ? 'MATERIALIZED and ALIAS' : 'INVISIBLE')

// unreadable: an EPHEMERAL column of ClickHouse holds nothing, and a SELECT of it is an error. derived: ClickHouse makes the column from the
// others, so a copy of a row does not need it. Both as db.Column has them in the engine.
export const unreadable = (c: { Extra?: string }) => !!c.Extra?.startsWith('EPHEMERAL ')
export const derived = (c: { Extra?: string }) => unreadable(c) || /^(MATERIALIZED|ALIAS) /.test(c.Extra ?? '')
