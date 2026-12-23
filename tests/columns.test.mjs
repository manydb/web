// Run: node --test tests/columns.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { columnsIn, moved } from '../src/utils/columns.ts'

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
