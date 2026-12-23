// Run: node --test tests/failure.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { MANY_LINES, downHint, manyLines, saveFailed } from '../src/utils/failure.ts'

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
  assert.equal(failed('wrong password', {}, 409), 'wrong password')
  assert.match(failed('Bad Gateway', {}, 502), /^It is not known/) // a proxy, not manydb
  assert.match(saveFailed(new TypeError('Failed to fetch')), /^It is not known[^]*Failed to fetch$/)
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
