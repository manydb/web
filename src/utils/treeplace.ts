// placeRows tells where each row of a flat tree stands among the rows of its own branch: position and size of the set, from 1.
// The browser counts these itself only while every row is in the page. levels lists the rows from the top down; 0 is a row that
// is no tree item (a heading, a message), which neither counts nor ends a branch.
export type Place = { pos: Int32Array; size: Int32Array }

export function placeRows(levels: ArrayLike<number>): Place {
  const n = levels.length, pos = new Int32Array(n), size = new Int32Array(n)
  const seen: number[] = [] // rows so far in the open branch of each level
  for (let i = 0; i < n; i++) {
    const l = levels[i]
    if (!l) continue
    seen.length = Math.min(seen.length, l + 1) // the branches below the last row of this level are closed
    pos[i] = seen[l] = (seen[l] ?? 0) + 1
  }
  const total: number[] = []
  for (let i = n - 1; i >= 0; i--) { // from the end, the first row met of a branch is its last one
    const l = levels[i]
    if (!l) continue
    total.length = Math.min(total.length, l + 1)
    size[i] = total[l] ??= pos[i]
    if (pos[i] === 1) delete total[l]
  }
  return { pos, size }
}
