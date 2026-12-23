// Run: node --test tests/line_breaks.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { keepBreaks } from '../src/utils/lineBreaks.ts'

const box = (s) => s.replace(/\r\n?/g, '\n') // what a textarea makes of it
test('an edit keeps the line breaks of the value', () => {
  assert.equal(keepBreaks('a\r\nb\r\nc', 'a\nB\nc'), 'a\r\nB\r\nc')
  assert.equal(keepBreaks('a\r\nb', 'a\nb\nnew'), 'a\r\nb\r\nnew')
  assert.equal(keepBreaks('a\r\nb\nc\rd', 'a\nb\nc!\rd'.replace('\r', '\n')), 'a\r\nb\nc!\rd') // mixed: the rest stays as it was
  assert.equal(keepBreaks('a\r\n\r\nb', 'a\nb'), 'a\r\nb')
  assert.equal(keepBreaks('a\r\nb', ''), '')
})
test('nothing changes where nothing was edited, or there is nothing to keep', () => {
  for (const v of ['a\r\nb', 'a\nb', '\r\n', '\r', 'x', '']) { assert.equal(keepBreaks(v, v), v); assert.equal(keepBreaks(v, box(v)), v) }
  assert.equal(keepBreaks('a\nb', 'a\nc\n'), 'a\nc\n')
})
