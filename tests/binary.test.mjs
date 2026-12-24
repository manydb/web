// Run: node --test tests/binary.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { sniff, base64Of, bytesOfBase64, bytesOfHex, hexOfBytes, isBinCell, startOf } from '../src/utils/binary.ts'

test('sniff and base64', () => {
  assert.equal(sniff(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])).mime, 'image/png')
  assert.equal(sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg')
  assert.equal(sniff(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')).mime, 'image/webp')
  assert.equal(sniff(new TextEncoder().encode('%PDF-1.7')).kind, 'pdf')
  assert.equal(sniff(new TextEncoder().encode('plain')), null)
  assert.deepEqual(bytesOfBase64(base64Of(Uint8Array.from([1, 2, 255]))), Uint8Array.from([1, 2, 255]))
})

test('hex of a value of any size', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i)
  assert.equal(hexOfBytes(all, ''), Buffer.from(all).toString('hex'))
  assert.equal(hexOfBytes(Uint8Array.from([0, 10, 255])), '00 0a ff')
  assert.equal(hexOfBytes(new Uint8Array()), '')
  assert.deepEqual(bytesOfHex(hexOfBytes(all)), all)
  for (const bad of ['0', '0g', 'zz']) assert.equal(bytesOfHex(bad), null)
  for (const [v, is] of [['\\x', true], ['\\x0aFF', true], ['\\x0', false], ['\\xzz', false], ['0a', false], ['', false], [null, false]]) assert.equal(isBinCell(v), is, String(v))
  // web#265: a repeated group in the pattern threw at 4 MB, and these run while the editor is drawn
  const big = new Uint8Array(6_000_000).fill(0xab), hex = hexOfBytes(big)
  assert.equal(hex.length, 17_999_999)
  assert.equal(bytesOfHex(hex).length, big.length)
  assert.equal(isBinCell('\\x' + 'ab'.repeat(6_000_000)), true)
  assert.equal(isBinCell('x'.repeat(6_000_000)), false)
})
test('startOf does not cut a character in half', () => {
  assert.equal(startOf('ab😀c', 3), 'ab')
  assert.equal(startOf('ab😀c', 4), 'ab😀')
})
