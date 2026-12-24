// Place is where a page of a table is: after offset rows or, with beside, next to a key, which the server finds without reading the rows before
// it and which stays with its rows when others are added or deleted there. The offset then only numbers the rows.
export type Place = { offset: number; beside?: string }

// pageBefore is where to go from a page without rows: one page back, or straight to the last page when an exact row count
// says it is further back. An estimate can be far behind the table (MySQL keeps one for a day), so it does not decide.
export const pageBefore = (offset: number, page: number, total?: { n: number; exact: boolean }): number => {
  const prev = Math.max(0, offset - Math.max(1, page))
  return total?.exact && total.n > 0 ? Math.min(prev, Math.floor((total.n - 1) / Math.max(1, page)) * page) : prev
}
