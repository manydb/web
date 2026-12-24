// Run: node --test tests/cell_editor.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Component behaviour that needs React; asserted on the source so it cannot silently regress.
const src = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')

test('P1-02: both tabs key the cell editor by the cell that was opened', () => {
  assert.match(src('components/grid/DataTab.tsx'), /<CellEditor key=\{`\$\{cell\.row\}:\$\{cell\.col\}[^`]*`\}/)
  assert.match(src('components/query/QueryTab.tsx'), /<CellEditor key=\{cell\.id\}/) // a new one for each cell that is opened: the row of an open cell gets another key when the rows are read again
})
