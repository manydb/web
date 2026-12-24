// Run: node --test tests/quiet.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { quietSince } from '../src/utils/quiet.ts'

test('#199: a dialog that opens over somebody typing takes no answer until the typing has stopped', () => {
  const q = quietSince(1000)
  assert.equal(q.over(1699), false); assert.equal(q.over(1700), true) // nobody types
  for (let t = 1090; t < 5000; t += 90) { q.key(t); assert.equal(q.over(t), false) } // a key every 90 ms, for longer than 700 ms
  assert.equal(q.over(5000), false)
  assert.equal(q.over(5700), true)
})
test('#199: once quiet it stays so: the keys that answer do not start the wait again', () => {
  const q = quietSince(0)
  q.key(900); assert.equal(q.over(901), true)
  q.key(950); assert.equal(q.over(951), true)
})
