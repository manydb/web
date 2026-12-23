// Run: node --test tests/migration.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { markTone } from '../src/utils/migration.ts'
test('a mark is coloured by what it warns about', () => {
  assert.equal(markTone('-- LOSES DATA: table "t" goes with its rows'), 'bad')
  assert.equal(markTone('-- COMES BACK EMPTY: column "c"'), 'bad')
  assert.equal(markTone('-- MAY FAIL: type mood is not built in'), 'warn')
  assert.equal(markTone('-- NOTE: a rename looks like a drop'), 'note')
  assert.equal(markTone('-- Marked statements: 1 LOSES DATA.'), 'note')
  assert.equal(markTone('DROP TABLE "-- LOSES DATA: x"'), '')
})
