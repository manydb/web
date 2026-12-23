// Run: node --test tests/pending.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPend, pendCount, pendOf, setEdit, editedMap, leftOver, onNewRows, toggleDelete, dupVals, planBody, selectedRows, takeStep, discardQuestion } from '../src/utils/pending.ts'

const cols = [{ name: 'id', pk: true }, { name: 'name' }]
const cells = [['1', 'a'], ['2', null]]
const show = (v, s) => (v === undefined ? s : v === null ? null : typeof v === 'string' ? v : v.$ === 'null' ? null : '')

test('edit, delete, insert count and body', () => {
  let p = setEdit(emptyPend(), 'r1', 'name', 'x')
  p = toggleDelete(p, 'r0')
  p = { ...p, inserts: [{ id: 1, vals: { name: 'n' } }] }
  p = setEdit(p, 'n1', 'name', 'm')
  assert.equal(pendCount(p), 3)
  assert.equal(editedMap(p).n1.name, 'm')
  const b = planBody('rid', cols, cells, p)
  assert.deepEqual(b.updates, [{ row: 1, set: { name: 'x' }, key: { id: '2' } }])
  assert.deepEqual(b.deletes, [0]); assert.deepEqual(b.deleteKeys, [{ id: '1' }])
  assert.deepEqual(b.inserts, [{ name: 'm' }]); assert.equal(b.resultId, 'rid')
})
test('a deleted row drops its edits; deleting twice restores; new rows are removed', () => {
  let p = toggleDelete(setEdit(emptyPend(), 'r0', 'name', 'x'), 'r0')
  assert.equal(planBody('r', cols, cells, p).updates.length, 0)
  assert.equal(toggleDelete(p, 'r0').deletes.size, 0)
  p = { ...emptyPend(), inserts: [{ id: 2, vals: {} }] }
  assert.equal(toggleDelete(p, 'n2').inserts.length, 0)
})
test('dupVals skips a key the server fills, copies any other and keeps NULL', () => {
  const auto = [{ ...cols[0], auto: true }, cols[1]]
  assert.deepEqual(dupVals(auto, cells[1], undefined, show), { name: { $: 'null' } })
  assert.deepEqual(dupVals(auto, cells[0], { name: 'z' }, show), { name: 'z' })
  assert.deepEqual(dupVals(cols, cells[0], undefined, show), { id: '1', name: 'a' })
})
test('dupVals leaves out a field the document does not hold; a real null is copied', () => {
  const doc = [{ name: 'id' }, { name: 'a' }, { name: 'b' }, { name: 'c' }], row = ['1', null, null, null], json = '{"id":1,"a":null}'
  assert.deepEqual(dupVals(doc, row, undefined, show, json), { id: '1', a: { $: 'null' } })
  assert.deepEqual(dupVals(doc, row, { b: { $: 'null' }, c: 'x' }, show, json), { id: '1', a: { $: 'null' }, b: { $: 'null' }, c: 'x' })
  assert.deepEqual(Object.keys(dupVals(doc, row, undefined, show, undefined)), ['id', 'a', 'b', 'c'])
})
test('setEdit does not mutate', () => {
  const p = emptyPend(); setEdit(p, 'r0', 'name', 'x'); assert.equal(pendCount(p), 0)
})
test('#16: row actions cover the selected rows, else the cursor row', () => {
  const rows = ['r0', 'r1', 'r2', 'n1'].map((key) => ({ key })), keys = (...a) => selectedRows(rows, ...a).map((r) => r.key)
  assert.deepEqual(keys({ r0: 1, r1: 3 }, 'r1'), ['r1', 'r2', 'n1'])
  // rows marked with their boxes win over the rectangle and the cursor, whichever rows they are, in the order of the page
  assert.deepEqual(keys({ r0: 1, r1: 2 }, 'r1', new Set(['n1', 'r0'])), ['r0', 'n1'])
  assert.deepEqual(keys(null, 'r2', new Set()), ['r2']) // no marks: as before
  assert.deepEqual(keys(null, 'r2', new Set(['gone'])), ['r2']) // a mark of a row that is not there counts for nothing
  assert.deepEqual(keys(null, 'r2'), ['r2'])
  assert.deepEqual(keys(null, null), [])
})
test('#16: deleting several rows marks them all, a second time restores them', () => {
  let p = { ...toggleDelete(emptyPend(), 'r1'), inserts: [{ id: 1, vals: {} }, { id: 2, vals: {} }] }
  p = toggleDelete(p, 'r0', 'r1', 'r2', 'n1')
  assert.deepEqual([...p.deletes].sort(), ['r0', 'r1', 'r2']) // the one already marked stays marked
  assert.deepEqual(p.inserts.map((n) => n.id), [2])
  assert.equal(toggleDelete(p, 'r0', 'r1', 'r2').deletes.size, 0)
  assert.equal(toggleDelete(p, 'n2').deletes.size, 3) // dropping a new row leaves the marks alone
})
test('#15: redo brings an undone change back, per result tab', () => {
  const hist = [], undone = []
  const a = emptyPend(), b = setEdit(a, 'r0', 'name', 'x'), c = setEdit(b, 'r1', 'name', 'y')
  hist.push({ id: 'A', p: a }, { id: 'A', p: b }, { id: 'B', p: a })
  assert.equal(takeStep(hist, undone, 'A', c), b)
  assert.equal(takeStep(hist, undone, 'A', b), a)
  assert.equal(takeStep(hist, undone, 'A', a), undefined)
  assert.deepEqual(hist.map((h) => h.id), ['B'])
  assert.equal(takeStep(undone, hist, 'B', a), undefined)
  assert.equal(takeStep(undone, hist, 'A', a), b)
  assert.equal(takeStep(undone, hist, 'A', b), c)
  assert.equal(takeStep(hist, undone, 'A', c), b)
})

test('#28: what is changed while a commit is on its way stays pending', () => {
  let sent = toggleDelete(setEdit(setEdit(emptyPend(), 'r0', 'name', 'x'), 'r1', 'name', 'y'), 'r2')
  sent = { ...sent, inserts: [{ id: 1, vals: { name: 'n' } }, { id: 2, vals: {} }] }
  assert.deepEqual(leftOver(sent, sent), { p: emptyPend(), late: 0 })
  let now = setEdit(setEdit(sent, 'r0', 'name', 'again'), 'r3', 'name', 'z') // the same cell once more, and another row
  now = setEdit(toggleDelete(now, 'r1'), 'n2', 'name', 'late') // a row to delete, and a new row that is already sent
  now = { ...now, inserts: [...now.inserts, { id: 3, vals: { name: 'new' } }] }
  const { p, late } = leftOver(sent, now)
  assert.deepEqual(p.edits, { r0: { name: 'again' }, r3: { name: 'z' } })
  assert.deepEqual([...p.deletes], ['r1'])
  assert.deepEqual(p.inserts.map((n) => n.id), [3])
  assert.equal(late, 1)
})
test('#28: pending changes follow their rows into the reloaded result', () => {
  let p = toggleDelete(setEdit(emptyPend(), 'r1', 'name', 'x'), 'r0')
  assert.deepEqual(onNewRows(p, cols, cells, [['2', null], ['1', 'a']]), { p: { edits: { r0: { name: 'x' } }, deletes: new Set(['r1']), inserts: [] }, lost: 0 })
  assert.deepEqual(onNewRows(p, cols, cells, [['1', 'a']]), { p: { edits: {}, deletes: new Set(['r0']), inserts: [] }, lost: 1 })
  assert.equal(onNewRows(p, [{ name: 'id' }, { name: 'name' }], cells, cells).lost, 2) // no key: nothing says which row is which
})

test('discarding asks only when several rows would lose their edits', () => {
  assert.equal(discardQuestion(1), '')
  assert.equal(discardQuestion(3), 'Discard the changes in 3 rows?')
})

test('a result nobody changed has the same pending state on every render, and a change never touches it', () => {
  const none = pendOf({}, 'a')
  assert.equal(pendOf({}, 'a'), none) // the rows of a result are kept while this object is the same
  assert.equal(pendOf({ b: emptyPend() }, ''), none)
  const own = emptyPend()
  assert.equal(pendOf({ a: own }, 'a'), own)
  const p = toggleDelete(setEdit(none, 'r1', 'name', 'x'), 'r0')
  setEdit(none, 'n1', 'name', 'y'); toggleDelete(none, 'r3')
  assert.equal(pendCount(p), 2)
  assert.deepEqual(pendOf({}, 'a'), emptyPend())
  assert.throws(() => { none.inserts = [{ id: 1, vals: {} }] }, TypeError)
})

test('a copy of a document sends the document along, for the types its text does not show', () => {
  const p = { ...emptyPend(), inserts: [{ id: 1, vals: { a: '5' }, like: '{"a":5}' }, { id: 2, vals: { a: '6' } }] }
  const b = planBody('r', [{ name: 'a' }], [], setEdit(p, 'n1', 'b', 'x'))
  assert.deepEqual(b.inserts, [{ a: '5', b: 'x' }, { a: '6' }])
  assert.deepEqual(b.like, ['{"a":5}', ''])
  assert.equal(planBody('r', [], [], { ...p, inserts: [p.inserts[1]] }).like, undefined)
})
