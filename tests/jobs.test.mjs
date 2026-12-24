// Run: node --test tests/jobs.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (f) => readFileSync(new URL('../src/components/' + f, import.meta.url), 'utf8')

test('P2-37/38: jobs error shown, unknown action is a no-op', () => {
  const s = src('admin/JobsDrawer.tsx')
  assert.match(s, /Could not load jobs/)
  assert.match(s, /: dismiss\(j\) : notify|it\.action === 'close' \? dismiss\(j\)/)
})

test('engine#994: a finished job with an error or output opens its whole message', () => {
  const s = src('admin/JobsDrawer.tsx')
  const shows = new Function('return ' + s.match(/export const jobShows = (.*)/)[1].replace(/\(action: string, j: \{.*?\}\)/, '(action, j)'))()
  assert.equal(shows('message', { done: true, err: 'exit status 1' }), true)
  assert.equal(shows('message', { done: true, err: '', lines: ['a warning'] }), true)
  assert.equal(shows('message', { done: true, err: '', lines: [] }), false)
  assert.equal(shows('message', { done: false, err: '', lines: ['so far'] }), false)
  assert.match(s, /'GET', `\/sessions\/\$\{sid\}\/jobs\/\$\{job\.id\}`/) // all of the output, not the end of it that the list has
})
