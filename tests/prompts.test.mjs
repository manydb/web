// Run: node --test tests/prompts.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { askMatch, confirm, dropPrompt, setPromptHost } from '../src/utils/prompts.ts'

test('dropPrompt answers the open question with no and takes it down', async () => {
  let shown
  setPromptHost((r) => { shown = r })
  const a = askMatch('Type customers', 'customers'), b = (dropPrompt(), confirm('Send?'))
  assert.equal(await a, null)
  assert.equal(shown.title, 'Send?')
  dropPrompt()
  assert.equal(await b, false)
  assert.equal(shown, null)
  const c = confirm('Again?')
  shown.resolve(true)
  assert.equal(await c, true)
  shown = 'untouched'
  dropPrompt() // nothing is open
  assert.equal(shown, 'untouched')
  setPromptHost(null)
})
