// saver writes something soon after it last changed: touch() on every change, flush() when the page or the view goes away.
export function saver(save: () => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined
  const flush = () => { if (t === undefined) return; clearTimeout(t); t = undefined; save() }
  return { touch: () => { clearTimeout(t); t = setTimeout(flush, ms) }, flush }
}
