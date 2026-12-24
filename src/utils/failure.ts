// What a failed request means for the person at the table, before the server's own words.
const ANSWERLESS = /connection refused|econnrefused|actively refused|no route to host|network is unreachable|i\/o timeout|failed to connect/i
const BROKE = /unexpected eof|connection reset|broken pipe|bad connection|conn closed|closed the connection|terminating connection|server closed|invalid connection|gone away/i
const LOGIN = /password authentication failed|access denied for user|authentication failed|28p01/i

// downHint is one sentence for an error of the connection itself, '' for any other error (a mistake in a filter, a missing right).
export function downHint(detail: string): string {
  if (LOGIN.test(detail)) return 'The database no longer accepts this login. Correct the user name or password of the connection, then reconnect.' // first: it can come with "failed to connect"
  if (ANSWERLESS.test(detail) || BROKE.test(detail)) return 'The database does not answer. Check that it is running, then try again.'
  return ''
}

// cancelled: the user stopped the request (cancelInflight). That is no error, and the browser's words for it ("signal is aborted without reason") mean nothing.
export const cancelled = (e: unknown) => (e as { name?: string } | null | undefined)?.name === 'AbortError'

// saveFailed says what became of the changes that were sent, from the error of /apply. The server knows: unknown = no answer to the
// commit, partial = a part may have been applied, saved = which of the changes are (see savedPart), when it knows. An error without an answer of manydb itself (it stopped, a proxy gave up) says as little.
type SaveError = { status?: number; body?: { unknown?: boolean; partial?: boolean; cancelled?: boolean; saved?: number[]; changes?: number }; message?: string }
const unanswered = ({ status, body }: SaveError) => status === undefined || !!body?.unknown || (body?.partial === undefined && status >= 500)
// readAgain: the server dropped the rows the changes were made on (it keeps a limited number of results), so the page reads them again
export const readAgain = (e: unknown) => !!(e as { body?: { evicted?: boolean } }).body?.evicted
export const READ_AGAIN = 'The server no longer had these rows, so they are read again. Your changes stay: look at them and send them again.'
export const mayHaveSaved = (e: unknown) => unanswered(e as SaveError) || !!(e as SaveError).body?.partial
export const savedOf = (e: unknown): number[] => (e as SaveError).body?.saved ?? []
// staleOf: the server refused a change because someone else had changed the same row since it was loaded ([table] check_changed). change is the
// place of that change in the request, from 1 on; message says which row and column.
export type Stale = { change: number; columns: string[]; message: string }
export const staleOf = (e: unknown): Stale | null => (e as { body?: { stale?: Stale } }).body?.stale ?? null
// tool: the plan of a tool (a data diff), whose changes are staged nowhere: there is no rest that waits to be sent.
export function saveFailed(e: unknown, sent: { display: string }[] = [], tool = false): string {
  const { body, message } = e as SaveError
  const text = reasonFirst(message ?? String(e), sent)
  const done = savedOf(e).length, all = body?.changes ?? 0
  if (tool && mayHaveSaved(e)) return (done && !body?.unknown ? `${done} of ${all} changes saved, ${all - done} not saved.` : unanswered(e as SaveError) ? 'It is not known whether the changes were saved: no answer came.' : 'A part of the changes may have been saved.') + ' This preview cannot be sent again: close it and look at the data first.\n' + text
  if (done && !body?.unknown) return `${done} of ${all} changes saved. ${all - done === 1 ? 'The other one is' : 'The others are'} still to be sent.\n` + text
  if (unanswered(e as SaveError)) return 'It is not known whether the changes were saved: no answer came. They are still here. Compare them with the data before you send them again.\n' + text
  if (body?.partial === undefined) return text // never reached the database (a refused plan, a wrong safe mode password)
  if (body.partial) return 'A part of the changes may have been saved. Compare the data before you send them again.\n' + text
  if (body.cancelled) return 'Cancelled: nothing was saved. Your changes are still here.'
  return 'Nothing was saved. Your changes are still here.\n' + text
}

// structureNote stays on the structure page when a change of the table was, or may be, saved in part: the page reads the table again, so the
// edits are gone from it, and the dialog with the reason is closed soon.
export function structureNote(e: unknown): string {
  if (!mayHaveSaved(e)) return ''
  const { body, message } = e as SaveError
  const how = body?.partial && !body.unknown ? 'Only a part of your last change may have been saved.' : 'It is not known whether your last change was saved.'
  return `${how} This is the table as it is now: make the rest of the change again.\n${message ?? String(e)}`
}

// reasonFirst turns "statement 2 (UPDATE …): the reason" around: a toast shows one line of it, and that line was all statement and no reason.
// MongoDB says "statement 2 of 4 (…)" and only the statement when it is alone, as DynamoDB does; Redis puts "apply: " before it.
function reasonFirst(msg: string, sent: { display: string }[]): string {
  const m = /^(?:apply: )?statement (\d+)(?: of \d+)? \(/.exec(msg)
  const i = m ? +m[1] - 1 : sent.findIndex((s) => msg.startsWith(s.display + ': '))
  const head = (m?.[0] ?? '') + sent[i]?.display + (m ? '): ' : ': ')
  return sent[i] && msg.startsWith(head) ? `${msg.slice(head.length)}\n\nStatement ${i + 1}: ${sent[i].display}` : msg
}

// manyLines: Chromium needs seconds to focus a text box with tens of thousands of lines (18 s for 65,000), so such a text gets LongText.
export const MANY_LINES = 4000
export function manyLines(t: string | null): boolean {
  let n = 0
  for (let i = -1; t && (i = t.indexOf('\n', i + 1)) >= 0;) if (++n >= MANY_LINES) return true
  return false
}
