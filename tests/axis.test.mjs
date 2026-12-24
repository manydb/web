// Run: node --test tests/axis.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { axisLabels, scaleRoom, valueScale } from '../src/utils/axis.ts'

const days = Array.from({ length: 30 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`)
const shown = (l) => l.filter(Boolean)

test('#93: daily dates drop the shared year and are thinned, not cut to the same text', () => {
  const l = axisLabels(days, 3.4)
  assert.equal(l.length, 30)
  assert.deepEqual(shown(l).slice(0, 3), ['01-01', '01-03', '01-05'])
  assert.equal(new Set(shown(l)).size, shown(l).length)
  assert.deepEqual(axisLabels(days.map((d) => d + ' 00:00:00+00'), 3.4), l) // timestamps at midnight read the same
  assert.deepEqual(axisLabels(['2025-12-31', '2026-01-01'], 40), ['2025-12-31', '2026-01-01']) // two years: the year stays
})

test('hours keep the time to the minute', () => {
  const at = Array.from({ length: 24 }, (_, i) => `2026-01-01 ${String(i).padStart(2, '0')}:00:00+00`)
  assert.deepEqual(shown(axisLabels(at, 4)).slice(0, 2), ['01-01 00:00', '01-01 03:00'])
})

test('names are cut while they can be told apart, and thinned otherwise', () => {
  assert.deepEqual(axisLabels(['Rome', 'Oslo'], 10), ['Rome', 'Oslo'])
  assert.deepEqual(axisLabels(['Amsterdam', 'Barcelona'], 7), ['Amste…', 'Barce…'])
  assert.deepEqual(axisLabels(['product one', 'product two', 'product six'], 7), ['product one', '', 'product six'])
  assert.deepEqual(axisLabels([], 5), [])
})

test('#195: zero is on the scale, with the negative values below it', () => {
  const at = (l) => { const s = valueScale(l, 10, 110); return [s.y(0), ...l.map(s.y)] }
  assert.deepEqual(at([30, -10]), [85, 10, 110])
  assert.deepEqual(at([-1, -4]), [10, 35, 110]) // all negative: they hang from the top
  assert.deepEqual(at([5, 10]), [110, 60, 10]) // none: zero is the foot, as before
  assert.deepEqual(at([0, 0]), [110, 110, 110])
  assert.equal(valueScale([-1, -4], 10, 110).max, 0) // the line chart writes it beside its scale
})

test('scaleRoom: the longest number of the scale ends before the line starts', () => {
  assert.equal(scaleRoom(['134', '0'], 7, 40), 40) // short numbers leave the line where it was
  for (const l of [['134550', '-67275'], ['999999999999', '0'], ['5', '-123456789012.25']]) assert.ok(scaleRoom(l, 7, 40) >= 2 + 7 * Math.max(...l.map((x) => x.length)) + 6, l.join())
})
