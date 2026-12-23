import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { applyTheme } from '../src/utils/theme.ts'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const script = /<script>([^]*?)<\/script>/.exec(html)[1]

function page(store = new Map()) {
  const vars = new Map(), attrs = new Set()
  const root = {
    dataset: {}, classList: { toggle() {} }, setAttribute: (n) => attrs.add(n), removeAttribute: (n) => attrs.delete(n),
    style: { setProperty: (n, v) => vars.set(n, String(v)), removeProperty: (n) => vars.delete(n), getPropertyValue: (n) => vars.get(n) ?? '' },
  }
  return { vars, root, store, document: { documentElement: root }, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } }
}
// wear applies a theme as the app does, on the page p
function wear(p, theme, web) {
  Object.assign(globalThis, { document: p.document, requestAnimationFrame: () => {} })
  Object.defineProperty(globalThis, 'localStorage', { value: p.localStorage, configurable: true })
  applyTheme(theme, web)
}

test('the first frame has the background of styles.css, dark and light', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.deepEqual([...html.matchAll(/--first: (#[0-9a-f]{6})/g)].map((m) => m[1]), [...css.matchAll(/--canvas: (#[0-9a-f]{6})/g)].map((m) => m[1]))
})

test('the script in index.html puts on what applyTheme kept', () => {
  const p = page()
  p.vars.set('--side-w', '300px') // a pane size on the same element is not the theme's
  wear(p, { Name: 'light', Colors: { window_bg: '#fafafa', accent: '#123456', 'color.red': '#ff0000' } }, { fontSize: 15 })
  const next = page(p.store)
  runInNewContext(script, next)
  assert.equal(next.root.dataset.theme, 'light')
  assert.deepEqual(Object.fromEntries(next.vars), { '--window-bg': '#fafafa', '--accent': '#123456', '--c-red': '#ff0000', '--fs': '15px' })

  wear(p, { Name: 'auto', Colors: null }) // back to the system's: nothing of the old theme stays
  const last = page(p.store)
  runInNewContext(script, last)
  assert.equal(last.root.dataset.theme, undefined)
  assert.equal(last.vars.size, 0)
})

test('the script in index.html takes a first visit, a damaged entry and blocked storage', () => {
  for (const v of [undefined, 'null', '{"theme"', '[]', '7']) { const p = page(new Map(v === undefined ? [] : [['manydb-look', v]])); runInNewContext(script, p); assert.equal(p.vars.size, 0); assert.equal(p.root.dataset.theme, undefined) }
  const p = page()
  p.localStorage = { getItem() { throw new Error('blocked') } }
  runInNewContext(script, p)
})
