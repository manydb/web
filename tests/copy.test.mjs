// Run: node --test tests/copy.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { copiedColumn, formatRows, parseClip, plainText, readClip, withoutHeader } from '../src/utils/copy.ts'
import { columnText } from '../src/utils/selection.ts'

test('#50: rows copied as plain text are pasted as the same cells', () => {
  const rows = [['1', 'two\nlines', null], ['2', 'a\tb', ''], ['3', '"quoted"', 'he said "x", twice'], ['4', 'crlf\r\nend', 'x'], ['5', '=1+1\nx', '\tindented']]
  assert.deepEqual(parseClip(plainText(rows)), rows)
  assert.equal(plainText([['1', 'Ann, Bo'], ['2', null]]), '1\tAnn, Bo\n2\tNULL') // nothing to quote: as before
})
test('#50: one value is copied as it is', () => {
  assert.equal(plainText([['two\n"lines"']]), 'two\n"lines"')
  assert.equal(plainText([[null]]), 'NULL')
})
test('what the app copied pastes back as the same cells', () => {
  const same = (rows, text) => { assert.deepEqual(readClip(text), rows); assert.deepEqual(readClip(text.replace(/\n/g, '\r\n')), rows) } // Windows changes the line breaks
  for (const v of ['two\nlines', '"a"\tb', 'ends\n', '', 'NULL', null, '=1+1']) same([[v]], plainText([[v]]))
  const col = ['one', 'two\nlines', null]
  same(col.map((v) => [v]), columnText(3, 0, (r) => col[r]))
  const rows = [['Ann, Bo', 'x\ny'], [null, '']]
  same(rows, formatRows('CSV', [{ name: 'a' }, { name: 'b' }], rows, {}, 'postgres'))
  assert.deepEqual(readClip('two\nlines'), [['two'], ['lines']]) // text from elsewhere: every line is a row
})
test('engine#568: NULL and the word NULL stay apart in the copied text', () => {
  const rows = [['1', null, 'NULL', '']]
  assert.equal(plainText(rows), '1\tNULL\t"NULL"\t')
  assert.deepEqual(parseClip(plainText(rows)), rows)
  const col = [null, 'NULL', 'x']
  assert.deepEqual(parseClip(columnText(3, 0, (r) => col[r])), col.map((v) => [v]))
  assert.equal(columnText(1, 0, () => 'NULL'), 'NULL') // one value is copied as it is
})
test('#50: text from elsewhere', () => {
  assert.deepEqual(parseClip('a\tb\r\nc\td\r\n\r\n'), [['a', 'b'], ['c', 'd']]) // trailing blank lines are no rows
  assert.deepEqual(parseClip('"a\tb'), [['"a', 'b']]) // a quote that never closes is text
  assert.deepEqual(parseClip('"a" b\tc'), [['"a" b', 'c']])
  assert.deepEqual(parseClip('a\t\n\nb'), [['a', ''], [''], ['b']])
  assert.deepEqual(parseClip(''), [])
})

test('#189: the header line of "CSV with Header" is not pasted as a row', () => {
  const cols = [{ name: 'id' }, { name: '-a' }, { name: 'b' }], names = cols.map((c) => c.name), rows = [['1', 'x', null], ['2', 'y', '']]
  const paste = (text) => withoutHeader(readClip(text), names)
  assert.deepEqual(paste(formatRows('CSV with Header', cols, rows, {}, 'postgres')), rows)
  assert.deepEqual(paste("id\t'-a\n7\tz"), [['7', 'z']]) // from elsewhere, the first columns only
  assert.deepEqual(paste(formatRows('CSV', cols, rows, {}, 'postgres')), rows)
  assert.deepEqual(paste('id\t-a\tb'), [['id', '-a', 'b']]) // one row alone is data
  assert.deepEqual(paste('id\tb\n1\t2'), [['id', 'b'], ['1', '2']]) // other columns than the grid's first ones
})

test('the terminal copies the same text for the same cells, and a whole column keeps its values apart', () => { // TestCopiedTextKeepsPlaces in internal/ui (engine#751)
  const cells = [['x', 'y', '3'], ['tab\tin', 'line\nbreak', '5'], ['"q" x', 'say "hi"', null], ['=1\n2', '\tt', 'NULL'], ['', 'a\n', '']]
  assert.equal(plainText(cells), 'x\ty\t3\n"tab\tin"\t"line\nbreak"\t5\n"""q"" x"\tsay "hi"\tNULL\n"\'=1\n2"\t"\'\tt"\t"NULL"\n\t"a\n"\t')
  assert.deepEqual(parseClip(plainText(cells)), cells)
  for (const c of [0, 1, 2]) assert.deepEqual(parseClip(columnText(4, c, (r) => cells[r][c])), cells.slice(0, 4).map((r) => [r[c]]))
})

test('engine#926: INSERT Statement keeps text that is in no code page on SQL Server', () => { // TestLiteralKeepsUnicode in internal/db has the same cases
  const insert = (dialect, v) => formatRows('INSERT Statement', [{ name: 'name' }], [[v]], {}, dialect, 't').replace(/^.* VALUES \((.*)\);$/, '$1')
  for (const [v, mssql, other] of [
    ['Ünï 日本語 🙂', "N'Ünï 日本語 🙂'", "'Ünï 日本語 🙂'"], ['日本 €', "N'日本 €'", "'日本 €'"], ["it's é", "N'it''s é'", "'it''s é'"], ["it's", "'it''s'", "'it''s'"], ['', "''", "''"], [null, 'NULL', 'NULL'],
  ]) {
    assert.equal(insert('mssql', v), mssql)
    for (const d of ['postgres', 'mysql', 'oracle', 'sqlite']) assert.equal(insert(d, v), other)
  }
})

test('CSV follows null_as and decimal, as the export does (the terminal has the same cases in internal/ui/clipboard_test.go)', () => {
  const cols = [{ name: 'n', type: 'numeric(10,2)' }, { name: 'f', type: 'double precision' }, { name: 's', type: 'text' }, { name: 'x', type: 'text' }], rows = [['-29.50', '1.25', '1.5', null]]
  const csv = (c) => formatRows('CSV', cols, rows, c, 'postgres'), own = { Delimiter: ';', Decimal: ',', NullAs: 'NUL' }
  assert.equal(csv({}), '-29.50,1.25,1.5,')
  assert.equal(csv(own), '-29,50;1,25;1.5;NUL')
  assert.equal(csv({ ...own, QuoteMode: 'always', Quote: "'" }), "'-29,50';'1,25';'1.5';'NUL'")
  assert.equal(formatRows('CSV', [cols[3]], [[null]], {}, 'postgres'), '""')
})

test('a copied column says how many values it has, and that there are more', () => {
  assert.equal(copiedColumn(1, 'id', ''), 'Copied 1 value of id')
  assert.equal(copiedColumn(300, 'id', 'the query returns more'), 'Copied only the loaded 300 values of id: the query returns more')
})

test('engine#980: INSERT Statement leaves out the columns that the server computes', () => { // TestGridCopyFormats in the engine does the same
  const cols = [{ name: 'id' }, { name: 'vf', computed: true }], rows = [['1', 'x']]
  assert.equal(formatRows('INSERT Statement', cols, rows, {}, 'mssql', 't'), "INSERT INTO [t] ([id]) VALUES ('1');")
  assert.equal(formatRows('INSERT Statement', cols.slice(1), [['x']], {}, 'mssql', 't'), "INSERT INTO [t] ([vf]) VALUES ('x');")
})
