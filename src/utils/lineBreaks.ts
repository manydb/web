const plain = (s: string) => s.replace(/\r\n?/g, '\n')

// keepBreaks gives text edited in a textarea the line breaks of the value it came from: a textarea turns every \r\n and \r into \n.
// The parts before and after the edit come from the original as they were; line breaks typed in between are of the kind it uses first.
export function keepBreaks(orig: string, edited: string): string {
  if (!orig.includes('\r') || edited.includes('\r')) return edited // nothing to keep, or not typed (a loaded file, the untouched value)
  const o = plain(orig)
  let a = 0, z = 0
  while (a < o.length && a < edited.length && o[a] === edited[a]) a++
  while (z < o.length - a && z < edited.length - a && o[o.length - 1 - z] === edited[edited.length - 1 - z]) z++
  // at(n): where the n-th character of the plain text starts in the original
  const at = (n: number) => { let i = 0; for (let k = 0; k < n; k++) i += orig.startsWith('\r\n', i) ? 2 : 1; return i }
  const eol = /\r\n?|\n/.exec(orig)![0]
  return orig.slice(0, at(a)) + edited.slice(a, edited.length - z).replace(/\n/g, eol) + orig.slice(at(o.length - z))
}
