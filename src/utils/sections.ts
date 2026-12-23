// sectionAt says which section of a long scrolling page is the current one in the list beside it. The reading line moves from
// the top edge to the bottom edge as the page scrolls from its start to its end: short last sections, which can never reach
// the top, still become current. tops are the sections' offsets from the start of the page, in order.
export function sectionAt(tops: number[], scroll: number, view: number, height: number): number {
  const max = height - view, line = scroll + (max > 0 ? view * Math.min(1, scroll / max) : 0)
  let at = 0
  tops.forEach((t, i) => { if (t <= line + 1) at = i })
  return at
}
