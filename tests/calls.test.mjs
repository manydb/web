// Run: node --test tests/calls.test.mjs  (which words of the SQL editor take the colour of a function)
import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { MySQL, PostgreSQL, StandardSQL, sql } from '@codemirror/lang-sql'
import { calls } from '../src/components/query/calls.ts'

const names = (text, dialect = StandardSQL) => { const s = EditorState.create({ doc: text, extensions: [sql({ dialect })] }); return calls(s, 0, text.length).map((c) => text.slice(c.from, c.to)) }

test('a name or a function keyword with a bracket behind it is a call', () => {
  for (const d of [StandardSQL, PostgreSQL, MySQL]) assert.deepEqual(names('select count(*), round(sum(o.total), 2), LEFT(a, 1) from orders o', d), ['count', 'round', 'sum', 'LEFT'])
})

test('other keywords, columns, strings and comments are not', () => {
  assert.deepEqual(names("select a, count from t where a in(1) and b = 'max(1)' -- min(2)"), [])
})

test('a table with its columns is not a call', () => {
  assert.deepEqual(names('insert into t(a) values(1); insert into app.t(a) select 1; create table z(a int); create index i on t(a); with q(a) as (select lower(b) from t) select 1'), ['lower'])
})
