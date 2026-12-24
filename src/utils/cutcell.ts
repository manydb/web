// The server sends a large binary value of a table page cut (internal/web/cut_cells.go in the engine): its first bytes as hex, "…" and its
// size. The text says that it is one, so that it is never taken for the value: whatever copies, opens or stores a cell reads the whole
// of it first, and the server refuses a cut one.
export const isCut = (v: string | null | undefined): v is string => !!v && v.length > 2048 && v.length < 2100 && /^\\x[0-9a-f]+… \(\d+ bytes\)$/.test(v)
// what of the value is here: Find must not look at the words behind it
export const cutStart = (v: string | null) => (isCut(v) ? v.slice(0, v.indexOf('…')) : v)

// cutAmong: the places [row, column] of the cut cells among rows and columns of a page (no columns: all of them)
export function cutAmong(cells: (string | null)[][], rows: number[], cols?: number[]): [number, number][] {
  return rows.flatMap((r) => (cells[r] ? (cols ?? cells[r].map((_, i) => i)).flatMap((c): [number, number][] => (isCut(cells[r][c]) ? [[r, c]] : [])) : []))
}
