// Run: node --test tests/sections.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { sectionAt } from '../src/utils/sections.ts'

test('the section list follows the scroll, short last sections included', () => {
  const tops = [0, 250, 480, 700, 850], at = (scroll) => sectionAt(tops, scroll, 500, 1000) // the last two never reach the top of a 500px view
  assert.equal(at(0), 0)
  assert.equal(at(500), 4)
  const seen = Array.from({ length: 501 }, (_, i) => at(i))
  assert.deepEqual([...new Set(seen)], [0, 1, 2, 3, 4]) // each one in turn, never backwards
})
test('a page that does not scroll is on its first section', () => {
  assert.equal(sectionAt([0, 100, 200], 0, 500, 400), 0)
  assert.equal(sectionAt([], 0, 500, 400), 0)
})
