// (E)WKB -> geometry, for the quick look map. The text of a geometry is the engine's (db.WKT): see geom.ts. Point, LineString, Polygon, Multi*, GeometryCollection,
// both byte orders, the EWKB SRID flag and Z / M, plus the ISO 1000/2000/3000 type codes.
// shortcut: no curve / surface types (CircularString, TIN...), those cells stay hex, add them to the switch in read().
export type Geom =
  | { type: 'Point'; c: number[] }
  | { type: 'LineString'; c: number[][] }
  | { type: 'Polygon'; c: number[][][] }
  | { type: 'MultiPoint' | 'MultiLineString' | 'MultiPolygon' | 'GeometryCollection'; parts: Geom[] }
export type Parsed = { geom: Geom; srid?: number; dims: number } // dims: 2, 3 (Z or M) or 4

const NAMES = ['', 'Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'] as const

class Reader {
  o = 0
  b: Uint8Array
  v: DataView
  constructor(b: Uint8Array) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength) }
  need(n: number) { if (this.o + n > this.b.length) throw new Error('short') }
  u8() { this.need(1); return this.v.getUint8(this.o++) }
  u32(le: boolean) { this.need(4); const x = this.v.getUint32(this.o, le); this.o += 4; return x }
  f64(le: boolean) { this.need(8); const x = this.v.getFloat64(this.o, le); this.o += 8; return x }
}

function read(r: Reader, dimsOut: { n: number; srid?: number }, top: boolean): Geom {
  const le = r.u8() === 1
  let t = r.u32(le), dims = 2
  if (t & 0x80000000) dims++
  if (t & 0x40000000) dims++
  if (t & 0x20000000) { const s = r.u32(le); if (top) dimsOut.srid = s }
  t &= 0x0fffffff
  if (t >= 1000 && t < 4000) { dims = t >= 3000 ? 4 : 3; t %= 1000 } // ISO: 1000 Z, 2000 M, 3000 ZM
  if (top) dimsOut.n = dims
  const name = NAMES[t]
  if (!name) throw new Error('type')
  const pt = () => Array.from({ length: dims }, () => r.f64(le))
  const count = () => { const n = r.u32(le); if (n > 5_000_000) throw new Error('count'); return n }
  const pts = () => Array.from({ length: count() }, pt)
  switch (name) {
    case 'Point': return { type: name, c: pt() }
    case 'LineString': return { type: name, c: pts() }
    case 'Polygon': return { type: name, c: Array.from({ length: count() }, pts) }
    default: return { type: name, parts: Array.from({ length: count() }, () => read(r, dimsOut, false)) }
  }
}

export function parseWkb(b: Uint8Array): Parsed | null {
  if (b.length < 9 || (b[0] !== 0 && b[0] !== 1)) return null
  try {
    const o: { n: number; srid?: number } = { n: 2 }
    const r = new Reader(b)
    const geom = read(r, o, true)
    if (r.o !== b.length) return null // trailing bytes: not (only) a geometry
    return { geom, srid: o.srid, dims: o.n }
  } catch { return null }
}

const digit = (c: number) => (c & 15) + (c > 57 ? 9 : 0) // of '0'-'9', 'a'-'f' and 'A'-'F'
export function hexBytes(h: string): Uint8Array | null {
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) return null
  const b = new Uint8Array(h.length / 2)
  for (let i = 0; i < b.length; i++) b[i] = (digit(h.charCodeAt(2 * i)) << 4) | digit(h.charCodeAt(2 * i + 1))
  return b
}

// startsWkb looks at the byte order and the type code alone (the first 5 bytes, as hex)
function startsWkb(head: string): boolean {
  if (!/^0[01][0-9a-f]{8}$/i.test(head)) return false
  const [a, b, c, d] = head.slice(2).match(/../g)!
  let t = parseInt(head[1] === '1' ? d + c + b + a : a + b + c + d, 16) & 0x0fffffff
  if (t >= 1000 && t < 4000) t %= 1000
  return t > 0 && t < NAMES.length
}

// geomOf reads a grid cell: "\x..." binary (MySQL / SQL Server: after a 4 byte SRID prefix in MySQL's case) or the plain hex EWKB PostGIS prints.
export function geomOf(v: string | null): Parsed | null {
  if (v === null || v.length < 18) return null
  const o = v.startsWith('\\x') ? 2 : 0
  const tryAt = (at: number) => { const b = startsWkb(v.slice(at, at + 10)) ? hexBytes(v.slice(at)) : null; return b && parseWkb(b) }
  const p = tryAt(o); if (p) return p
  const m = tryAt(o + 8), srid = m && hexBytes(v.slice(o, o + 8)) // MySQL stores 4 bytes SRID (little endian) in front of the WKB
  return m && srid ? { ...m, srid: m.srid ?? new DataView(srid.buffer).getUint32(0, true) } : null
}

// ---- map: the geometry as SVG paths in a fitted box ----------------------------------------------------------
export type Drawing = { viewBox: string; points: [number, number][]; lines: string[]; polys: string[]; r: number }
export function draw(g: Geom): Drawing | null {
  const pts: [number, number][] = [], lines: number[][][] = [], polys: number[][][][] = []
  const walk = (x: Geom) => {
    switch (x.type) {
      case 'Point': if (!x.c.some(Number.isNaN)) pts.push([x.c[0], x.c[1]]); break
      case 'LineString': if (x.c.length) lines.push(x.c); break
      case 'Polygon': if (x.c.length) polys.push(x.c); break
      default: x.parts.forEach(walk)
    }
  }
  walk(g)
  const all = [...pts, ...lines.flat().map((c) => [c[0], c[1]] as [number, number]), ...polys.flat(2).map((c) => [c[0], c[1]] as [number, number])]
  if (!all.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const w = x1 - x0, h = y1 - y0, span = Math.max(w, h) || 1, pad = span * 0.08
  // y grows downwards in SVG, so latitude is flipped
  const fy = (y: number) => y1 + y0 - y
  const path = (c: number[][], close: boolean) => c.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${fy(p[1])}`).join('') + (close ? 'Z' : '')
  return {
    viewBox: `${x0 - pad} ${y0 - pad} ${w + 2 * pad || 1} ${h + 2 * pad || 1}`,
    points: pts.map(([x, y]) => [x, fy(y)]),
    lines: lines.map((c) => path(c, false)),
    polys: polys.map((rings) => rings.map((r) => path(r, true)).join('')),
    r: span * 0.015,
  }
}
