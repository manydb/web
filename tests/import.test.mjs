// Run: node --test tests/import.test.mjs
// autoMap is pure; the test strips the types so node can load the function from ImportDialog.tsx.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
const src = readFileSync(new URL('../src/components/tools/ImportDialog.tsx', import.meta.url), 'utf8')
const body = src.match(/export function autoMap[\s\S]*?\n}\n/)[0]
  .replace('export function autoMap(file: string[], table: string[], match: string, create: boolean): Record<string, string>', 'function autoMap(file, table, match, create)')
  .replace('const out: Record<string, string> = {}', 'const out = {}')
  .replace('new Set<string>()', 'new Set()')
const autoMap = new Function(body + '; return autoMap')()
test('autoMap', () => {
  assert.deepEqual(autoMap(['ID', 'x'], ['id', 'y'], 'name', false), { ID: 'id', x: '' })
  assert.deepEqual(autoMap(['ID', 'x'], ['id', 'y'], 'both', false), { ID: 'id', x: 'y' })
  assert.deepEqual(autoMap(['a', 'b'], ['p', 'q'], 'order', false), { a: 'p', b: 'q' })
  assert.deepEqual(autoMap(['a'], [], 'both', true), { a: 'a' })
})

test('withPicked: what was mapped by hand stays, as long as both columns are there', () => {
  const withPicked = new Function(stripTypeScriptTypes(src.match(/export function withPicked[\s\S]*?\n}\n/)[0].replace('export ', '')) + '; return withPicked')()
  const table = (c, t) => ['email', 'note'].includes(t)
  assert.deepEqual(withPicked({ name: 'name', mail: '', remark: '' }, { mail: 'email', name: '' }, table), { mapping: { name: '', mail: 'email', remark: '' }, lost: [] })
  assert.deepEqual(withPicked({ 1: 'id', 2: 'name' }, { mail: 'email' }, table), { mapping: { 1: 'id', 2: 'name' }, lost: ['mail'] }) // the header row is read as data now
  assert.deepEqual(withPicked({ mail: '' }, { mail: 'gone' }, table), { mapping: { mail: '' }, lost: ['mail'] })
  assert.deepEqual(withPicked({ constructor: 'x' }, {}, table), { mapping: { constructor: 'x' }, lost: [] })
})

test('a document engine keeps every field of the file under its own name', () => {
  const doc = src.match(/export function docMap[\s\S]*?\n}\n/)[0].replace('export function docMap(file: string[]): Record<string, string>', 'function docMap(file)')
  const docMap = new Function(doc + '; return docMap')()
  assert.deepEqual(docMap(['_id', 'Name', 'zip']), { _id: '_id', Name: 'Name', zip: 'zip' }) // the collection shows _id and name only
  assert.match(src, /documents \? docMap\(prev\.columns\) : autoMap\(/)
  assert.match(src, /documents && !tcols\.includes\(c\) \? \[c, \.\.\.tcols\]/) // the new field is one of the choices
  assert.match(src, /!noKey && <label[^>]*><input type="checkbox" checked=\{create\}/) // DynamoDB cannot create a table without its key
  assert.match(src, /documents = !!info\.data && keepsFields\(info\.data\.caps, source\)/) // of the connection imported into, which a board may take from elsewhere
})

test('Elasticsearch keeps every field of a JSON file, not of a CSV file', () => {
  const api = readFileSync(new URL('../src/utils/api.ts', import.meta.url), 'utf8')
  const body = (name) => api.match(new RegExp(`export const ${name} = \\([^)]*\\) => (.*)`))[1]
  const documentJSON = new Function('caps', 'return ' + body('documentJSON'))
  const keepsFields = new Function('documentJSON', 'caps', 'source', 'return ' + body('keepsFields')).bind(null, documentJSON)
  const got = (Dialect, source) => keepsFields({ Dialect }, source)
  assert.deepEqual([got('elasticsearch', 'json'), got('elasticsearch', 'csv'), got('mongo', 'csv'), got('partiql', 'json'), got('postgres', 'json')], [true, false, true, true, false])
})

test('SQL is an export format only where the engine has an INSERT statement', () => {
  const api = readFileSync(new URL('../src/utils/api.ts', import.meta.url), 'utf8')
  const exportFormats = new Function(api.match(/const NO_INSERT = .*/)[0] + '\n' + api.match(/export const exportFormats = .*/)[0].replace('export ', '').replace('(dialect: string)', '(dialect)') + '\nreturn exportFormats')()
  for (const d of ['mongo', 'redis', 'elasticsearch', 'influxql', 'influxsql']) assert.deepEqual(exportFormats(d).map((f) => f.value), ['csv', 'json', 'xlsx', 'parquet'], d)
  for (const d of ['postgres', 'partiql', 'cql', '']) assert.deepEqual(exportFormats(d).map((f) => f.value), ['csv', 'json', 'sql', 'xlsx', 'parquet'], d)
  for (const f of ['tools/ExportDialog.tsx', 'tools/MultiExportDialog.tsx']) assert.match(dialog(f), /options=\{exportFormats\(/, f)
})

const dialog = (f) => readFileSync(new URL('../src/components/' + f, import.meta.url), 'utf8')

test('P2-48/59: the import dialog sends NULL as, Empty is NULL, Keep formula apostrophe to preview and import', () => {
  const s = dialog('tools/ImportDialog.tsx')
  assert.equal((s.match(/null_as: nullAs \|\| undefined, empty_is_null: emptyNull, keep_formula_quote: keepQuote/g) ?? []).length, 2)
})

test('import dialog wording', () => {
  assert.match(dialog('tools/ImportDialog.tsx'), /\(empty: the \[csv\] null_as setting\)/)
})

test('both export dialogs ask for the INVISIBLE columns of Oracle', () => {
  assert.match(dialog('tools/ExportDialog.tsx'), /invisible: table && !page && invisible/)
  const several = dialog('tools/MultiExportDialog.tsx')
  assert.match(several, /structure: structure && format === 'sql', invisible, job: true/)
  assert.match(several, /Dialect === 'oracle' && <label[^\n]*Include INVISIBLE columns, if any/)
})

test('Header row starts from the [export] header setting', () => {
  const s = dialog('tools/ExportDialog.tsx')
  assert.match(s, /const header = headerPick \?\? meta\?\.export\?\.header \?\? true/) // the setting until the user ticks the box
  assert.doesNotMatch(s, /useState\(true\)/)
  assert.match(s, /setHeaderPick\(e\.target\.checked\)/)
  assert.match(dialog('../utils/api.ts'), /export\?: \{ filename: string; header\?: boolean \}/)
  assert.match(s, /header: format === 'csv' \? header : undefined/)
})
