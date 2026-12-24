// Run: node --test tests/pending.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { addUnder, besideCell, computedNote, newerValues, inPlace, rowAbove, storedRow, withNew, droppedEdits, elements, sameElement, emptyPend, goneColumns, pendCount, withoutColumns, pendOf, setEdit, editedMap, leftOver, savedPart, deleteOrder, onNewRows, rowsMoved, toggleDelete, dupVals, wholeRows, insertsBody, planBody, rowsAway, selectedRows, takeStep, discardQuestion } from '../src/utils/pending.ts'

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
test('engine#571: rows read without the hidden columns are found in the whole page', () => {
  const full = { columns: [{ name: 'id' }, { name: 'hid' }, { name: 'v' }], cells: [['1', 'a', null], ['2', 'b', 'NULL'], ['3', 'c', 'x'], ['3', 'd', 'x'], ['4', 'e', 'y'], ['4', 'e', 'y']] }
  // 2 has the word NULL and not a NULL; the two rows 3 differ in hid; the two rows 4 are the same; 9 is gone
  assert.deepEqual(wholeRows([{ name: 'v' }, { name: 'id' }], [['NULL', '2'], [null, '1'], [null, '2'], ['x', '3'], ['y', '4'], ['x', '9']], full), [1, 0, -1, -1, 5, -1])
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
test('what a commit saved before it failed is not pending any more', () => {
  let sent = toggleDelete(setEdit(setEdit(emptyPend(), 'r3', 'name', 'x'), 'r1', 'name', 'y'), 'r10', 'r2')
  sent = { ...sent, inserts: [{ id: 1, vals: { name: 'NEW' } }, { id: 2, vals: { id: '4' } }] }
  const req = planBody('q', cols, [], sent) // places: its deletes, its updates, its inserts
  assert.deepEqual([req.deletes, req.updates.map((u) => u.row), req.inserts.length], [[2, 10], [3, 1], 2])
  const { p } = leftOver(savedPart(sent, [0, 2, 4], deleteOrder(sent)), sent)
  assert.deepEqual(p, { edits: { r1: { name: 'y' } }, deletes: new Set(['r10']), inserts: [{ id: 2, vals: { id: '4' } }] })
  assert.deepEqual(leftOver(savedPart(sent, []), sent).p, sent)
  assert.deepEqual([...savedPart(sent, [0]).deletes], ['r10']) // the table tab sends them in the order they were marked in
})
test('#28: pending changes follow their rows into the reloaded result', () => {
  let p = toggleDelete(setEdit(emptyPend(), 'r1', 'name', 'x'), 'r0')
  assert.deepEqual(onNewRows(p, cols, cells, [['2', null], ['1', 'a']]), { p: { edits: { r0: { name: 'x' } }, deletes: new Set(['r1']), inserts: [] }, lost: 0, uncopied: 0 })
  assert.deepEqual(onNewRows(p, cols, cells, [['1', 'a']]), { p: { edits: {}, deletes: new Set(['r0']), inserts: [] }, lost: 1, uncopied: 0 })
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

test('a copy names the row it was made from, so the server takes the stored values and not their text', () => {
  const p = { ...emptyPend(), inserts: [{ id: 1, vals: { id: '1', name: 'a' }, from: 'r0' }, { id: 2, vals: { name: 'new' } }] }
  assert.deepEqual(planBody('r', cols, cells, setEdit(p, 'n1', 'id', '9')).from, [0, -1])
  assert.equal(planBody('r', cols, cells, { ...p, inserts: [p.inserts[1]] }).from, undefined)
  const moved = onNewRows(p, cols, cells, [['2', null], ['1', 'a']]) // the row stands elsewhere after a reload
  assert.deepEqual([moved.p.inserts.map((n) => n.from), moved.uncopied], [['r1', undefined], 0])
  const gone = onNewRows(p, cols, cells, [['2', null]])
  assert.deepEqual([gone.p.inserts.map((n) => n.from), gone.uncopied, gone.lost], [[undefined, undefined], 1, 0])
  assert.deepEqual(insertsBody(p.inserts, () => -1).from, [-1, -1])
})

test('an action on rows that are not shown is refused with the way back', () => {
  assert.equal(rowsAway('delete_rows', 'chart', 'Chart', 0), 'The chart is shown, not the rows: Chart goes back to them')
  assert.equal(rowsAway('delete_rows', '', '', 0), '')
  assert.equal(rowsAway('preview', 'chart', 'Chart', 1), '') // it shows the SQL
  assert.equal(rowsAway('commit', 'chart', 'Chart', 0), '') // "No pending changes" says more
  assert.match(rowsAway('commit', 'DDL', 'View › Data', 1), /DDL is shown/)
})

test('values of columns that a reload no longer has are taken out and named, the others stay', () => {
  const p = { edits: { r1: { name: 'x', city: 'y' }, r2: { city: 'z' } }, deletes: new Set(), inserts: [{ id: 1, vals: { id: '3', zip: '1' } }] }
  assert.deepEqual(goneColumns(p, ['id', 'name', 'town']), ['city', 'zip'])
  assert.deepEqual(goneColumns(p, ['id', 'name', 'city', 'zip']), [])
  assert.deepEqual(withoutColumns(p.edits, ['city', 'zip']), { r1: { name: 'x' } })
  assert.equal(droppedEdits(0, []), '')
  assert.equal(droppedEdits(1, ['city']), 'The table was reloaded: pending changes to rows that moved or are gone were dropped; pending values of city were dropped: the rows have no such column now')
})

test('rowsMoved: a row is its primary key, also after the key itself or its neighbours were changed', () => {
  const cols = [{ name: 'id', pk: true }, { name: 'v' }], old = [['5', 'a'], ['6', 'b'], ['7', 'c']]
  const next = [['7', 'b'], ['8', 'c'], ['6', 'a']] // each key went up by one, and the rows came in another order
  const sent = { ...emptyPend(), edits: { r0: { id: '6' }, r1: { id: '7' }, r2: { id: '8' } } }
  const to = rowsMoved(cols, old, next, sent)
  assert.deepEqual(['r0', 'r1', 'r2'].map(to), ['r2', 'r0', 'r1'])
  assert.equal(rowsMoved(cols, old, next)('r0'), undefined) // 5 is not there
  assert.equal(to('n1'), undefined)
  // deleted, and its key taken by a new row: not the same row
  assert.equal(rowsMoved(cols, old, old, { ...emptyPend(), deletes: new Set(['r1']) })('r1'), undefined)
  assert.equal(rowsMoved(cols, old, old, { ...emptyPend(), edits: { r1: { id: { $: 'default' } } } })('r1'), undefined) // nobody knows its key
})

test('a generated column takes no value and Tab passes it over', () => {
  const c = [{ name: 'id', pk: true }, { name: 'sum', computed: true }, { name: 'name' }, { name: 'up', computed: true }]
  assert.match(computedNote(c[1]), /^sum is a generated column/)
  assert.equal(computedNote(c[0]) + computedNote(undefined), '')
  assert.deepEqual([besideCell(c, 0, 0, 1), besideCell(c, 0, 2, 1), besideCell(c, 1, 2, -1), besideCell(c, 1, 0, -1)], [{ r: 0, c: 2 }, { r: 1, c: 0 }, { r: 1, c: 0 }, { r: 0, c: 2 }])
  assert.deepEqual(besideCell(cols, 0, 1, 1), { r: 1, c: 0 })
})

test('a staged change stays on an element of a list only while its place holds the same element', () => {
  const list = (...v) => ({ columns: [{ name: 'index', pk: true }, { name: 'value' }], cells: v.map((x, i) => [String(i), x]) })
  const was = elements('redis', list('a', 'b', 'c')), now = elements('redis', list('a', 'NEW', 'b', 'c')), k = (i) => `r["${i}"]`
  assert.deepEqual([0, 1, 2, 3].map((i) => sameElement(was, now, k(i))), [true, false, false, false])
  assert.equal(sameElement(undefined, now, k(0)), false) // not known what it was made on
  assert.equal(sameElement(elements('redis', list('••••••')), elements('redis', list('••••••')), k(0)), false)
  const hidden = elements('redis', { columns: [{ name: 'index', pk: true }], cells: [['0']] })
  assert.equal(sameElement(hidden, hidden, k(0)), false)
  const hash = { columns: [{ name: 'field', pk: true }, { name: 'value' }], cells: [['f', '1']] }
  assert.equal(elements('redis', hash), undefined) // a field is a name, as is the key of a table that has a column called index
  assert.equal(elements('postgres', list('a')), undefined)
  assert.equal(sameElement(undefined, undefined, 'r["f"]'), true)
})

test('newerValues names what a staged change stands on now, in the words of the terminal', () => {
  const rows = (name) => (k) => ({ r2: ['2', name] })[k]
  const p = { ...emptyPend(), edits: { r2: { name: 'mine' } } }
  assert.equal(newerValues(p, cols, rows('a'), rows('b')), 'Reloaded: name of id=2 is b now (it was a), yours is mine')
  assert.equal(newerValues(p, cols, rows(null), rows('b')), 'Reloaded: name of id=2 is b now (it was NULL), yours is mine')
  assert.equal(newerValues({ ...p, edits: { r2: { name: { $: 'null' } } } }, cols, rows('a'), rows('b')), 'Reloaded: name of id=2 is b now (it was a), yours is NULL')
  assert.equal(newerValues(p, cols, rows('a'), rows('a')), '')
  assert.equal(newerValues(p, cols, rows('a'), () => undefined), '') // the row is gone: droppedEdits says that
  assert.equal(newerValues({ ...emptyPend(), deletes: new Set(['r2']) }, cols, rows('a'), rows('b')), 'Reloaded: name of id=2 is b now (it was a), and the row is still marked to be deleted')
})

test('a new row stands under the row it was made on, and one behind the last row stays there', () => {
  const rows = ['r1', 'r2', 'r3'].map((key) => ({ key })), n = (id) => ({ id, vals: {} }), order = (ins, l = rows) => withNew(l, ins, (x) => ({ key: 'n' + x.id })).map((r) => r.key).join(' ')
  let ins = addUnder([], [n(1)], 'r2')
  ins = addUnder(ins, [n(2)], 'n1') // a copy of the copy
  assert.equal(order(ins), 'r1 r2 n1 n2 r3')
  ins = addUnder(ins, [n(3), n(4)], 'r2') // the original again: right under it
  ins = addUnder(ins, [n(5)], 'n3')
  assert.equal(order(ins), 'r1 r2 n3 n5 n4 n1 n2 r3')
  ins = addUnder(addUnder(addUnder(ins, [n(6)], 'r1'), [n(7)], null), [n(8)], 'r3')
  assert.equal(order(ins), 'r1 n6 r2 n3 n5 n4 n1 n2 r3 n8 n7')
  assert.equal(order(ins, [rows[2], rows[1], rows[0]]), 'r3 n8 r2 n3 n5 n4 n1 n2 r1 n6 n7') // sorted: with their rows
  assert.equal(order(ins, [rows[0]]), 'r1 n6 n3 n5 n4 n1 n2 n7 n8') // rows that are not there any more
  assert.deepEqual(order(ins.filter((x) => x.id !== 1)), 'r1 n6 r2 n3 n5 n4 n2 r3 n8 n7') // the others stay when one goes
  const p = inPlace({ ...emptyPend(), inserts: ins }, withNew(rows, ins, (x) => ({ key: 'n' + x.id })))
  assert.deepEqual(p.inserts.map((x) => x.id), [6, 3, 5, 4, 1, 2, 8, 7]) // sent in the order of the page
  assert.deepEqual([rowAbove([...rows, { key: 'n1' }], 'n1', emptyPend()), rowAbove([...rows, { key: 'n1' }], 'n1', { ...emptyPend(), inserts: [n(1)] }), rowAbove(rows, 'r2', emptyPend())], ['r3', undefined, undefined])
  const cols = [{ name: 'id', pk: true }, { name: 'v' }]
  const moved = onNewRows({ ...emptyPend(), inserts: [{ id: 1, vals: {}, under: 'r0' }, { id: 2, vals: {}, under: 'r1' }] }, cols, [['1', 'a'], ['2', 'b']], [['3', 'c'], ['1', 'a']])
  assert.deepEqual(moved.p.inserts.map((x) => x.under), ['r1', undefined])
  assert.equal(moved.uncopied, 0)
  assert.equal(storedRow({ id: 1, vals: { id: '7', v: 'x' } }, cols, [['1', 'a'], ['7', 'x']]), 1)
  assert.equal(storedRow({ id: 1, vals: { v: 'x' } }, cols, [['1', 'x']]), -1) // the server made the key
})
