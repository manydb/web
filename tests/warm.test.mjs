import test from 'node:test'
import assert from 'node:assert/strict'
import { browserEnv, warm } from '../src/utils/warm.ts'
import { once } from '../src/utils/once.ts'

const tick = () => new Promise((r) => setTimeout(r))
// a browser whose frames and idle time come when the test says so
function fake(saveData = false) {
  const frames = [], idles = []
  return { frames, idles, env: { frame: (f) => frames.push(f), idle: (f) => idles.push(f), saveData } }
}

test('warm: loads after two frames and only when the browser is idle', () => {
  let n = 0
  const b = fake()
  warm(async () => { n++ }, b.env)
  b.frames.shift()()
  assert.equal(b.idles.length, 0)
  b.frames.shift()()
  assert.equal(n, 0)
  b.idles.shift()()
  assert.equal(n, 1)
})

test('warm: nothing is loaded when the user asked to save data', () => {
  const b = fake(true)
  warm(() => assert.fail('loaded'), b.env)
  assert.equal(b.frames.length + b.idles.length, 0)
})

test('warm: a failure is silent, and the real load asks again', async () => {
  let n = 0
  const part = once(async () => { if (!n++) throw new Error('gone'); return 'part' })
  warm(part.get, { frame: (f) => f(), idle: (f) => f(), saveData: false }) // an unhandled rejection would fail this test
  await tick()
  assert.equal(part.now(), undefined)
  assert.equal(await part.get(), 'part')
  assert.equal(n, 2)
})

test('warm: the browser is asked for idle time with a limit, or for a timer where it has none, and for its data saver', () => {
  const asked = []
  const w = { requestAnimationFrame() {}, navigator: { connection: { saveData: true } }, setTimeout: (f, ms) => asked.push(['timer', ms]) }
  assert.equal(browserEnv(w).saveData, true)
  assert.equal(browserEnv({ ...w, navigator: {} }).saveData, false)
  browserEnv(w).idle(() => {})
  browserEnv({ ...w, requestIdleCallback: (f, o) => asked.push(['idle', o.timeout]) }).idle(() => {})
  assert.deepEqual(asked, [['timer', 200], ['idle', 2000]])
})
