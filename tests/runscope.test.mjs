import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runScope } from '../src/utils/runscope.ts'

const doc = 'delete from é;\nselect 7;  '
const at = (from, to = from, head = to) => ({ from, to, head })

test('a selection limits every run, Run all too', () => {
  for (const all of [false, true]) {
    assert.deepEqual(runScope(doc, at(15, 24), all), { text: 'select 7;' })
    assert.deepEqual(runScope(doc, at(15, 24, 15), all), { text: 'select 7;' }) // made backwards
  }
})

test('without one: everything, or the statement at the cursor with its place in bytes', () => {
  assert.deepEqual(runScope(doc, at(20), true), { text: doc })
  assert.deepEqual(runScope(doc, at(20), false), { text: doc, current: true, offset: 21 })
})

test('selected blanks are no selection', () => {
  assert.deepEqual(runScope(doc, at(24, 26), true), { text: doc })
  assert.deepEqual(runScope(doc, at(24, 26), false), { text: doc, current: true, offset: 27 })
})
