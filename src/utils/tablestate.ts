// liveSort is a sort without the columns the table no longer has, or null when all are there: a saved sort can outlive its column.
export function liveSort<S extends { Column: string }>(sort: S[], cols: { Name: string }[]): S[] | null {
  const keep = sort.filter((s) => cols.some((c) => c.Name === s.Column))
  return cols.length && keep.length < sort.length ? keep : null
}

// The body of PUT /state/table. Fields left out are kept by the server, so a value the user never set is left out:
// the sort the PK default made (and the TUI's widths) must not be saved as if it had been chosen.
export function tableStateBody<S>(s: { hidden: string[]; filters: unknown; showBar: boolean; sort: S; sortChosen: boolean; widths: unknown; widthsChosen: boolean }) {
  return { hidden: s.hidden, filters: s.filters, show_filters: s.showBar, ...(s.sortChosen ? { sort: s.sort } : {}), ...(s.widthsChosen ? { widths: s.widths } : {}) }
}
