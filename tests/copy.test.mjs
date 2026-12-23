// Run: node --test tests/copy.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatRows, parseTabs, plainText, readClip } from '../src/utils/copy.ts'
import { columnText } from '../src/utils/selection.ts'

test('#50: rows copied as plain text are pasted as the same cells', () => {
  const rows = [['1', 'two\nlines', null], ['2', 'a\tb', ''], ['3', '"quoted"', 'he said "x", twice'], ['4', 'crlf\r\nend', 'x'], ['5', '=1+1\nx', '\tindented']]
  assert.deepEqual(parseTabs(plainText(rows)), rows.map((r) => r.map((v) => v && v.replace(/\r\n/g, '\n'))))
  assert.equal(plainText([['1', 'Ann, Bo'], ['2', null]]), '1\tAnn, Bo\n2\tNULL') // nothing to quote: as before
})
test('#50: one value is copied as it is', () => {
  assert.equal(plainText([['two\n"lines"']]), 'two\n"lines"')
  assert.equal(plainText([[null]]), 'NULL')
})
test('what the app copied pastes back as the same cells', () => {
  const same = (rows, text) => { assert.deepEqual(readClip(text), rows); assert.deepEqual(readClip(text.replace(/\n/g, '\r\n')), rows) } // Windows changes the line breaks
  for (const v of ['two\nlines', '"a"\tb', 'ends\n', '', 'NULL', null, '=1+1']) same([[v]], plainText([[v]]))
  const col = ['one', 'two\nlines', null]
  same(col.map((v) => [v]), columnText(3, 0, (r) => col[r]))
  const rows = [['Ann, Bo', 'x\ny'], [null, '']]
  same(rows, formatRows('CSV', [{ name: 'a' }, { name: 'b' }], rows, {}, 'postgres'))
  assert.deepEqual(readClip('two\nlines'), [['two'], ['lines']]) // text from elsewhere: every line is a row
})
test('#50: text from elsewhere', () => {
  assert.deepEqual(parseTabs('a\tb\r\nc\td\r\n\r\n'), [['a', 'b'], ['c', 'd']]) // trailing blank lines are no rows
  assert.deepEqual(parseTabs('"a\tb'), [['"a', 'b']]) // a quote that never closes is text
  assert.deepEqual(parseTabs('"a" b\tc'), [['"a" b', 'c']])
  assert.deepEqual(parseTabs('a\t\n\nb'), [['a', ''], [''], ['b']])
  assert.deepEqual(parseTabs(''), [])
})
