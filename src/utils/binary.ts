// Bytes helpers for the quick look: hex / base64 views and the image / PDF sniff.
// @ts-ignore: node --test (web/test) needs the .ts extension that tsc refuses
import { hexBytes } from './wkb.ts'

// Binary cells arrive as \x<hex> (db.FormatValue); everything else is text. No repeated group in the test: for one V8 keeps something for
// every round and throws after four million of them, which is a photo of 4 MB.
export const isBinCell = (v: string | null): v is string => v !== null && v.startsWith('\\x') && v.length % 2 === 0 && !/[^0-9a-f]/i.test(v.slice(2))
export const bytesOfHex = (hex: string) => hexBytes(hex.replace(/\s+/g, ''))
const DIGITS = new TextEncoder().encode('0123456789abcdef')
export function hexOfBytes(b: Uint8Array, sep: '' | ' ' = ' '): string {
  const w = 2 + sep.length, out = new Uint8Array(b.length * w).fill(32) // written as bytes: a string for each byte of a photo takes seconds
  for (let i = 0; i < b.length; i++) { out[i * w] = DIGITS[b[i] >> 4]; out[i * w + 1] = DIGITS[b[i] & 15] }
  return new TextDecoder().decode(b.length ? out.subarray(0, out.length - sep.length) : out)
}

// A value longer than CELL_MAX (characters as the server sends them, two for a byte) opens as its start, size and type: laying all of it out
// freezes the page. The terminal's quick look is cut at the same length (quickLookMax). Up to CELL_FULL all of it can still be asked for.
export const CELL_MAX = 256 << 10
export const CELL_FULL = 8 << 20
export const MAX_FILE = 8 << 20 // bytes of a file that is no text, loaded into a cell: they are sent as hex
export const isLarge = (v: string | null): v is string => v !== null && v.length > CELL_MAX
// startOf is the first n characters, without half of a character that is two
export const startOf = (v: string, n: number) => v.slice(0, n).replace(/[\ud800-\udbff]$/, '')
export const sizeText = (bytes: number) => (bytes < 1 << 20 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1 << 20)).toFixed(1)} MB`)
// textOf reads bytes as UTF-8; null = they are not text
export const textOf = (b: Uint8Array) => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b) } catch { return null } }
export function base64Of(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
export function bytesOfBase64(t: string): Uint8Array | null {
  try { return Uint8Array.from(atob(t.replace(/\s+/g, '')), (c) => c.charCodeAt(0)) } catch { return null }
}
const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)
// sniff recognises png, jpeg, gif, webp and pdf by their magic bytes
export function sniff(b: Uint8Array): { kind: 'image' | 'pdf'; mime: string } | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mime: 'image/png' }
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg' }
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return { kind: 'image', mime: 'image/gif' }
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return { kind: 'image', mime: 'image/webp' }
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: 'pdf', mime: 'application/pdf' }
  return null
}
// openInWindow shows text (a cell, SQL cut by sqlParts) in a window of its own: a blob document, so nothing is sent anywhere
export function openInWindow(title: string, text: string | { text: string; apart: boolean }[]) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><body style="margin:0;background:#1a1b26;color:#c0caf5"><pre${typeof text === 'string' ? ' dir="auto"' : ''} style="margin:0;padding:16px;font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word">${typeof text === 'string' ? esc(text) : text.map((p) => (p.apart ? `<bdi>${esc(p.text)}</bdi>` : esc(p.text))).join('')}</pre>`
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  window.open(url, '_blank', 'popup,width=800,height=600')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
