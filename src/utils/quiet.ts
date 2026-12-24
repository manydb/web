// A dialog that opens by itself while the user types must not take a key that was meant for what was there before. quietSince says
// from when it may: once it has been open for QUIET ms with no key pressed for as long. From then on it stays that way.
export const QUIET = 700

export function quietSince(opened: number) {
  let last = opened
  const over = (now: number) => now - last >= QUIET
  return { over, key: (now: number) => { if (!over(now)) last = now } }
}
