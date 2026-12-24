// Run: node --test tests/written.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { isWritten, names } from '../src/utils/written.ts'

test('a statement names a table only as a whole word', () => {
  for (const [text, name, want] of [
    ['UPDATE customers SET a = 1', 'customers', true], ['DELETE FROM "Customers"', 'customers', true], ['db.customers.deleteOne({})', 'customers', true],
    ['UPDATE customers_old SET a = 1', 'customers', false], ['UPDATE my_customers SET customers = 1', 'customers', true], ['UPDATE älteste SET a = 1', 'teste', false],
    ['HSET user:1 a 1', 'user:1', true], ['HSET user:12 a 1', 'user:1', false], ['UPDATE t', '', false]]) assert.equal(names(text, name), want, `${name} in ${text}`)
})
test('which tabs a write is for', () => {
  const obj = { Schema: 's', Name: 't', Kind: 'table' }, w = (x) => isWritten({ sid: '1', tables: null, ...x }, '1', 'me', obj)
  assert.equal(w({}), true)
  assert.equal(w({ from: 'me' }), false)
  assert.equal(w({ sid: '2' }), false)
  assert.equal(w({ tables: [{ ...obj, Name: 'u' }] }), false)
  assert.equal(w({ tables: [{ ...obj, Kind: 'collection' }] }), true)
  assert.equal(w({ texts: ['UPDATE t SET a = 1'] }), true)
  assert.equal(w({ texts: ['UPDATE u SET a = 1'] }), false)
})
