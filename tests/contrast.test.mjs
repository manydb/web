// Run: node --test tests/contrast.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PRESETS, onAccent, onCell, onNotice, themeStyle } from '../src/utils/theme.ts'

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

test('#97: the text on a connection colour is the more readable of the two', () => {
  for (const c of ['#e5484d', '#2e5cb8', '#7aa2f7', '#808080', '#000000', '#ffffff', ...PRESETS.map((p) => p[1])]) {
    const got = onAccent(c), other = got === '#16161e' ? '#f6f5f1' : '#16161e'
    assert.ok(contrast(got, c) >= contrast(other, c) - 0.02, c)
  }
  assert.ok(contrast(onAccent('#e5484d'), '#e5484d') >= 4.5)
})

test('dim text holds 4.5:1 on the canvas and the panel in both themes (DESIGN.md)', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const all = (v) => [...css.matchAll(new RegExp(`--${v}: (#[0-9a-f]{6})`, 'g'))].map((m) => m[1])
  const grounds = { canvas: all('canvas'), panel: all('panel') }
  assert.equal(all('ink-3').length, grounds.canvas.length)
  for (const v of ['ink-2', 'ink-3']) all(v).forEach((ink, i) => { for (const g in grounds) assert.ok(contrast(ink, grounds[g][i]) >= 4.5, `${v} ${ink} on ${g} ${grounds[g][i]}`) })
  all('on-edit').forEach((ink, i) => assert.ok(contrast(ink, all('edit')[i]) >= 4.5, 'the staged-changes count'))
})

test('the colours a connection can be given: the dark theme draws the stored codes, the light theme a counterpart that reads on its grounds', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const all = (v) => [...css.matchAll(new RegExp(`--${v}: (#[0-9a-f]{6})`, 'g'))].map((m) => m[1])
  const canvas = all('canvas'), panel = all('panel') // dark, light by the system's setting, light by name
  for (const [name, code] of PRESETS) {
    const drawn = all('c-' + name)
    assert.equal(drawn.length, canvas.length, `--c-${name} in every theme block`)
    assert.equal(drawn[0], code, `${name}: the dark theme draws the stored code`)
    assert.equal(drawn[1], drawn[2], `${name}: one light value`)
    for (const ground of [canvas[1], panel[1]]) assert.ok(contrast(drawn[1], ground) >= 4.5, `${name} ${drawn[1]} on ${ground}`)
    assert.ok(contrast('#ffffff', drawn[1]) >= 4.5, `white text on ${name} ${drawn[1]}`)
  }
})

test('#256: a message can be read on the notification_bg of any theme', () => {
  const on = (notification_bg, fg) => onNotice({ notification_bg, ...(fg && { fg }) })
  assert.equal(on('#e7e7e8', '#383a42'), '#383a42', "One Half Light: the theme's own text reads on it")
  assert.equal(on('#ccc', '#222'), '#222', 'the short form')
  assert.equal(on('#d1d3de', '#5a7fd0'), '#000000', "a text colour that does not read there")
  for (let v = 0; v < 256; v++) { const bg = '#' + v.toString(16).padStart(2, '0').repeat(3); assert.ok(contrast(on(bg), bg) >= 4.5, bg); assert.ok(contrast(on(bg, '#808080'), bg) >= 4.5, bg) }
  assert.equal(onNotice({ fg: '#ffffff' }), undefined, 'no notification_bg: the bar has the text colour, the message the canvas')
  assert.equal(onNotice(null), undefined)
  assert.equal(on('teal'), 'var(--ink)', 'a colour that cannot be worked out')
})

test('manydb/engine#684: text in the accent takes the shade the theme has for it, and the accent where it has none', () => {
  const of = (Colors) => themeStyle({ Name: 'light', Colors })
  assert.equal(of({ accent: '#56949f', accent_text: '#427179' })['--accent-ink'], '#427179')
  assert.equal(of({ accent: '#56949f' })['--accent-ink'], undefined, 'the stylesheet: var(--accent)')
})

test("#349: the text of the cursor's cell can be read on the cell_selection of any theme", () => {
  const on = (cell_selection, sel_cell_fg) => onCell({ cell_selection, ...(sel_cell_fg && { sel_cell_fg }) })
  assert.equal(on('#7aa2f7', '#1a1b26'), '#1a1b26', "the theme's own text reads on it")
  assert.equal(on('#56949f', '#faf4ed'), '#000000', 'Rose Pine Dawn: its own text has 3.14:1')
  assert.equal(onCell({ sel_cell_fg: '#ffffff' }), undefined, 'no cell_selection: the cell keeps the text colour')
})
