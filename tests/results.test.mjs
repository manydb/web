// Run: node --test tests/results.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { compareValues, normItem, pinIdOf, rowOrder, startsWith, stmtAt } from '../src/utils/results.ts'

test('W-P1-01: a failed statement gets empty cells and columns', () => {
  const x = normItem({ stmt: 'select x from nope', error: 'ERROR', cells: null, columns: null })
  assert.deepEqual(x.cells, []); assert.deepEqual(x.columns, [])
  assert.equal(x.error, 'ERROR')
  const ok = normItem({ cells: [['1']], columns: [{ name: 'a' }] })
  assert.deepEqual(ok.cells, [['1']])
})

test('W-P2-18: the statement around the cursor, like db.StatementAt', () => {
  const r = [[0, 9], [10, 18]]
  assert.deepEqual(stmtAt(r, 12), [10, 18])
  assert.deepEqual(stmtAt(r, 9), [0, 9])
  assert.deepEqual(stmtAt(r, 30), [10, 18])
  assert.equal(stmtAt([], 3), null)
})

test('#38: a result sorts numbers by value, negative, long and in a column without a type', () => {
  const sorted = (l) => [...l].sort(compareValues)
  assert.deepEqual(sorted(['10', '-3', null, '2', '-20', '0.5']), [null, '-20', '-3', '0.5', '2', '10'])
  assert.deepEqual(sorted(['9007199254740993', '9007199254740992', '-9007199254740993', '-9007199254740992']), ['-9007199254740993', '-9007199254740992', '9007199254740992', '9007199254740993'])
  assert.deepEqual(sorted(['0.10000000000000000002', '.1', '0.10000000000000000001']), ['.1', '0.10000000000000000001', '0.10000000000000000002'])
  assert.deepEqual(sorted(['1e3', '999', '-1E2']), ['-1E2', '999', '1e3'])
  assert.equal(compareValues('1.0', '1'), 0)
  assert.deepEqual(sorted(['item 10', 'item 9', 'b']), ['b', 'item 9', 'item 10'])
})

test('a pinned connection belongs to one browser tab', async () => {
  const other = await import('../src/utils/results.ts?page=2') // a second page load of the same session
  assert.notEqual(pinIdOf('shop/tab1'), other.pinIdOf('shop/tab1'))
  assert.equal(pinIdOf('shop/tab1'), pinIdOf('shop/tab1')) // stable while the page lives
  assert.match(pinIdOf('my shop/tab1'), /^my_shop_tab1_[a-z0-9]+$/)
})

test('a large result: the order of the rows is worked out once per rows array, not on every render', () => {
  let reads = 0
  const row = (k) => ({ get key() { reads++; return k }, cells: [], state: 'clean' })
  const rows = Array.from({ length: 1000 }, (_, i) => row('r' + i))
  const first = rowOrder(rows)
  assert.equal(first, rows.map((_, i) => 'r' + i).join('\x00'))
  reads = 0
  for (let i = 0; i < 50; i++) assert.equal(rowOrder(rows), first) // fifty renders of the same rows
  assert.equal(reads, 0, 'the keys were read again for an array that did not change')
  const sorted = [...rows].reverse() // a sort or a refresh hands the grid another array
  assert.notEqual(rowOrder(sorted), first)
  assert.equal(rowOrder(sorted).split('\x00')[0], 'r999')
  assert.equal(rowOrder([]), '')
})

test('startsWith tells a second run that goes on from one in another order', () => {
  const r = (...ids) => ids.map((id) => [id, null])
  assert.ok(startsWith(r('1', '2', '3'), r('1', '2')))
  assert.ok(startsWith(r('1'), []))
  assert.ok(!startsWith(r('2', '1', '3'), r('1', '2')))
  assert.ok(!startsWith(r('1'), r('1', '2')))
  assert.ok(!startsWith([[null]], [['']]))
})
