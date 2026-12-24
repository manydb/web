// Run: node --test tests/calls.test.mjs  (which words of the SQL editor take the colour of a function)
import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { MySQL, PostgreSQL, StandardSQL, sql } from '@codemirror/lang-sql'
import { calls } from '../src/components/query/calls.ts'

// CodeMirror parses for some 20 ms when a state is made and goes on later, so on a busy machine a new state can hold half a tree.
// The parse is finished here however long it takes; calls reads the tree of the state, which the next state takes over.
const names = (text, dialect = StandardSQL) => {
  const first = EditorState.create({ doc: text, extensions: [sql({ dialect })] })
  assert.ok(ensureSyntaxTree(first, text.length, Infinity), 'the parse is finished')
  return calls(first.update({}).state, 0, text.length).map((c) => text.slice(c.from, c.to))
}

test('a name or a function keyword with a bracket behind it is a call', () => {
  for (const d of [StandardSQL, PostgreSQL, MySQL]) assert.deepEqual(names('select count(*), round(sum(o.total), 2), LEFT(a, 1) from orders o', d), ['count', 'round', 'sum', 'LEFT'])
})

test('other keywords, columns, strings and comments are not', () => {
  assert.deepEqual(names("select a, count from t where a in(1) and b = 'max(1)' -- min(2)"), [])
})

test('a table with its columns is not a call', () => {
  assert.deepEqual(names('insert into t(a) values(1); insert into app.t(a) select 1; create table z(a int); create index i on t(a); with q(a) as (select lower(b) from t) select 1'), ['lower'])
})

test('the names are found on a machine too slow to parse the text at once', (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => (now += 30)) // more than the parser gets, at each look at the clock
  assert.deepEqual(names('select count(*), round(sum(o.total), 2), LEFT(a, 1) from orders o'), ['count', 'round', 'sum', 'LEFT'])
})
