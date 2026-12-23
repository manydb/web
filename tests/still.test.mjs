// Run: node --test tests/still.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (f) => readFileSync(new URL('../src/components/' + f, import.meta.url), 'utf8')

test('what is opened all day does not animate in: Open anything, the diagram menu, a flyout of a context menu', () => {
  assert.doesNotMatch(src('shell/Palette.tsx'), /animate-/)
  assert.doesNotMatch(src('diagram/DiagramCanvas.tsx'), /animate-/)
  assert.match(src('shell/TabMenu.tsx'), /data-submenu[^\n]*animation: 'none'/)
})

test('a right click on the diagram does not capture the pointer, or its menu would not know the table', () => {
  assert.match(src('diagram/DiagramCanvas.tsx'), /const down = [^\n]*\n\s*if \(e\.button === 2\) return/)
})
