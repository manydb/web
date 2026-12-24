import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutAmong, cutStart, isCut } from '../src/utils/cutcell.ts'

const hex = '\\x' + 'ab'.repeat(1024), cut = hex + '… (261120 bytes)'

test('a cut cell is told from every value', () => {
  assert.ok(isCut(cut))
  for (const v of [null, undefined, '', hex, hex + '…', hex + 'ab', 'ab'.repeat(1024) + '… (261120 bytes)', '\\xab… (3 bytes)', cut + ' ', hex.replace('a', 'g') + '… (1 bytes)']) assert.equal(isCut(v), false)
  assert.equal(cutStart(cut), hex)
  assert.equal(cutStart('bytes'), 'bytes')
  assert.equal(cutStart(null), null)
})

test('the cut cells of some rows and columns', () => {
  const cells = [['1', cut, null], ['2', 'x', cut], ['3', cut, cut]]
  assert.deepEqual(cutAmong(cells, [0, 1, 2]), [[0, 1], [1, 2], [2, 1], [2, 2]])
  assert.deepEqual(cutAmong(cells, [1, 2], [1]), [[2, 1]])
  assert.deepEqual(cutAmong(cells, [-1, 7]), []) // a row that is not loaded
})
