import { expect, type APIRequestContext } from '@playwright/test'

// What manydb remembers for a table (hidden columns, sort, filters, widths) outlives a test, and is saved a moment after the change:
// a test that opens a table another test used would find it as that one left it, or not, by how fast the machine is.
export async function forgetTables(request: APIRequestContext) {
  for (const conn of ['shop', 'masked', 'locked']) for (const table of ['customers', 'orders']) {
    const r = await request.put(`/api/state/table?conn=${conn}&db=${conn}.db&table=.${table}`, { data: { hidden: [], sort: [], filters: { Filters: [], Or: false }, show_filters: false, widths: {} } })
    expect(r.ok()).toBe(true)
  }
}
