import test from 'node:test'
import assert from 'node:assert/strict'
import { systemCaps, systemTables } from '../src/utils/system.ts'

test('the tables of the server are its own, by dialect', () => {
  for (const s of ['pg_catalog', 'information_schema', 'crdb_internal', 'pg_extension']) assert.equal(systemTables('postgres', s), true, s)
  for (const s of ['public', 'page', 'pg_temp_3', '', undefined]) assert.equal(systemTables('postgres', s), false, String(s))
  assert.equal(systemTables('duckdb', 'pg_catalog'), true)
  assert.equal(systemTables('duckdb', 'pg_mine'), false)
  assert.equal(systemTables('mysql', 'information_schema'), false)
})

test('systemCaps leaves out what would change such a table, and hands other caps on as they are', () => {
  const caps = { Dialect: 'postgres', Schemas: true }
  assert.equal(systemCaps(caps, 'public'), caps)
  assert.deepEqual(systemCaps(caps, 'pg_catalog'), { ...caps, NoEdit: true, NoDesign: true, NoDrop: true, NoBulkUpdate: true })
})
