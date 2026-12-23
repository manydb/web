// Run: node --test tests/paging.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageBefore } from '../src/utils/paging.ts'

test('an empty page past the end leads back to the last page with rows', () => {
  assert.equal(pageBefore(4, 2, { n: 4, exact: true }), 2) // the fifth of five rows was deleted
  assert.equal(pageBefore(4, 2, { n: 5, exact: true }), 2) // the count is not read again yet
  assert.equal(pageBefore(900, 100, { n: 250, exact: true }), 200)
  assert.equal(pageBefore(900, 100), 800)
  assert.equal(pageBefore(500, 100, { n: 100, exact: false }), 400) // an old estimate: the table has 500 rows
  assert.equal(pageBefore(500, 100, { n: 0, exact: true }), 400) // a filter that matched nothing when it was counted
  assert.equal(pageBefore(50, 100, { n: 3, exact: true }), 0)
})
