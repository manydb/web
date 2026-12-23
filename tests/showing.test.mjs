// Run: node --test tests/showing.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { movedTo, named, onPlace, placeHeaders, show, whereIs } from '../src/utils/showing.ts'

test('requests name the database this page shows', () => {
  assert.deepEqual(placeHeaders('/sessions/s1/apply'), {}) // not shown here: nothing to check
  show('s1', { database: 'my db', schema: 'públic' })
  for (const p of ['/rows', '/plan', '/apply', '/object/columns?schema=a', '/restore']) assert.deepEqual(placeHeaders('/sessions/s1' + p), { 'X-Manydb-Database': 'my%20db' }, p)
  for (const p of ['/exec', '/exec/stream', '/import']) assert.deepEqual(placeHeaders('/sessions/s1' + p), { 'X-Manydb-Database': 'my%20db', 'X-Manydb-Schema': 'p%C3%BAblic' }, p)
  for (const p of ['', '/database', '/databases', '/ping', '/jobs/j1/file', '/pin/3']) assert.deepEqual(placeHeaders('/sessions/s1' + p), {}, p)
  assert.deepEqual(placeHeaders('/sessions/s2/apply'), {})
  assert.deepEqual(placeHeaders('/meta'), {})
  show('s1', null)
  assert.deepEqual(placeHeaders('/sessions/s1/apply'), {})
})

test('movedTo: a refused request and a run that ended with USE tell where the session is', () => {
  show('s1', { database: 'a', schema: 'x' })
  assert.equal(movedTo('/sessions/s1/exec', { database: 'a', schema: 'x' }), null)
  assert.deepEqual(movedTo('/sessions/s1/exec/stream', { database: 'b', schema: 'x' }), { sid: 's1', place: { database: 'b', schema: 'x' } })
  assert.deepEqual(movedTo('/sessions/s1/apply', { moved: 'database', database: 'b', schema: 'x' }), { sid: 's1', place: { database: 'b', schema: 'x' } })
  assert.equal(movedTo('/sessions/s1/database', { database: 'b', schema: 'x' }), null) // this page asked for it
  assert.equal(movedTo('/sessions/s1/exec', {}), null) // an older server says nothing
  show('s1', null)
})

test('whereIs names the connection, the database and the schema', () => {
  assert.equal(onPlace('s9'), '') // not shown here
  named('s9', 'shop'); show('s9', { database: 'alpha', schema: 'public' })
  assert.equal(onPlace('s9'), 'On shop · alpha.public')
  assert.equal(whereIs('s9', 'app'), 'shop · alpha.app') // the table's own schema, not the current one
  assert.equal(whereIs('s9', ''), 'shop · alpha')
  assert.equal(whereIs('s9', undefined, { database: 'beta', schema: '' }), 'shop · beta')
  show('s9', null)
})
