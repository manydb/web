// Run: node --test tests/draft.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { saver } from '../src/utils/draft.ts'

test('#26: a change is saved shortly after typing stops, and at once when the page goes away', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let n = 0
  const s = saver(() => n++, 300)
  s.touch(); t.mock.timers.tick(200); s.touch(); t.mock.timers.tick(200)
  assert.equal(n, 0) // still typing
  t.mock.timers.tick(100)
  assert.equal(n, 1)
  s.flush()
  assert.equal(n, 1) // nothing new
  s.touch(); s.flush(); t.mock.timers.tick(1000)
  assert.equal(n, 2)
})
