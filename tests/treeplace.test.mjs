import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeRows } from '../src/utils/treeplace.ts'

const places = (levels) => { const p = placeRows(levels); return levels.map((l, i) => (l ? `${p.pos[i]}/${p.size[i]}` : '-')) }

test('a flat list counts its rows, and headings do not count', () => {
  assert.deepEqual(places([]), [])
  assert.deepEqual(places([0, 1, 1, 0, 1]), ['-', '1/3', '2/3', '-', '3/3'])
})

test('each branch counts its own rows', () => {
  assert.deepEqual(places([1, 2, 2, 1, 2, 1]), ['1/3', '1/2', '2/2', '2/3', '1/1', '3/3'])
  assert.deepEqual(places([1, 2, 3, 3, 2, 1, 2, 3]), ['1/2', '1/2', '1/2', '2/2', '2/2', '2/2', '1/1', '1/1'])
})

test('a message inside a branch does not end it', () => {
  assert.deepEqual(places([1, 0, 1, 2, 0, 2]), ['1/2', '-', '2/2', '1/2', '-', '2/2'])
})
