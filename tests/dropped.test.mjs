// Run: node --test tests/dropped.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { importable } from '../src/utils/dropped.ts'

test('a file that the import dialog reads can be dropped on a table, in the sidebar and on the grid', () => {
  for (const n of ['a.csv', 'a.TSV', 'a.txt', 'a.json', 'a.sql', 'a.parquet', 'a.pq', 'a.csv.gz', 'a.sql.gz']) assert.ok(importable(n), n)
  for (const n of ['a.png', 'a.db', 'csv', 'a.csv.zip']) assert.ok(!importable(n), n)
  for (const f of ['tools/ImportDialog', 'sidebar/Sidebar']) assert.match(readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8'), /importable\(f\.name\)/)
  assert.match(readFileSync(new URL('../src/routes/Workspace.tsx', import.meta.url), 'utf8'), /importable\(f\.name\)/)
})
