// Run: node --test tests/tablestate.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { liveSort, sortBack, tableStateBody } from '../src/utils/tablestate.ts'

test('P2-34: the default sort is not saved unless the user chose a sort', () => {
  const base = { hidden: [], filters: {}, showBar: false, sort: [{ Column: 'id', Desc: false }], widths: { a: 3 }, sortChosen: false, widthsChosen: false }
  assert.deepEqual(Object.keys(tableStateBody(base)).sort(), ['filters', 'hidden', 'show_filters'])
  const b = tableStateBody({ ...base, sortChosen: true, widthsChosen: true })
  assert.deepEqual(b.sort, base.sort); assert.deepEqual(b.widths, base.widths)
})

test('a saved sort loses the columns the table no longer has', () => {
  const sort = [{ Column: 'gone', Desc: true }, { Column: 'id', Desc: false }], cols = [{ Name: 'id' }]
  assert.deepEqual(liveSort(sort, cols), [sort[1]])
  assert.equal(liveSort([sort[1]], cols), null)
  assert.equal(liveSort(sort, []), null) // nothing known about the table
})

test('a refused sort goes back to the order of the rows on screen, or to none', () => {
  const by = (c) => [{ Column: c, Desc: false }], f = { Filters: [], Or: false }, now = { sort: by('usage'), filters: f, limit: 300, offset: 0 }
  assert.deepEqual(sortBack(now, null), { sort: [], offset: 0 }) // a saved sort, when the table opens
  assert.deepEqual(sortBack(now, { sort: by('time'), filters: f, limit: 300, offset: 600 }), { sort: by('time'), offset: 600 })
  assert.deepEqual(sortBack(now, { sort: by('time'), filters: f, limit: 100, offset: 600 }), { sort: by('time'), offset: 0 })
  assert.deepEqual(sortBack(now, { sort: by('usage'), filters: { Filters: [{ Column: 'host' }], Or: false }, limit: 300, offset: 0 }), { sort: [], offset: 0 }) // it worked only with that filter
  assert.equal(sortBack(now, { sort: by('usage'), filters: f, limit: 300, offset: 0 }), null) // it worked: something else is wrong
  assert.equal(sortBack({ ...now, sort: [] }, null), null)
  const walked = { sort: by('id'), filters: f, limit: 300, offset: 600, beside: 'k' } // a page that was found by a key is found by it again
  assert.deepEqual(sortBack(now, walked), { sort: by('id'), offset: 600, beside: 'k' })
  assert.deepEqual(sortBack(now, { ...walked, limit: 100 }), { sort: by('id'), offset: 0 })
})
