// Run: node --test tests/boards.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { panelVals, tableRef } from '../src/utils/boards.ts'

test('panelVals: panel default, then the variable default, then the first option', () => {
  const v = panelVals([{ Name: 'a', Default: '1' }, { Name: 'b', Default: '' }], [
    { Kind: 'input', var: 'a', default: '' }, { Kind: 'dropdown', var: 'b', options: ['x', 'y'] }, { Kind: 'input', var: 'c', default: '9' }, { Kind: 'number' },
  ])
  assert.deepEqual(v, { a: '1', b: 'x', c: '9' })
})

test('tableRef: an import panel\'s table belongs to the connection the board runs on', () => {
  const pg = { caps: { Schemas: true }, schema: 'sales' }, lite = { caps: { Schemas: false }, schema: '' }
  assert.deepEqual(tableRef('orders', pg), { Schema: 'sales', Name: 'orders', Kind: 'table' })
  assert.deepEqual(tableRef('public.orders', pg), { Schema: 'public', Name: 'orders', Kind: 'table' })
  assert.deepEqual(tableRef('a.b', lite), { Schema: '', Name: 'a.b', Kind: 'table' })
})
