// Result chart: bars, line and pie over the result columns.
import { useCallback, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, saveBlob } from '../../utils/api'
import { axisLabels, scaleRoom, valueScale } from '../../utils/axis'
import { ask } from '../shell/Dialogs'
import { msg } from '../shell/ui'

export type Series = { kind: string; labels: string[]; values: number[]; series?: { name: string; values: number[] }[] }

export function ChartView({ sid, stmt, columns, cells, notify }: { sid: string; stmt: string; columns: string[]; cells: (string | null)[][]; notify?: (m: string) => void }) {
  const [kind, setKind] = useState('')
  const q = useQuery({ queryKey: ['chart', stmt, columns, cells, kind], queryFn: () => api<Series>('POST', '/chart', { Stmt: stmt, Kind: kind, Columns: columns, Cells: cells }), gcTime: 0 })
  const s = q.data
  const kinds = ['bar', 'line', 'pie']
  const addToBoard = async () => {
    const name = await ask('Metrics board name'); if (!name) return
    try { await api('POST', '/boards', { Name: name, Query: stmt, Kind: kind || s?.kind, Sid: sid }); notify?.(`Added to board ${name}`) } catch (e) { notify?.(msg(e)) }
  }
  const box = useRef<HTMLDivElement>(null)
  // PNG: the SVG is drawn into a canvas with the CSS variables resolved (an image cannot see the page's :root); a pie is a list of bars, so it is drawn directly.
  const savePng = async () => {
    if (!s) return
    const cs = getComputedStyle(document.documentElement), c = document.createElement('canvas'), x = c.getContext('2d')!
    const css = (n: string) => cs.getPropertyValue(n).trim() || '#888'
    try {
      const svg = box.current?.querySelector('svg')
      if (svg) {
        const img = new Image(), url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg).replace(/var\((--[\w-]+)\)/g, (_, n) => css(n))], { type: 'image/svg+xml' }))
        await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url })
        c.width = svg.width.baseVal.value * 2; c.height = svg.height.baseVal.value * 2; x.fillStyle = css('--canvas'); x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height)
        URL.revokeObjectURL(url)
      } else {
        const max = Math.max(...s.values, 1), total = s.values.reduce((a, b) => a + Math.max(b, 0), 0) || 1
        c.width = 1280; c.height = 40 + s.values.length * 36; x.fillStyle = css('--canvas'); x.fillRect(0, 0, c.width, c.height); x.font = '22px monospace'
        s.values.forEach((v, i) => { const y = 36 + i * 36; x.fillStyle = css('--ink-2'); x.fillText(cut(s.labels[i], 22), 20, y); x.fillStyle = css('--accent'); x.fillRect(340, y - 20, (Math.max(v, 0) / max) * 600, 22); x.fillStyle = css('--ink'); x.fillText(`${fmt(v)} (${((Math.max(v, 0) / total) * 100).toFixed(1)}%)`, 960, y) })
      }
      c.toBlob((b) => { if (b) saveBlob(b, 'chart.png'); else notify?.('Could not render the chart') })
    } catch (e) { notify?.(msg(e)) }
  }
  return (
    <div className="flex-1 min-h-30 flex flex-col overflow-auto px-2.5 py-2" ref={box}>
      <div className="flex-none flex flex-wrap items-center gap-2 mb-5" role="group" aria-label="Chart type"><div className="seg">{kinds.map((k) => <button key={k} aria-pressed={(kind || s?.kind) === k} onClick={() => setKind(k)}>{k}</button>)}</div>
        {s && s.values.length > 0 && <><button className="ml-auto" onClick={savePng}>Save as PNG</button><button onClick={addToBoard}>Add to Metrics Board</button></>}</div>
      {q.error && <div className="text-del text-body">{q.error.message}</div>}
      {s && s.values.length === 0 && <div className="text-ink-2 text-body">Nothing to draw: the result has no numeric column.</div>}
      {s && s.values.length > 0 && <Plot s={s} fill />}
    </div>
  )
}

// Plot draws the chart as wide as its place, one unit per pixel: a chart scaled to a narrow panel would scale its labels too.
// fill: it also takes the height of its place (the chart of a result); without it the height is fixed (a panel of a board).
export function Plot({ s, fill }: { s: Series; fill?: boolean }) {
  const [w, setW] = useState(0), [h, setH] = useState(H), [ch, setCh] = useState(CH)
  const legend = many(s).length > 1 ? 22 : 0 // its line above the chart
  const place = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    // the labels follow the font size setting, so the room a character takes does too
    const on = () => { setW(Math.max(200, Math.floor(el.clientWidth))); if (fill) setH(Math.max(H, Math.min(480, Math.floor(el.clientHeight) - legend))); setCh(Math.round((parseFloat(getComputedStyle(el).fontSize) / FONT) * CH * 10) / 10 || CH) }
    on()
    const o = new ResizeObserver(on); o.observe(el)
    return () => o.disconnect()
  }, [fill, legend])
  const W = Math.min(w, fill ? Math.max(760, LEFT + 60 * s.values.length) : 760) // many points take the room they need, a few do not become slabs
  return <div ref={place} className={`text-caption ${fill ? 'flex-1 min-h-[240px]' : ''}`}>{w > 0 && (s.kind === 'pie' ? <Bars s={s} /> : s.kind === 'line' ? <Line s={s} W={W} H={h} ch={ch} /> : <Columns s={s} W={W} H={h} ch={ch} />)}</div>
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))
const cut = (l: string, n = 12) => (l.length > n ? l.slice(0, n - 1) + '…' : l)
const H = 240, PAD = 40, LEFT = 18, FONT = 11, CH = 7 // H: the least height. PAD: the room under the baseline, and the least left of a line for its scale. LEFT: left of the bars, which carry their values. CH: the width of one character of a label at FONT
// a label on the chart. The class sizes it on the page; the fontSize attribute it outranks is for the saved PNG, which has no stylesheet
const LABEL = { className: 'font-mono text-caption', fontSize: FONT, fill: 'var(--ink-2)' }
// a bar: its top corners are rounded, its foot stands square on the zero line. h below zero: it hangs from the line, rounded at its lower end
const bar = (x: number, zero: number, w: number, h: number) => { const r = Math.min(3, w / 2, Math.abs(h)), y = zero - h, q = h < 0 ? y - r : y + r; return `M${x} ${zero}V${q}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${q}V${zero}Z` }
// several y columns: the first keeps the accent, the others step around the hue wheel
const hueOf = (i: number) => (i === 0 ? 'var(--accent)' : `hsl(${(i * 67 + 200) % 360} 55% 58%)`)
const many = (s: Series) => (s.series && s.series.length > 1 ? s.series : [{ name: '', values: s.values }])

function Legend({ list }: { list: { name: string }[] }) {
  if (list.length < 2) return null
  return <div className="flex flex-wrap gap-x-4 gap-y-1 mb-1.5 text-caption font-mono text-ink-2" aria-label="Legend">{list.map((x, i) => <span key={i} className="flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-[2px]" style={{ background: hueOf(i) }} />{x.name}</span>)}</div>
}

function Columns({ s, W, H, ch }: { s: Series; W: number; H: number; ch: number }) {
  const list = many(s), n = s.labels.length || s.values.length
  const all = list.flatMap((x) => x.values), { y } = valueScale(all, 14, H - PAD - (list.length === 1 && all.some((v) => v < 0) ? 14 : 0)) // 14: the room of a value over its bar, or under a negative one
  const gw = (W - LEFT) / n, gap = Math.min(14, gw * 0.23), bw = Math.max((gw - gap) / list.length, 1), axis = axisLabels(s.labels, gw / ch)
  return (
    <div><Legend list={list} />
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block overflow-visible" role="img" aria-label="Bar chart">
      {s.labels.map((label, i) => (
        <g key={i}>
          {list.map((ser, k) => {
            const v = ser.values[i] ?? 0, x = LEFT + i * gw + gap / 2 + k * bw
            return <g key={k}><title>{`${label}${ser.name ? ' / ' + ser.name : ''}: ${fmt(v)}`}</title>
              <path d={bar(x, y(0), bw, y(0) - y(v))} fill={hueOf(k)} />
              {list.length === 1 && fmt(v).length * ch <= gw && <text x={x + bw / 2} y={y(v) + (v < 0 ? 13 : -5)} textAnchor="middle" {...LABEL}>{fmt(v)}</text>}</g>
          })}
          <text x={LEFT + i * gw + gw / 2} y={H - 20} textAnchor="middle" {...LABEL}>{axis[i]}</text>
        </g>
      ))}
      <line x1={LEFT} x2={W} y1={y(0)} y2={y(0)} stroke="var(--rule-2)" />
    </svg></div>
  )
}

function Line({ s, W, H, ch }: { s: Series; W: number; H: number; ch: number }) {
  const list = many(s), all = list.flatMap((x) => x.values), n = s.labels.length || s.values.length
  const { min, max, y } = valueScale(all, 14, H - PAD)
  const left = scaleRoom([fmt(max), fmt(min)], ch, PAD)
  const step = n > 1 ? (W - left - 10) / (n - 1) : 0, axis = axisLabels(s.labels, (step || W) / ch)
  const pt = (v: number, i: number) => [left + i * step, y(v)]
  return (
    <div><Legend list={list} />
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block overflow-visible" role="img" aria-label="Line chart">
      <line x1={left} x2={W} y1={y(0)} y2={y(0)} stroke="var(--rule-2)" />
      {list.map((ser, k) => <g key={k}>
        <polyline fill="none" stroke={hueOf(k)} strokeWidth="2" points={ser.values.map((v, i) => pt(v, i).join(',')).join(' ')} />
        {ser.values.map((v, i) => { const [x, y] = pt(v, i); return <g key={i}><title>{`${s.labels[i]}${ser.name ? ' / ' + ser.name : ''}: ${fmt(v)}`}</title><circle cx={x} cy={y} r={step < 10 ? 1.5 : 3} fill={hueOf(k)} /></g> })}</g>)}
      {axis.map((l, i) => l && <text key={i} x={Math.min(pt(0, i)[0], W - (l.length * ch) / 2)} y={H - 20} textAnchor="middle" {...LABEL}>{l}</text>)}
      <text x="2" y="12" {...LABEL}>{fmt(max)}</text><text x="2" y={H - PAD} {...LABEL}>{fmt(min)}</text>{min < 0 && y(0) > 28 && y(0) < H - PAD - 14 && <text x="2" y={y(0) + 4} {...LABEL}>0</text>}
    </svg></div>
  )
}

// a pie is a sorted bar list: the server sorts it, the share is the label
function Bars({ s }: { s: Series }) {
  const total = s.values.reduce((a, b) => a + Math.max(b, 0), 0) || 1, max = Math.max(...s.values) || 1
  return (
    <div className="font-mono text-caption text-ink-2 max-w-[760px]">
      {s.values.map((v, i) => (
        <div key={i} className="flex items-center gap-2.5 py-1">
          <span className="w-40 max-w-[26%] truncate" title={s.labels[i]}>{s.labels[i]}</span>
          <span className="flex-1 h-3 rounded-[2px] bg-soft"><span className="block h-full rounded-[2px] bg-accent" style={{ width: `${(Math.max(v, 0) / max) * 100}%` }} /></span>
          <span className="w-28 text-right">{fmt(v)} ({((Math.max(v, 0) / total) * 100).toFixed(1)}%)</span>
        </div>
      ))}
    </div>
  )
}
