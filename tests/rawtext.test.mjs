import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatRows, keepCopy, plainText, readClip } from '../src/utils/copy.ts'
import { dupVals, newerValues } from '../src/utils/pending.ts'
import { cellText, held, kindOf, pasted, typedOver } from '../src/utils/rawtext.ts'

const raw = { $text: '61ff62' }, shown = (v, server) => (v === undefined ? server : v === null || v.$ === 'null' ? null : typeof v === 'string' ? v : 'other')

test('engine#1128: a copied row holds the bytes of a text that is not UTF-8', () => {
  const cols = [{ name: 'id', auto: true }, { name: 'bad' }, { name: 'looks' }, { name: 'n' }], cells = ['1', '\\x61ff62', '\\x61ff62', null], bad = (i) => (i === 1 ? 'notText' : undefined)
  assert.deepEqual(dupVals(cols, cells, undefined, shown, undefined, bad), { bad: raw, looks: '\\x61ff62', n: { $: 'null' } })
  assert.deepEqual(dupVals(cols, cells, { bad: 'typed', looks: raw }, shown, undefined, bad), { bad: 'typed', looks: raw, n: { $: 'null' } })
  assert.deepEqual(held({ $: 'null' }, '\\x61ff62', 'notText', shown), null)
})

test('engine#1128: it is copied as \\x and hex digits, and the own paste has the bytes', () => {
  const cols = [{ name: 'a' }, { name: 'b' }], rows = [[raw, 'é']]
  for (const [fmt, want] of [['Plain', '\\x61ff62\té'], ['CSV', '\\x61ff62,é'], ['JSON', '"a": "\\\\x61ff62"'], ['HTML', '<td>\\x61ff62</td><td>é</td>'], ['Markdown Table', '| \\x61ff62 | é |'],
    ['INSERT Statement', "VALUES (CAST(X'61ff62' AS TEXT), 'é');"]]) assert.ok(formatRows(fmt, cols, rows, {}, 'sqlite').includes(want), fmt) // TestCopyOfTextThatIsNotUTF8 in internal/ui
  assert.deepEqual(readClip(plainText(rows)), rows)
  assert.deepEqual(readClip(formatRows('CSV', cols, rows, {}, 'sqlite')), rows)
  assert.deepEqual(readClip(plainText([[raw]])), [[raw]])
})

test('INSERT Statement writes the bytes of a binary column, and a text that only reads like them as text', () => {
  const insert = (dialect, type, v) => formatRows('INSERT Statement', [{ name: 'c', type }], [[v]], {}, dialect, 't').replace(/^.* VALUES \((.*)\);$/, '$1')
  assert.equal(insert('sqlite', 'BLOB', '\\x00ff'), "X'00ff'")
  assert.equal(insert('mysql', 'varbinary(8)', '\\x00ff'), "X'00ff'")
  assert.equal(insert('mssql', 'varbinary', '\\x00ff'), '0x00ff')
  assert.equal(insert('postgres', 'bytea', '\\x00ff'), "'\\x00ff'")
  assert.equal(insert('sqlite', 'TEXT', '\\x00ff'), "'\\x00ff'")
  assert.equal(insert('clickhouse', 'String', raw), "X'61ff62'")
})

test('hex digits typed over such a text are the bytes of a text', () => {
  assert.deepEqual(typedOver(raw, '\\x61ff63'), { $text: '61ff63' })
  assert.equal(typedOver(raw, '\\x6162'), 'ab')
  assert.deepEqual(typedOver(raw, '\\x5c78'), { $text: '5c78' }) // the text \x: as a string the server would read it as digits
  assert.equal(typedOver(raw, '\\x6'), '\\x6') // the server says what is wrong with it
  assert.equal(typedOver(raw, 'plain'), 'plain')
  assert.equal(typedOver('text', '\\x61ff63'), '\\x61ff63')
  assert.equal(cellText(raw), '\\x61ff62')
  const p = { edits: { r0: { b: raw } }, deletes: new Set(), inserts: [] }
  assert.match(newerValues(p, [{ name: 'id', pk: true }, { name: 'b' }], () => ['1', 'x'], () => ['1', 'y']), /yours is \\x61ff62$/)
})

test('engine#1148: in SQLite a copied cell stays the text or the bytes it is', () => {
  const text = { $text: '5c7830306666' }, bytes = { $bytes: '00ff' }, cols = [{ name: 'b', type: 'BLOB' }, { name: 's', type: 'TEXT' }]
  const row = { cells: ['\\x00ff', '\\x00ff'], isText: [0] }, cells = row.cells.map((v, i) => held(undefined, v, kindOf('sqlite', row, i), shown))
  assert.deepEqual(cells, [text, bytes])
  assert.deepEqual(row.cells.map((v, i) => held(undefined, v, kindOf('mysql', row, i), shown)), row.cells) // the column says what it is
  assert.deepEqual(dupVals(cols, row.cells, undefined, shown, undefined, (i) => kindOf('sqlite', row, i)), { b: text, s: bytes })
  assert.deepEqual(cells.map(cellText), row.cells)
  for (const [fmt, want] of [['Plain', '\\\\x00ff\t\\x00ff'], ['CSV', '\\\\x00ff,\\x00ff']]) { // clipMarked of the terminal: one more backslash for the text in the BLOB column
    const t = formatRows(fmt, cols, [cells], {}, 'sqlite')
    assert.equal(t, want)
    assert.deepEqual(readClip(t, {})[0].map((v, i) => pasted('sqlite', cols[i].type, v)), [text, bytes])
    keepCopy('something else', []) // another browser tab, or the terminal
    assert.deepEqual(readClip(t, {})[0].map((v, i) => pasted('sqlite', cols[i].type, v)), [text, '\\x00ff'])
  }
  assert.equal(plainText([[text]], ['BLOB'], 'sqlite'), '\\x00ff') // one value alone is copied as it is
  assert.equal(formatRows('INSERT Statement', cols, [cells], {}, 'sqlite', 't'), `INSERT INTO "t" ("b", "s") VALUES ('\\x00ff', X'00ff');`)
  assert.deepEqual(cells.map((v) => pasted('mysql', 'blob', v)), ['\\x00ff', '\\x00ff'])
  assert.equal(pasted('sqlite', 'BLOB', '\\x00ff'), '\\x00ff') // typed digits, or those of another program, are bytes there
  assert.equal(pasted('sqlite', 'TEXT', '\\\\x00ff'), '\\\\x00ff')
  assert.equal(pasted('sqlite', 'BLOB', '\\\\server\\x00'), '\\\\server\\x00')
  assert.deepEqual(typedOver(text, '\\x00ff'), text) // the editor was closed as it is
  assert.equal(typedOver(text, '\\x01'), '\\x01')
})
