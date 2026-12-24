// Pure helpers of the process list, tested without a browser.

// ends: the session runs nothing and may hold a transaction; the text says what a kill does then. note: the same for a kill that ends no session
export type ProcRow = { id: string; user: string; db: string; state: string; elapsedMs: number; query: string; ends?: string; note?: string; idle?: boolean }

// stillRuns: a statement is running, so the list is worth opening after a cancel; idle connections are not
export const stillRuns = (l: Pick<ProcRow, 'idle'>[] | null): boolean => !!l?.some((p) => !p.idle)

// killNotes are the lines the question about these processes needs besides its title, as in the terminal
export const killNotes = (l: ProcRow[]): string[] => l.filter((p) => p.ends || p.note).map((p) => `${p.id}  ${p.ends || p.note}`)

export function sortProcs(l: ProcRow[], by: string, desc: boolean): ProcRow[] {
  const dir = desc ? -1 : 1
  const key = (p: ProcRow) => (by === 'elapsed' ? p.elapsedMs : by === 'id' ? Number(p.id) : (p as any)[by] ?? '')
  return [...l].sort((a, b) => {
    const x = key(a), y = key(b)
    const r = typeof x === 'number' && typeof y === 'number' && !Number.isNaN(x) && !Number.isNaN(y) ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
    return r * dir
  })
}
