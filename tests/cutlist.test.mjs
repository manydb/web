// Run: node --test tests/cutlist.test.mjs  (the terminal has the same rules: internal/ui/finder.go, internal/db/redisarg.go)
import test from 'node:test'
import assert from 'node:assert/strict'
import { asksServer, isCut, redisArg, redisWord, withFound } from '../src/utils/cutlist.ts'

const keys = (...n) => n.map((Name) => ({ Schema: '', Name, Kind: 'table', Detail: 'string' }))

test('a list is cut when it reached the limit and holds fewer than the server has', () => {
  const caps = { ObjectLimit: 2 }
  assert.equal(isCut(caps, keys('a'), undefined), false)
  assert.equal(isCut(caps, keys('a', 'b'), 2), false)
  assert.equal(isCut(caps, keys('a', 'b'), 3), true)
  assert.equal(isCut(caps, keys('a', 'b'), undefined), true) // the server did not say
  assert.equal(isCut({}, keys('a', 'b'), 3), false)
})
test('only a cut list or a pattern asks the server', () => {
  const caps = { ObjectLimit: 2 }
  assert.equal(asksServer(caps, true, 'a'), true)
  assert.equal(asksServer(caps, false, 'a'), false)
  assert.equal(asksServer(caps, false, 'a*'), true)
  assert.equal(asksServer(caps, true, ''), false)
  assert.equal(asksServer({}, false, 'a*'), false)
})
test('found keys join the list once, in order', () => {
  const l = keys('b', 'd')
  assert.deepEqual(withFound(l, keys('c', 'd', 'a')).map((o) => o.Name), ['a', 'b', 'c', 'd'])
  assert.equal(withFound(l, keys('b')), l)
})
test('a key is written as one argument', () => {
  assert.equal(redisArg('user:1.x-y'), 'user:1.x-y')
  assert.equal(redisArg('a b"c\\'), '"a b\\"c\\\\"')
  assert.equal(redisArg("it's"), '"it\'s"')
  assert.equal(redisArg('emoji:😀'), '"emoji:😀"')
  assert.equal(redisArg('a\n\u0001'), '"a\\n\\x01"')
  assert.equal(redisArg(''), '""')
  assert.equal(redisArg('"\\xff"'), '"\\xff"') // written as an argument already
})
test('the word before the cursor is the whole argument', () => {
  const at = (s) => s.slice(redisWord(s))
  assert.equal(at('GET user:1'), 'user:1')
  assert.equal(at('GET "a b:c'), '"a b:c')
  assert.equal(at('GET "a \\" b'), '"a \\" b')
  assert.equal(at('GET "a b" x'), 'x')
  assert.equal(at("DEL it's a"), 'a')
  assert.equal(at('GET '), '')
})
