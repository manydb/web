// Run: node --test tests/clip.test.mjs
// One format for copied rows and one way to read them, in the browser and the terminal (engine#906): TestClipboardFormat in internal/ui runs the same cases.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatRows, parseClip, plainText } from '../src/utils/copy.ts'

const { copies, pastes } = JSON.parse(readFileSync(new URL('./clip.json', import.meta.url), 'utf8'))
const csv = { Delimiter: ',', Quote: '"' }

for (const c of copies) test('copy: ' + c.name, () => {
  assert.equal(plainText(c.rows), c.text)
  assert.deepEqual(parseClip(c.text, csv), c.rows)
  assert.deepEqual(parseClip(c.text), c.rows)
  for (const NullAs of ['NULL', '\\N']) { const set = { ...csv, NullAs }; assert.deepEqual(parseClip(formatRows('CSV', c.rows[0].map(() => ({ name: 'a' })), c.rows, set, 'postgres'), set), c.rows) }
  assert.deepEqual(parseClip(formatRows('CSV', c.rows[0].map(() => ({ name: 'a' })), c.rows, csv, 'postgres'), csv), c.rows.map((r) => r.map((v) => v ?? ''))) // without null_as CSV has no NULL
})
for (const c of pastes) test('paste: ' + c.name, () => {
  assert.deepEqual(parseClip(c.text, { ...csv, ...c.csv }), c.rows)
  if (c.cells) assert.deepEqual(parseClip(c.text), c.cells)
})
