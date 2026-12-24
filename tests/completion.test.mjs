// Run: node --test tests/completion.test.mjs  (ranking and alias rules mirror internal/ui/util.go fuzzy and RankCandidates)
import test from 'node:test'
import assert from 'node:assert/strict'
import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { aliasesIn, completionSource, fuzzy, keywordsFor, rank, splitRef, statementAt, tablesRead } from '../src/components/query/Completion.ts'

test('fuzzy is a case-insensitive subsequence match', () => {
  assert.equal(fuzzy('', 'x'), 0)
  assert.equal(fuzzy('zz', 'users'), null)
  assert.ok(fuzzy('usr', 'users') !== null)
})

test('a prefix match outranks a scattered one', () => {
  const out = rank('us', [{ text: 'status', kind: 'column' }, { text: 'users', kind: 'table' }, { text: 'xyz', kind: 'column' }])
  assert.deepEqual(out.map((c) => c.text), ['users', 'status'])
})

test('aliases and the tables a statement reads', () => {
  assert.deepEqual(aliasesIn('select * from public.customers c join orders as o on 1=1 where x'), { customers: 'public.customers', c: 'public.customers', orders: 'orders', o: 'orders' })
  assert.deepEqual(tablesRead('update a set x=1; insert into b select * from c'), ['a', 'b', 'c'])
  assert.deepEqual(tablesRead('select * from "shop".customers'), ['shop.customers'])
})

test('W-P2-08: alias. on a schema-qualified table keeps the schema', () => {
  const a = aliasesIn('select * from shop.customers c where c.me')
  assert.equal(a.c, 'shop.customers')
  assert.deepEqual(splitRef(a.c), ['shop', 'customers'])
  assert.deepEqual(splitRef('customers'), ['', 'customers'])
  assert.equal(statementAt('select 1; select 2; select 3', 12).trim(), 'select 2')
})

test('#12: every table of a comma-separated FROM resolves', () => {
  const pick = (sql, ...ks) => { const a = aliasesIn(sql); return ks.map((k) => a[k]) }
  assert.deepEqual(pick('select * from customers c, orders o where c.id = o.cid', 'c', 'o'), ['customers', 'orders'])
  assert.deepEqual(pick('select * from customers, app.orders as o, "Items" i order by 1', 'o', 'i'), ['app.orders', 'items'])
  assert.deepEqual(pick('select * from (select a, b from inner_t t) s, orders o', 't', 'o'), ['inner_t', 'orders'])
  assert.deepEqual(pick('select * from a x join b y on x.id = y.id, c z where 1 in (1, 2)', 'x', 'y', 'z'), ['a', 'b', 'c'])
  assert.deepEqual(pick('update a x, b y set x.n = 1, y.m = 2', 'x', 'y', 'm'), ['a', 'b', undefined])
  assert.deepEqual(tablesRead('select * from a x /* , no n */, b y -- , no m'), ['a', 'b'])
  assert.deepEqual(tablesRead('insert into a select p, q from b y'), ['a', 'b'])
  assert.deepEqual(tablesRead('select * from a x, '), ['a'])
})

const redisEnv = (names, more) => ({ kind: 'redis', objects: names.map((Name) => ({ Schema: '', Name, Kind: 'table', Detail: '' })), saved: [], keywords: [], opts: { tables: true, functions: true, keywords: true, prefixSchema: false, addSpace: false, upper: true }, ...more })
// accept completes doc at its end (after is behind the cursor) and takes the entry called label
async function accept(env, doc, label, after = '') {
  let state = EditorState.create({ doc: doc + after })
  const r = await completionSource(() => env)(new CompletionContext(state, doc.length, false))
  const o = r?.options.find((x) => x.label === label)
  if (!o) return r?.options.map((x) => x.label) ?? null
  o.apply({ state, dispatch: (t) => { state = state.update(t).state } }, o, r.from, doc.length)
  return state.doc.toString()
}
test('a Redis key is completed as a whole argument', async () => {
  const env = redisEnv(['user:1:name', 'a b"c'])
  assert.equal(await accept(env, 'GET user:1', 'user:1:name'), 'GET user:1:name')
  assert.equal(await accept(env, 'GET a', 'a b"c'), 'GET "a b\\"c"')
  assert.equal(await accept(env, 'GET "a b', 'a b"c', '"'), 'GET "a b\\"c"') // the editor closed the quote
  assert.equal(await accept(env, 'HGE', 'HGETALL'), 'HGETALL')
})
test('a Redis key that is not listed comes from the server', async () => {
  const asked = [], env = redisEnv(['user:1'], { findKeys: async (t) => { asked.push(t); return [{ Schema: '', Name: 'user:99', Kind: 'table', Detail: '' }] } })
  assert.equal(await accept(env, 'GET user:9', 'user:99'), 'GET user:99')
  await accept(env, 'GET u', 'x'); await accept(env, 'KEYS us*', 'x')
  assert.deepEqual(asked, ['user:9'])
})

test('keywords are offered without a dialect that lists its own, and the MongoDB words keep their case', async () => {
  const labels = async (kind, own, doc, more) => {
    const env = { ...redisEnv([]), kind, keywords: keywordsFor(kind, own), colsOf: async () => [], ...more }
    return (await completionSource(() => env)(new CompletionContext(EditorState.create({ doc }), doc.length, false)))?.options.map((x) => x.label) ?? []
  }
  assert.equal((await labels('sql', undefined, 'sel'))[0], 'SELECT')
  assert.equal((await labels('sql', 'select abort', 'sel')).filter((x) => x === 'SELECT').length, 1)
  assert.ok((await labels('sql', 'select abort', 'abo')).includes('ABORT'))
  assert.equal((await labels('mongo', undefined, 'ISOD'))[0], 'ISODate')
  assert.deepEqual(await labels('sql', undefined, 'sel', { opts: { ...redisEnv([]).opts, keywords: false } }), [])
})
