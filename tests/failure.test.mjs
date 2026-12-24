// Run: node --test tests/failure.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { MANY_LINES, downHint, manyLines, saveFailed, structureNote } from '../src/utils/failure.ts'

const REFUSED = 'failed to connect to `user=a database=b`:\n\t127.0.0.1:5432 (127.0.0.1): dial error: dial tcp 127.0.0.1:5432: connect: connection refused'

test('an error of the connection says what to do, any other error stands alone', () => {
  assert.match(downHint(REFUSED), /does not answer\. Check that it is running/)
  assert.match(downHint('FATAL: terminating connection due to administrator command (SQLSTATE 57P01)'), /does not answer/)
  assert.match(downHint('Error 1045 (28000): Access denied for user'), /no longer accepts this login/)
  assert.match(downHint('failed to connect: FATAL: password authentication failed for user "app" (SQLSTATE 28P01)'), /no longer accepts this login/)
  assert.equal(downHint('ERROR: column "nope" does not exist (SQLSTATE 42703)'), '')
  assert.equal(downHint('ERROR: permission denied for table t'), '')
})
test('a failed save says what became of the changes', () => {
  const failed = (message, body, status = 400) => saveFailed(Object.assign(new Error(message), { status, body }))
  assert.equal(failed('ERROR: check', { partial: false }), 'Nothing was saved. Your changes are still here.\nERROR: check')
  assert.match(failed('unexpected EOF', { partial: false, unknown: false }), /^Nothing was saved\./) // the server's word counts, not the text
  assert.match(failed('timeout', { partial: false, unknown: true }), /^It is not known whether the changes were saved/)
  assert.match(failed('timeout', { partial: true, unknown: true }), /^It is not known/)
  assert.match(failed('ERROR: x', { partial: true }), /^A part of the changes may have been saved\./)
  assert.equal(failed('E11000', { partial: true, saved: [0], changes: 2 }), '1 of 2 changes saved. The other one is still to be sent.\nE11000')
  assert.match(failed('E11000', { partial: true, saved: [0, 2], changes: 4 }), /^2 of 4 changes saved\. The others are still to be sent/)
  assert.match(failed('timeout', { partial: true, unknown: true, saved: [0], changes: 2 }), /^It is not known/)
  assert.equal(failed('wrong password', {}, 409), 'wrong password')
  assert.match(failed('Bad Gateway', {}, 502), /^It is not known/) // a proxy, not manydb
  assert.match(saveFailed(new TypeError('Failed to fetch')), /^It is not known[^]*Failed to fetch$/)
})
test('the plan of a tool has no rest that waits to be sent', () => {
  const failed = (message, body, status = 400) => saveFailed(Object.assign(new Error(message), { status, body }), [], true)
  assert.match(failed('E11000', { partial: true, saved: [0], changes: 4 }), /^1 of 4 changes saved, 3 not saved\. This preview cannot be sent again[^]*E11000$/)
  assert.match(failed('timeout', { partial: true, unknown: true }), /^It is not known whether the changes were saved: no answer came\. This preview/)
  assert.match(failed('ERROR: x', { partial: true }), /^A part of the changes may have been saved\. This preview/)
  assert.equal(failed('ERROR: check', { partial: false }), 'Nothing was saved. Your changes are still here.\nERROR: check')
})
test('the structure page keeps what became of a change that was saved in part', () => {
  const note = (body, status = 400) => structureNote(Object.assign(new Error('Error 1452: no'), { status, body }))
  assert.equal(note({ partial: false }), '')
  assert.equal(note({}, 409), '')
  assert.match(note({ partial: true }), /^Only a part of your last change may have been saved\.[^]*\nError 1452: no$/)
  assert.match(note({ partial: true, unknown: true }), /^It is not known whether/)
})
test('a text with thousands of lines is told apart', () => {
  assert.equal(manyLines('a\n'.repeat(MANY_LINES)), true)
  assert.equal(manyLines('a\n'.repeat(MANY_LINES - 1)), false)
  assert.equal(manyLines('x'.repeat(1 << 20)), false)
  assert.equal(manyLines(null), false)
})
test('the reason of a failed save comes before the statement', () => {
  const sent = [{ display: "UPDATE t SET a = '): x' WHERE id = 1" }, { display: 'DELETE FROM t WHERE id = 2' }]
  const lines = (n, why, body) => saveFailed({ status: 400, body, message: `statement ${n} (${sent[n - 1].display}): ${why}` }, sent).split('\n')
  assert.equal(lines(1, "Column 'a' cannot be null", { partial: false })[1], "Column 'a' cannot be null")
  assert.deepEqual(lines(2, 'locked', { partial: true }).slice(1), ['locked', '', 'Statement 2: DELETE FROM t WHERE id = 2'])
  assert.equal(saveFailed({ status: 400, body: {}, message: 'no such plan' }, sent), 'no such plan')
})
test('the reason comes first in the words of every engine', () => {
  const sent = [{ display: 'db.c.updateOne({"_id": 1}, {"$set": {"v": 1}})' }, { display: 'ZADD k 1 "a): b"' }]
  const said = (message) => saveFailed({ status: 400, body: { partial: false }, message }, sent).split('\n').slice(1)
  assert.deepEqual(said(`statement 1 of 2 (${sent[0].display}): updateOne: Document failed validation (nothing was saved)`), ['updateOne: Document failed validation (nothing was saved)', '', 'Statement 1: ' + sent[0].display]) // MongoDB, ClickHouse
  assert.deepEqual(said(`apply: statement 2 (${sent[1].display}): OOM; nothing was applied`), ['OOM; nothing was applied', '', 'Statement 2: ' + sent[1].display]) // Redis
  assert.deepEqual(said(`${sent[1].display}: ConditionalCheckFailed`), ['ConditionalCheckFailed', '', 'Statement 2: ' + sent[1].display]) // a commit of one on MongoDB, DynamoDB
  for (const other of ['apply: key "k" is now a set', 'statement 9 (x): no', 'statement 1 of 2 (another text): no', 'statements 1-2 of 2, sent as one insertMany into c: no']) assert.deepEqual(said(other), [other])
})
test('a save that was cancelled says so only when nothing of it is saved', () => {
  const said = (body) => saveFailed({ status: 400, message: 'context canceled', body: { cancelled: true, ...body } })
  assert.equal(said({ partial: false, unknown: false }), 'Cancelled: nothing was saved. Your changes are still here.')
  assert.match(said({ partial: true }), /^A part of the changes may have been saved\./)
  assert.match(said({ partial: false, unknown: true }), /^It is not known/)
})
