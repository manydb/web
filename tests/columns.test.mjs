// Run: node --test tests/columns.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { columnsIn, derived, gridNames, hiddenWord, mayHide, moved, unreadable } from '../src/utils/columns.ts'

const widths = Array(500).fill(100), lefts = widths.map((_, i) => i * 100)

test('only the columns near the view are drawn, and the ones to keep', () => {
  assert.deepEqual(columnsIn(lefts, widths, { left: 0, width: 200 }, []), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(columnsIn(lefts, widths, { left: 10_000, width: 100 }, []), [96, 97, 98, 99, 100, 101, 102, 103, 104])
  assert.deepEqual(columnsIn(lefts, widths, { left: 0, width: 0 }, [2, 499, -1]), [0, 1, 2, 3, 499]) // once, in order; -1 is none
  assert.equal(columnsIn(lefts, widths, { left: 49_000, width: 1000 }, []).at(-1), 499)
  assert.deepEqual(columnsIn([], [], { left: 0, width: 900 }, [0]), []) // a result without columns
  assert.deepEqual(columnsIn([0], [960], { left: 0, width: 300 }, [0]), [0])
})

test('until the view is worked out again, what it shows is drawn', () => {
  const old = { left: 5000, width: 800 }, drawn = columnsIn(lefts, widths, old, [])
  for (let left = 4000; left <= 6000; left += 7) for (const width of [300, 800, 900]) {
    if (moved(old, { left, width })) continue
    for (let i = 0; i < 500; i++) if (lefts[i] < left + width && lefts[i] + 100 > left) assert.ok(drawn.includes(i), `column ${i} at ${left}, ${width} wide`)
  }
  assert.ok(!moved(old, { left: 5100, width: 800 }) && moved(old, { left: 5300, width: 800 }) && moved(old, { left: 4700, width: 800 }) && moved(old, { left: 5000, width: 1200 }))
})

test('hiding a column does not bring an INVISIBLE one into the grid', () => {
  assert.deepEqual(gridNames(['ID', 'SECRET', 'late'], [{ Name: 'ID' }, { Name: 'SECRET', Invisible: true }]), ['ID', 'late'])
})

test('the engines with columns that SELECT * leaves out, and which of those ClickHouse can read', () => {
  assert.deepEqual(['oracle', 'mysql', 'mssql', 'clickhouse', 'postgres', 'sqlite'].filter((d) => mayHide(d, d)), ['oracle', 'mysql', 'mssql', 'clickhouse'])
  assert.ok(mayHide('postgres', 'cockroachdb'))
  assert.deepEqual([hiddenWord('clickhouse'), hiddenWord('mysql')], ['MATERIALIZED and ALIAS', 'INVISIBLE'])
  const extras = ['MATERIALIZED id * 2', 'ALIAS id', 'EPHEMERAL 0', "COMMENT 'EPHEMERAL '", 'INVISIBLE', undefined]
  assert.deepEqual(extras.map((Extra) => derived({ Extra })), [true, true, true, false, false, false])
  assert.deepEqual(extras.map((Extra) => unreadable({ Extra })), [false, false, true, false, false, false])
})
