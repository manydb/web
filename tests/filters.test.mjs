// Run: node --test tests/filters.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleaned, RAW } from '../src/utils/filters.ts'

const f = (Column, Op, Value = '', Enabled = true) => ({ Column, Op, Value, Enabled })
const keep = (list, fresh = f('', 'Contains')) => cleaned({ Filters: list, Or: true }, fresh).Filters

test('#33: a chosen column with an empty value is a filter', () => {
  assert.deepEqual(keep([f('city', '='), f('city', '<>', '', false)]), [f('city', '='), f('city', '<>', '', false)])
  assert.equal(cleaned({ Filters: [], Or: true }, f('', '=')).Or, true)
})
test('#33: a row nobody filled in and an empty raw condition are not', () => {
  assert.deepEqual(keep([f('', 'Contains'), f(RAW, '=', ' '), f('', 'Contains', 'x'), f('id', 'IS NULL'), f(RAW, '=', 'a > 1')]).map((x) => x.Value || x.Op), ['x', 'IS NULL', 'a > 1'])
  assert.deepEqual(keep([f('id', '='), f('name', '=')], f('id', '=')), [f('name', '=')]) // filter_default_column = pk
})
