// Run: node --test tests/latest.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { latest } from '../src/utils/latest.ts'

test('latest: a slow answer does not count once a later run has started', () => {
  const runs = latest(), slow = runs.start(), part = runs.now()
  assert.ok(slow() && part())
  const fast = runs.start()
  assert.equal(slow(), false)
  assert.equal(part(), false)
  assert.ok(fast())
})
