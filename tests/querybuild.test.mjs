// Run: node --test tests/querybuild.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { addFilter, emptyQuery, move, onText, removeFilter, removeTable, renameTable, setFilter, toggleColumn, valueHint } from '../src/utils/querybuild.ts'

const table = (alias, on = []) => ({ schema: 'main', name: alias, kind: 'table', alias, join: on.length ? 'inner' : '', on })
const query = () => ({
  ...emptyQuery(),
  tables: [table('customers'), table('orders', [{ column: 'customer_id', ref: 'customers', refColumn: 'id' }])],
  columns: [{ table: 'customers', name: 'name', agg: '', as: '' }, { table: 'orders', name: 'total', agg: 'sum', as: '' }],
  groups: [{ or: true, filters: [{ table: 'orders', name: 'total', agg: '', op: '>', value: '5' }] }, { or: false, filters: [{ table: 'customers', name: 'city', agg: '', op: '=', value: 'Oslo' }, { table: 'orders', name: 'id', agg: '', op: '>', value: '1' }] }],
  sort: [{ table: 'orders', name: 'total', agg: 'sum', desc: true }],
})

test('ticking a column adds it and ticking it again removes it, but not the function of the same column', () => {
  let q = toggleColumn(query(), 'orders', 'total')
  assert.equal(q.columns.length, 3)
  q = toggleColumn(q, 'orders', 'total')
  assert.deepEqual(q.columns, query().columns)
})

test('removing a table takes everything that mentions it along', () => {
  const q = removeTable(query(), 0)
  assert.deepEqual(q.tables.map((t) => [t.alias, t.on.length]), [['orders', 0]])
  assert.deepEqual(q.columns.map((c) => c.table), ['orders'])
  assert.deepEqual(q.groups.map((g) => g.filters.length), [1, 1])
  const r = removeTable(query(), 1)
  assert.equal(r.groups.length, 1) // the group that only had filters of orders is gone
  assert.equal(r.sort.length, 0)
})

test('a new alias is used everywhere; an empty or taken one is refused', () => {
  const q = renameTable(query(), 0, ' c ')
  assert.equal(q.tables[1].on[0].ref, 'c')
  assert.equal(q.columns[0].table, 'c')
  assert.equal(q.groups[1].filters[0].table, 'c')
  assert.equal(query().tables[0].alias, 'customers')
  assert.throws(() => renameTable(query(), 0, ' '), /empty/)
  assert.throws(() => renameTable(query(), 0, 'Orders'), /already a table called Orders/)
  assert.equal(renameTable(query(), 0, 'Customers').tables[0].alias, 'Customers') // only the case changes
})

test('filters go to their group, and a group goes with its last filter', () => {
  let q = addFilter(emptyQuery(), 0)
  q = addFilter(q, 0)
  q = addFilter(q, 1)
  assert.deepEqual(q.groups.map((g) => g.filters.length), [2, 1])
  q = setFilter(q, 1, 0, { name: 'id' })
  assert.equal(q.groups[1].filters[0].name, 'id')
  assert.equal(q.groups[0].filters[0].name, '')
  q = removeFilter(removeFilter(q, 0, 1), 0, 0)
  assert.deepEqual(q.groups.map((g) => g.filters[0].name), ['id'])
})

test('moving stops at the ends', () => {
  assert.deepEqual(move([1, 2, 3], 0, 1), [2, 1, 3])
  assert.deepEqual(move([1, 2], 0, -1), [1, 2])
  assert.deepEqual(move([1, 2], 1, 1), [1, 2])
})

test('joins and values read like the terminal', () => {
  assert.equal(onText([{ column: 'a', ref: 't', refColumn: 'x' }, { column: 'b', ref: 't', refColumn: 'y' }]), 'a = t.x and b = t.y')
  assert.equal(valueHint('NOT BETWEEN'), 'low AND high')
  assert.equal(valueHint('IN'), 'a, b, c')
  assert.equal(valueHint('='), 'value')
})
