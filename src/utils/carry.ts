// The unsent changes of table tabs on their way to the session a reconnect opens. In memory only: they hold row values.
import type { FilterSet, Sort } from './api'
import type { Elements, Pend } from './pending'

// Carried is what a table tab needs to show the same page again, the changes being keyed by the primary keys on it. was: see elements.
export type Carried = { pend: Pend; filters: FilterSet; sort: Sort[]; offset: number; beside?: string; limit: number; was?: Elements }

const held = new Map<string, Carried>()
let n = 0
export function hold(c: Carried): string { const id = `c${++n}`; held.set(id, c); return id }
export const carriedOf = (id: string | undefined): Carried | undefined => (id ? held.get(id) : undefined)
export const letGo = (id: string) => { held.delete(id) }

type Server = { driver: string; host?: string; port?: number; place?: string }
// otherServer says when a connection was edited while it was open and now goes to another server: '' for the same one. Unsent changes
// must not follow it there: the keys they hold are those of other rows. The engine's place mark sees what host and port do not: behind an SSH
// tunnel the host is often localhost on both sides, and a file has none.
export function otherServer(was: Server, now: Server): string {
  if (was.driver === now.driver && (was.host ?? '') === (now.host ?? '') && (was.port ?? 0) === (now.port ?? 0))
    return (was.place ?? '') === (now.place ?? '') ? '' : 'It was edited since it was opened, and now leads to another place: another SSH host, proxy, file or account.'
  const name = (s: Server) => `${s.host || s.driver}${s.port ? `:${s.port}` : ''}`
  return `It was edited since it was opened. It was on ${name(was)}${was.driver === now.driver ? '' : ` (${was.driver})`}, now it goes to ${name(now)}${was.driver === now.driver ? '' : ` (${now.driver})`}.`
}

// stopsText is what closing a session ends: '' when nothing runs.
export const stopsText = (statement: boolean, jobs: number): string =>
  [statement ? 'The running statement is cancelled.' : '', jobs ? `${jobs === 1 ? 'A job is' : `${jobs} jobs are`} still running and ${jobs === 1 ? 'is' : 'are'} stopped.` : ''].filter(Boolean).join(' ')

// reconnectText is what the question before a reconnect says: lost counts the unsent changes that belong to a result or a draft of the old session.
export function reconnectText(kept: number, lost: number, openTx: boolean, stops = ''): string {
  const some = (k: number) => `${k} unsent change${k === 1 ? '' : 's'}`
  return ['The open tabs stay.', kept ? `${some(kept)} in table tabs ${kept === 1 ? 'is' : 'are'} kept.` : '', lost ? `${some(lost)} in query results or a table structure will be lost.` : '', openTx ? 'An open transaction is rolled back.' : '', stops].filter(Boolean).join(' ')
}
