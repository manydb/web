// The labels under a chart: which ones to draw, and how much of each. room is the width of one point, in characters.
// '' means no label at that point; the full label stays in the point's tooltip.
export function axisLabels(labels: string[], room: number, most = 12): string[] {
  let l = labels
  if (l.length && l.every((x) => /^\d{4}-\d\d-\d\d/.test(x))) { // dates: leave out what they all share: the time of day, the seconds, the year
    const time = l[0].slice(10)
    if (time && l.every((x) => x.slice(10) === time)) l = l.map((x) => x.slice(0, 10))
    const zone = l[0].match(/ \d\d:\d\d(:\d\d(\.\d+)?(Z|[+-]\d\d.*)?)$/)?.[1] // the same seconds and zone on every label
    if (zone && l.every((x) => x.length > 16 && x.slice(16) === zone)) l = l.map((x) => x.slice(0, 16))
    if (new Set(l).size > 1 && l.every((x) => x.slice(0, 5) === l[0].slice(0, 5))) l = l.map((x) => x.slice(5))
    most = Math.max(most, 16) // a cut date is a wrong date: a time of day stays whole to the minute
  }
  const cut = (x: string, n: number) => (x.length > n ? x.slice(0, n - 1) + '…' : x)
  const n = Math.min(Math.floor(room) - 1, most), fit = l.map((x) => cut(x, n))
  if (fit.every((x, i) => x === l[i]) || (n >= 4 && new Set(fit).size === new Set(l).size)) return fit // every label, short or whole
  const whole = l.map((x) => cut(x, most)), step = Math.ceil((Math.max(...whole.map((x) => x.length)) + 1) / room)
  return whole.map((x, i) => (i % step === 0 ? x : ''))
}

// scaleRoom is the room left of a line for the numbers of its scale, which start 2 pixels in: the longest one and a gap
// before the first point. ch is the width of a character, least the room it has in any case.
export function scaleRoom(labels: string[], ch: number, least: number): number {
  return Math.max(least, Math.ceil(2 + ch * Math.max(...labels.map((l) => l.length)) + 8))
}

// valueScale gives the height of a value on a chart drawn between top and foot (both in pixels, down the page). Zero is always on it.
export function valueScale(values: number[], top: number, foot: number): { min: number; max: number; y: (v: number) => number } {
  const min = values.reduce((a, b) => Math.min(a, b), 0), max = values.reduce((a, b) => Math.max(a, b), 0) || (min < 0 ? 0 : 1) // nothing but zeros stands on the foot
  return { min, max, y: (v) => foot - ((v - min) / (max - min)) * (foot - top) }
}
