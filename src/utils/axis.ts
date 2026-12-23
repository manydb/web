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
