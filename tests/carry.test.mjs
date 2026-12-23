// Run: node --test tests/carry.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { carriedOf, hold, letGo, otherServer, reconnectText, stopsText } from '../src/utils/carry.ts'

test('the question before a reconnect counts what is kept and what is lost', () => {
  assert.equal(reconnectText(0, 0, false), 'The open tabs stay.')
  assert.equal(reconnectText(1, 0, false), 'The open tabs stay. 1 unsent change in table tabs is kept.')
  assert.equal(reconnectText(2, 3, true), 'The open tabs stay. 2 unsent changes in table tabs are kept. 3 unsent changes in query results or a table structure will be lost. An open transaction is rolled back.')
  assert.equal(stopsText(false, 0), '')
  assert.equal(reconnectText(0, 0, false, stopsText(true, 1)), 'The open tabs stay. The running statement is cancelled. A job is still running and is stopped.')
  assert.equal(stopsText(false, 2), '2 jobs are still running and are stopped.')
})
test('held changes are handed to one tab', () => {
  const a = hold({ offset: 1 }), b = hold({ offset: 2 })
  assert.equal(carriedOf(a).offset, 1)
  letGo(a)
  assert.equal(carriedOf(a), undefined)
  assert.equal(carriedOf(b).offset, 2)
  assert.equal(carriedOf(undefined), undefined)
})

test('a connection that was edited to another server is told apart', () => {
  const pg = { driver: 'postgres', host: 'db1', port: 5432 }
  assert.equal(otherServer(pg, { ...pg }), '')
  assert.match(otherServer(pg, { ...pg, host: 'db2' }), /on db1:5432, now it goes to db2:5432/)
  assert.match(otherServer(pg, { ...pg, port: 5433 }), /db1:5433/)
  assert.match(otherServer(pg, { ...pg, driver: 'mysql' }), /\(postgres\).*\(mysql\)/)
  assert.match(otherServer({ ...pg, place: 'a' }, { ...pg, place: 'b' }), /another SSH host, proxy, file or account/)
  assert.equal(otherServer({ ...pg, place: 'a' }, { ...pg, place: 'a' }), '')
  assert.equal(otherServer({ driver: 'sqlite' }, { driver: 'sqlite', host: '', port: 0 }), '')
})
