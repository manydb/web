// Run: node --test tests/boards.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { boardSession, panelVals, tableRef } from '../src/utils/boards.ts'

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

test('boardSession: a board bound to a connection runs there or not at all', () => {
  assert.equal(boardSession('', 'lite', 's1', { lite: 's1', pg: 's2' }), 's1')
  assert.equal(boardSession('lite', 'lite', 's1', {}), 's1')
  assert.equal(boardSession('pg', 'lite', 's1', { lite: 's1', pg: 's2' }), 's2')
  assert.equal(boardSession('pg', 'lite', 's1', { lite: 's1' }), '')
})
