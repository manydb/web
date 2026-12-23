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

// saveFailed says what became of the changes that were sent, from the error of /apply. The server knows: unknown = no answer to the
// commit, partial = a part may have been applied. An error without an answer of manydb itself (it stopped, a proxy gave up) says as little.
type SaveError = { status?: number; body?: { unknown?: boolean; partial?: boolean }; message?: string }
const unanswered = ({ status, body }: SaveError) => status === undefined || !!body?.unknown || (body?.partial === undefined && status >= 500)
export const mayHaveSaved = (e: unknown) => unanswered(e as SaveError) || !!(e as SaveError).body?.partial
export function saveFailed(e: unknown, sent: { display: string }[] = []): string {
  const { body, message } = e as SaveError
  const text = reasonFirst(message ?? String(e), sent)
  if (unanswered(e as SaveError)) return 'It is not known whether the changes were saved: no answer came. They are still here. Compare them with the data before you send them again.\n' + text
  if (body?.partial === undefined) return text // never reached the database (a refused plan, a wrong safe mode password)
  if (body.partial) return 'A part of the changes may have been saved. Compare the data before you send them again.\n' + text
  return 'Nothing was saved. Your changes are still here.\n' + text
}

// reasonFirst turns "statement 2 (UPDATE …): the reason" around: a toast shows one line of it, and that line was all statement and no reason.
function reasonFirst(msg: string, sent: { display: string }[]): string {
  for (const [i, s] of sent.entries()) {
    const head = `statement ${i + 1} (${s.display}): `
    if (msg.startsWith(head)) return `${msg.slice(head.length)}\n\nStatement ${i + 1}: ${s.display}`
  }
  return msg
}

// manyLines: Chromium needs seconds to focus a text box with tens of thousands of lines (18 s for 65,000), so such a text gets LongText.
export const MANY_LINES = 4000
export function manyLines(t: string | null): boolean {
  let n = 0
  for (let i = -1; t && (i = t.indexOf('\n', i + 1)) >= 0;) if (++n >= MANY_LINES) return true
  return false
}
