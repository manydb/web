// The texts of geometries come from the engine: tests/geom.json is internal/db/testdata/geom.json there, and the engine writes and reads its cases.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { copiedGeom, geomText, isCutGeom, joinShown, rowGeom } from '../src/utils/geom.ts'
import { geomOf } from '../src/utils/wkb.ts'

const cases = JSON.parse(readFileSync(new URL('./geom.json', import.meta.url), 'utf8'))

test('the map reads every geometry that the engine has a text for, with its SRID', () => {
  for (const c of cases) {
    const p = geomOf(c.cell)
    assert.ok(p, c.text)
    assert.equal(`${p.geom.type.toUpperCase()}`, /^(?:SRID=\d+;)?([A-Z]+)/.exec(c.text)[1], c.text)
    assert.equal(p.srid || 0, Number(/^SRID=(\d+);/.exec(c.text)?.[1] ?? 0), c.text)
  }
})

test('a cell shows the text of the engine until it is changed', () => {
  for (const c of cases) {
    const row = { cells: ['1', c.cell], geom: { 1: c.text }, state: 'clean' }
    assert.equal(geomText(row, 1, c.cell), c.text)
    assert.equal(geomText(row, 0, '1'), undefined)
    assert.equal(geomText(row, 1, 'POINT(9 9)'), undefined) // what was typed shows as it was typed
    assert.deepEqual(rowGeom(row, (i) => row.cells[i]), { 1: c.text })
  }
  assert.equal(geomText({ cells: [cases[0].cell], state: 'clean' }, 0, cases[0].cell), undefined) // no text is made up here
})

test('the copy of a row shows the geometries it still has', () => {
  const [a, b] = cases, columns = [{ name: 'id' }, { name: 'p' }, { name: 'q' }]
  const src = { cells: ['1', a.cell, b.cell], geom: { 1: a.text, 2: b.text } }
  const geom = copiedGeom(columns, { p: a.cell, q: 'POINT(9 9)' }, src)
  assert.deepEqual(geom, { 1: a.text })
  assert.equal(geomText({ cells: ['', '', ''], geom, state: 'new' }, 1, a.cell), a.text)
  assert.equal(copiedGeom(columns, { p: 'x' }, src), undefined)
  assert.equal(copiedGeom(columns, { p: a.cell }, undefined), undefined)
})

test('more rows bring their texts along', () => {
  assert.deepEqual(joinShown({ 0: { 1: 'A' } }, 100, { 0: { 1: 'B' }, 7: { 2: 'C' } }), { 0: { 1: 'A' }, 100: { 1: 'B' }, 107: { 2: 'C' } })
  assert.deepEqual(joinShown({ 0: { 1: 'A' } }, 100, undefined), { 0: { 1: 'A' } })
  assert.equal(joinShown(undefined, 0, undefined), undefined)
})

test('the start of a long geometry is known as one', () => {
  assert.ok(isCutGeom('LINESTRING(0 0,1…'))
  assert.ok(!isCutGeom('LINESTRING(0 0,1 1)'))
})
