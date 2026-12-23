// Pure helpers of the ER diagram (foreign keys, colour overrides), tested without a browser.
import type { TableDef, ForeignKey } from './tabledef'

// withForeignKey is the "new" side of a structure plan that adds one foreign key to the table as loaded (old stays untouched).
export function withForeignKey(old: TableDef, fk: ForeignKey): TableDef {
  if (!fk.Columns.length || !fk.RefTable || !fk.RefColumns.length) throw new Error('A foreign key needs columns, a referenced table and referenced columns')
  if (fk.Columns.length !== fk.RefColumns.length) throw new Error(`${fk.Columns.length} column(s) cannot reference ${fk.RefColumns.length}`)
  const have = new Set(old.Columns.map((c) => c.Name))
  const bad = fk.Columns.find((c) => !have.has(c))
  if (bad) throw new Error(`The table has no column ${bad}`)
  return { ...old, Columns: old.Columns.map((c) => ({ ...c })), ForeignKeys: [...old.ForeignKeys, fk] }
}

// colour overrides of the diagram: stored as {"schema.table": "#rrggbb"}; an override is only used when it is a hex colour
export const validColour = (c: string | undefined) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : undefined)

// fkTarget is the table of the diagram a foreign key points at. A key that names its schema means that schema's table: when it is not on
// the diagram nothing is drawn, rather than a line to a table that only has the same name. Engines without schemas name none.
type Placed = { ref: { Schema: string; Name: string } }
export function fkTarget<T extends Placed>(tables: T[], from: Placed, fk: { refSchema: string; refTable: string }): T | undefined {
  return tables.find((t) => t.ref.Name === fk.refTable && t.ref.Schema === (fk.refSchema || from.ref.Schema))
}
