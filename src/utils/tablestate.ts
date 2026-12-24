import type { Place } from './paging'

// liveSort is a sort without the columns the table no longer has, or null when all are there: a saved sort can outlive its column.
export function liveSort<S extends { Column: string }>(sort: S[], cols: { Name: string }[]): S[] | null {
  const keep = sort.filter((s) => cols.some((c) => c.Name === s.Column))
  return cols.length && keep.length < sort.length ? keep : null
}

// sortBack is where a table goes when the server refuses its sort: the order (and page) of the rows on screen, else no order at all.
// null: the sort is not a likely cause, as when the rows on screen were read with it. shown is what those were read with.
type Read<S, F> = { sort: S[]; filters: F; limit: number } & Place
export function sortBack<S extends { Column: string }, F>(now: Read<S, F>, shown: Read<S, F> | null): ({ sort: S[] } & Place) | null {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (!now.sort.length) return null
  if (!shown || !same(shown.filters, now.filters)) return { sort: [], offset: 0 }
  return same(shown.sort, now.sort) ? null : { sort: shown.sort, ...(shown.limit === now.limit ? { offset: shown.offset, ...(shown.beside ? { beside: shown.beside } : {}) } : { offset: 0 }) }
}

// The body of PUT /state/table. Fields left out are kept by the server, so a value the user never set is left out:
// the sort the PK default made (and the TUI's widths) must not be saved as if it had been chosen.
export function tableStateBody<S>(s: { hidden: string[]; filters: unknown; showBar: boolean; sort: S; sortChosen: boolean; widths: unknown; widthsChosen: boolean }) {
  return { hidden: s.hidden, filters: s.filters, show_filters: s.showBar, ...(s.sortChosen ? { sort: s.sort } : {}), ...(s.widthsChosen ? { widths: s.widths } : {}) }
}
