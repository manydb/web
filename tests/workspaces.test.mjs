// Run: node --test tests/workspaces.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }
globalThis.sessionStorage = store()
globalThis.localStorage = store()
const { openSessions, loadTabs, lastWorkspaces, remember, tabsFor } = await import('../src/utils/workspaces.ts')

test('P2-29: valid JSON of the wrong shape reads like nothing stored', () => {
  for (const bad of ['5', '[]', '"x"', 'true']) {
    sessionStorage.setItem('manydb-open', bad); localStorage.setItem('manydb-last', bad)
    assert.deepEqual(openSessions(), {}); assert.deepEqual(lastWorkspaces(), {})
    assert.doesNotThrow(() => remember('a', 's1'))
    sessionStorage.removeItem('manydb-open')
  }
  for (const bad of ['{}', '[]', '5', '{"tabs":3,"active":[0,0]}', '{"tabs":[],"active":"x"}']) {
    sessionStorage.setItem('manydb-tabs-s1', bad)
    assert.equal(loadTabs('s1'), null, bad)
  }
  sessionStorage.setItem('manydb-tabs-s1', '{"tabs":[{"kind":"query"},null],"active":[1,0],"split":false}')
  assert.deepEqual(loadTabs('s1'), { tabs: [{ kind: 'query' }], active: [1, 0], split: false })
})

test('tabs of tables come back only on their own database', () => {
  const v = { tabs: [{ kind: 'table' }, { kind: 'query', text: 'a' }, { kind: 'diagram' }, { kind: 'query', text: 'b' }], active: [3, 0], split: false, database: 'alpha' }
  assert.deepEqual(tabsFor(v, 'alpha'), { v, gone: 0 })
  assert.equal(tabsFor({ ...v, database: undefined }, 'beta').gone, 0) // saved by an older version
  const r = tabsFor(v, 'beta')
  assert.equal(r.gone, 2)
  assert.deepEqual(r.v.tabs.map((t) => t.text), ['a', 'b'])
  assert.deepEqual(r.v.active, [1, 0]) // the same tab stays in front
})
