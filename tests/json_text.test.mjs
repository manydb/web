// Run: node --test tests/json_text.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { jsonTree, reformat } from '../src/utils/jsonText.ts'

test('reformat keeps every number, string and key as it was written', () => {
  const doc = '{"id":9007199254740993,"price":1.0,"e":1E400,"z":-0.10,"s":"a \\u00e9 {,:} \\"q\\"","a":1,"a":2}'
  assert.equal(reformat(reformat(doc, 2), 0), doc)
  assert.match(reformat(doc, 2), /\n  "id": 9007199254740993,\n  "price": 1\.0,/)
})
test('reformat lays a document out as JSON.stringify does', () => {
  for (const v of [{}, [], [[]], { a: {} }, { a: [1, { b: null }], c: 'x' }, [true, false], 'x', 3]) for (const n of [0, 1, 2]) assert.equal(reformat(` ${JSON.stringify(v, null, 3)} `, n), JSON.stringify(v, null, n))
  assert.equal(reformat('{a:1}', 2), null)
  assert.equal(reformat('', 2), null)
})
test('jsonTree keeps the source of its leaves, and both of two equal keys', () => {
  assert.deepEqual(jsonTree('{"n":12345678901234567890,"n":1.50,"l":["x",{}]}'), { list: false, items: [['n', { leaf: '12345678901234567890' }], ['n', { leaf: '1.50' }],
    ['l', { list: true, items: [['0', { leaf: '"x"' }], ['1', { list: false, items: [] }]] }]] })
  assert.equal(jsonTree('plain'), null)
})
