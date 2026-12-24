// What a run sends (the terminal's currentStmts and allStmts, tab_query.go): the selection when there is one, also for Run all; else the
// whole text (all) or the statement at the cursor. A selection of only blanks is none.
export type RunScope = { text: string; current?: true; offset?: number }

export const runScope = (doc: string, sel: { from: number; to: number; head: number }, all: boolean): RunScope => {
  const picked = doc.slice(sel.from, sel.to)
  if (picked.trim()) return { text: picked }
  if (all) return { text: doc }
  // the server cuts statements at byte offsets, so convert the cursor from UTF-16 units
  return { text: doc, current: true, offset: new TextEncoder().encode(doc.slice(0, sel.head)).length }
}
