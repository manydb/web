// Run: node --test tests/wkb.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWkb, geomOf, hexBytes, draw } from '../src/utils/wkb.ts'

test('little endian point', () => {
  const p = parseWkb(hexBytes('0101000000000000000000F03F0000000000000040'))
  assert.deepEqual(p.geom, { type: 'Point', c: [1, 2] })
})

test('big endian polygon with a hole', () => {
  const ring = (pts) => '00000005'.slice(0, 0) + pts.length.toString(16).padStart(8, '0') + pts.map(([x, y]) => f64(x) + f64(y)).join('')
  const f64 = (n) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); return b.toString('hex') }
  const hex = '0000000003' + '00000002' + ring([[0, 0], [4, 0], [4, 4], [0, 0]]) + ring([[1, 1], [2, 1], [2, 2], [1, 1]])
  assert.deepEqual(parseWkb(hexBytes(hex)).geom.c, [[[0, 0], [4, 0], [4, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 1]]])
})

test('EWKB with SRID, as bytes and as the hex text of PostGIS', () => {
  const hex = '0101000020E6100000000000000000F03F0000000000000040'
  assert.equal(geomOf(hex).srid, 4326)
  assert.deepEqual(geomOf('\\x' + hex), geomOf(hex))
})

test('MySQL 4 byte SRID prefix, Z flag, multipoint', () => {
  assert.deepEqual(geomOf('\\xE6100000' + '0101000000000000000000F03F0000000000000040'), { geom: { type: 'Point', c: [1, 2] }, srid: 4326, dims: 2 })
  const z = Buffer.alloc(1 + 4 + 24); z[0] = 1; z.writeUInt32LE(0x80000001, 1); z.writeDoubleLE(1, 5); z.writeDoubleLE(2, 13); z.writeDoubleLE(3, 21)
  assert.deepEqual(parseWkb(new Uint8Array(z)).geom.c, [1, 2, 3])
  const mp = '0104000000' + '02000000' + '0101000000000000000000F03F0000000000000040' + '010100000000000000000008400000000000001040'
  assert.deepEqual(parseWkb(hexBytes(mp)).geom.parts.map((p) => p.c), [[1, 2], [3, 4]])
})

test('not geometry', () => {
  assert.equal(geomOf('hello world, not hex'), null)
  assert.equal(geomOf('\\x89504e470d0a1a0a0000000d49484452'), null)
  assert.equal(parseWkb(hexBytes('0101000000')), null) // truncated
})

test('draw fits a viewBox', () => {
  const d = draw(parseWkb(hexBytes('010200000002000000000000000000000000000000000000000000000000000040000000000000F03F')).geom)
  assert.equal(d.lines.length, 1)
  assert.ok(d.viewBox.split(' ').length === 4)
})

// decoded counts the bytes that hex is turned into while f runs
const decoded = (f) => {
  const Real = globalThis.Uint8Array
  let n = 0
  globalThis.Uint8Array = class extends Real { constructor(...a) { super(...a); n += this.length } }
  try { return [f(), n] } finally { globalThis.Uint8Array = Real }
}

test('a large binary value that is no geometry is not decoded', () => {
  const rest = 'ab'.repeat(1_000_000)
  for (const head of ['ffd8ffe000104a46494600010100', '0000001866747970', '00000100', '0001000000', '0000000000']) // JPEG, MP4, ICO, TrueType, zeros
    for (const at of ['\\x', '']) assert.deepEqual(decoded(() => geomOf(at + head + rest)), [null, 0], at + head)
})

test('hex to bytes', () => {
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  assert.deepEqual(Buffer.from(hexBytes(all.toString('hex'))), all)
  assert.deepEqual(Buffer.from(hexBytes(all.toString('hex').toUpperCase())), all)
  for (const bad of ['0', '0g', 'zz', '0 ']) assert.equal(hexBytes(bad), null)
})
