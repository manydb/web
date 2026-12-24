// Run: node --test tests/exportsaved.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
const src = readFileSync(new URL('../src/utils/api.ts', import.meta.url), 'utf8')
const exportSaved = new Function(stripTypeScriptTypes(src.match(/export const (exportSaved = .*)\n/)[0].replace('export ', '')) + '; return exportSaved')()
test('exportSaved: a cut result and a note of the server are said', () => {
  assert.equal(exportSaved(0, ''), 'Export saved')
  assert.equal(exportSaved(2, ''), 'Export saved: only the first 2 rows, the query returns more')
  assert.equal(exportSaved(0, 'Written as binary: b'), 'Export saved. Written as binary: b')
})
