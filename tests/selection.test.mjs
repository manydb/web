// Run: node --test tests/m15_copy.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { clipCell, unclipCell } from '../src/utils/copy.ts'
import { cellsAs, columnIds, columnText, rectOf, rectSize } from '../src/utils/selection.ts'

const cols = [{ name: 'id', type: 'int' }, { name: 'name', type: 'text' }, { name: 'note', type: 'text' }]
const data = [['1', 'a,b', null], ['2', 'c|d', 'x']]
const cell = (r, c) => data[r][c]
const csv = { Delimiter: ',', Quote: '"', LineBreak: '\n' }
const all = { r0: 0, r1: 1, c0: 0, c1: 2 }

test('cells as CSV, TSV (Plain), JSON, Markdown', () => {
  assert.equal(cellsAs('CSV', all, cols, cell, csv, 'postgres'), '1,"a,b",\n2,c|d,x')
  assert.equal(cellsAs('CSV with Header', all, cols, cell, csv, 'postgres'), 'id,name,note\n1,"a,b",\n2,c|d,x')
  assert.equal(cellsAs('Plain', all, cols, cell, csv, 'postgres'), '1\ta,b\tNULL\n2\tc|d\tx')
  assert.deepEqual(JSON.parse(cellsAs('JSON', all, cols, cell, csv, 'postgres')), [{ id: '1', name: 'a,b', note: null }, { id: '2', name: 'c|d', note: 'x' }])
  assert.equal(cellsAs('Markdown Table', all, cols, cell, csv, 'postgres'), '| id | name | note |\n| --- | --- | --- |\n| 1 | a,b | NULL |\n| 2 | c\\|d | x |')
})

test('a sub-rectangle keeps only its columns; INSERT and HTML work too', () => {
  const r = { r0: 1, r1: 1, c0: 1, c1: 2 }
  assert.equal(cellsAs('CSV with Header', r, cols, cell, csv, 'postgres'), 'name,note\nc|d,x')
  assert.equal(cellsAs('INSERT Statement', r, cols, cell, csv, 'postgres', 't'), `INSERT INTO "t" ("name", "note") VALUES ('c|d', 'x');`)
  assert.match(cellsAs('HTML', r, cols, cell, csv, 'postgres'), /<td>c\|d<\/td>/)
})

test('INSERT for BigQuery escapes with a backslash, on one line', () => {
  const one = { r0: 0, r1: 0, c0: 0, c1: 0 }
  assert.equal(cellsAs('INSERT Statement', one, [{ name: 'a', type: 'STRING' }], () => "it's\n\\", csv, 'bigquery', 't'), "INSERT INTO `t` (`a`) VALUES ('it\\'s\\n\\\\');")
})

test('JSON keeps the column order, even for integer-like names', () => {
  const yc = [{ name: 'name', type: 'text' }, { name: '2024', type: 'int' }]
  const out = cellsAs('JSON', { r0: 0, r1: 0, c0: 0, c1: 1 }, yc, (_, c) => ['a', '7'][c], csv, 'postgres')
  assert.equal(out, '[\n  {\n    "name": "a",\n    "2024": "7"\n  }\n]')
})

test('rectOf and columnText', () => {
  assert.deepEqual(rectOf(null, 3, 2), { r0: 3, r1: 3, c0: 2, c1: 2 })
  assert.equal(rectSize(all), 6)
  assert.equal(columnText(2, 2, cell), 'NULL\nx')
})

test('#86: columnIds tells columns of one name apart and never takes a name that is there', () => {
  assert.deepEqual(columnIds(['id', 'name']), ['id', 'name'])
  assert.deepEqual(columnIds(['id', 'id', 'id']), ['id', 'id (2)', 'id (3)'])
  assert.deepEqual(columnIds(['id', 'id', 'id (2)']), ['id', 'id (3)', 'id (2)'])
})

test('#292: a column without a name gets an id, and never the name of another column', () => {
  assert.deepEqual(columnIds(['', 'a', '']), ['(no name)', 'a', '(no name) (2)'])
  assert.deepEqual(columnIds(['', '(no name)']), ['(no name) (2)', '(no name)'])
  assert.deepEqual(columnIds(['(no name)', '']), ['(no name)', '(no name) (2)'])
})

test('INSERT escapes a backslash where the engine reads one as an escape', () => {
  const one = [{ name: 'note', type: 'text' }], v = () => "a\\'b", r = { r0: 0, r1: 0, c0: 0, c1: 0 }
  assert.ok(cellsAs('INSERT Statement', r, one, v, csv, 'influxql', 't').includes("'a\\\\''b'"))
  assert.ok(cellsAs('INSERT Statement', r, one, v, csv, 'athena', 't').includes("'a\\''b'"))
})

test('a formula is defused on copy, numbers stay numbers, and a paste gives the copied value back', () => {
  const vals = ['=1+1', '+x', '-id', '@SUM(A1)', '\tx', '\rx', "'=1", "''+x", "'-5", "'abc", 'it is', '', '-42', '+1.5', '-1e3', '-.5', '-Inf', '1-2']
  const want = ["'=1+1", "'+x", "'-id", "'@SUM(A1)", "'\tx", "'\rx", "''=1", "'''+x", "''-5", "'abc", 'it is', '', '-42', '+1.5', '-1e3', '-.5', '-Inf', '1-2']
  assert.deepEqual(vals.map(clipCell), want)
  assert.deepEqual(want.map(unclipCell), vals)
  assert.equal(clipCell(null), 'NULL')

  const c = [{ name: '-id', type: 'int' }, { name: 't', type: 'text' }], f = (r, i) => [['-42', '=HYPERLINK("x")'], ['7', null]][r][i], two = { r0: 0, r1: 1, c0: 0, c1: 1 }
  assert.equal(cellsAs('CSV with Header', two, c, f, csv, 'postgres'), `'-id,t\n-42,"'=HYPERLINK(""x"")"\n7,`)
  assert.equal(cellsAs('Plain', two, c, f, csv, 'postgres'), `-42\t'=HYPERLINK("x")\n7\tNULL`)
  assert.equal(columnText(2, 1, f), `'=HYPERLINK("x")\nNULL`)
  // the other formats are not opened as a sheet: the value stays as it is
  assert.match(cellsAs('INSERT Statement', two, c, f, csv, 'postgres'), /'=HYPERLINK\("x"\)'/)
  assert.equal(JSON.parse(cellsAs('JSON', two, c, f, csv, 'postgres'))[0].t, '=HYPERLINK("x")')
})
