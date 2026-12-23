import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { once } from '../src/utils/once.ts'

test('once: one load for all who ask, there at once afterwards, and asked for again after a failure', async () => {
  let n = 0, ok = false
  const part = once(async () => { n++; if (!ok) throw new Error('gone'); return 'part' })
  await assert.rejects(part.get(), /gone/)
  assert.equal(part.now(), undefined)
  ok = true
  assert.deepEqual(await Promise.all([part.get(), part.get()]), ['part', 'part'])
  assert.equal(n, 2)
  assert.equal(part.now(), 'part')
})

// One static import of a part anywhere puts it back into the script that every page loads, and nothing else would show it.
test('a part that loads later is imported by nobody at the start', () => {
  const root = new URL('../src/', import.meta.url)
  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f))
  const read = (f) => readFileSync(new URL(f, root), 'utf8')
  const parts = [...(read('components/parts.tsx') + read('components/query/useVim.ts')).matchAll(/import\('[./]+\/(?:\w+\/)*(\w+)'\)/g)].map((m) => m[1])
  assert.ok(parts.length > 15, String(parts))
  // parts that use another part's file are loaded later themselves
  const later = new Set(files.filter((f) => parts.includes(f.replace(/^.*\/|\.tsx?$/g, ''))))
  for (const f of files) {
    if (later.has(f)) continue
    for (const m of read(f).matchAll(/^import (?!type )[^\n]*? from '[^']*\/(\w+)'/gm)) assert.ok(!parts.includes(m[1]), `${f} imports ${m[1]}: take it from components/parts`)
  }
})
