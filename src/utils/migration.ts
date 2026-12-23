// How a line of a migration script reads: the marks tools.Migration.Text writes as comments above a statement (internal/tools/marks.go).
const BAD = ['LOSES DATA', 'MAY LOSE DATA', 'CANNOT BE UNDONE', 'COMES BACK EMPTY']

export function markTone(line: string): 'bad' | 'warn' | 'note' | '' {
  if (!line.startsWith('-- ')) return ''
  if (BAD.some((k) => line.startsWith(`-- ${k}: `))) return 'bad'
  return line.startsWith('-- MAY FAIL: ') ? 'warn' : 'note'
}
