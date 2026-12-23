// latest numbers the runs of something that can be asked again before it answered: start() returns a check that is true while no
// later run has started, so a slow answer never replaces a newer one.
export function latest() {
  let n = 0
  return { start: () => { const mine = ++n; return () => mine === n }, now: () => { const seen = n; return () => seen === n } }
}
