// Audit log: every statement that reached a server while [security] audit is on, newest first.
import { useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { api, qs } from '../../utils/api'
import { FRAME, TABLE } from '../tools/form'
import { Dialog } from '../shell/Dialogs'
import { Icon } from '../shell/Icon'
import { ACTIONS, CARD, CARDS, TH, TD } from '../shell/ui'

export type AuditEntry = { time: string; ui: string; user: string; connection: string; database?: string; action: string; statement: string; ok: boolean; unknown?: boolean; error?: string; ms: number; rows?: number }

const PAGE = 2000 // entries read at a time, as in the terminal (guard.PageSize)

export function AuditDialog({ connection, onClose }: { connection: string; onClose: () => void }) {
  const [all, setAll] = useState(false), [filter, setFilter] = useState('')
  const q = useInfiniteQuery({
    queryKey: ['audit', all ? '' : connection, filter],
    queryFn: ({ pageParam }) => api<{ enabled: boolean; entries: AuditEntry[]; older?: string }>('GET', '/audit' + qs({ connection: all ? undefined : connection, filter: filter || undefined, limit: PAGE, before: pageParam })),
    initialPageParam: '',
    getNextPageParam: (page) => page.older || undefined, // '' = the start of the log
    gcTime: 0,
  })
  const d = q.data?.pages[0]
  const entries = useMemo(() => q.data?.pages.flatMap((p) => [...p.entries].reverse()) ?? [], [q.data])
  // the terminal's viewer says the same three things (auditLogAction)
  const none = filter ? `Nothing matches ${JSON.stringify(filter)}.` : 'No statements logged yet.'
  const noOlder = !q.hasNextPage && (q.data?.pages.length ?? 0) > 1 && q.data?.pages.at(-1)?.entries.length === 0
  return (
    <Dialog title={all ? 'Audit log: all connections' : `Audit log: ${connection}`} onClose={onClose} wide>
      {q.error && <div className="text-del" role="alert">{q.error.message}</div>}
      {d && !d.enabled && <div className="text-ink-2">The audit log is off. Set audit = true under [security] in the config and restart.</div>}
      {d?.enabled && (
        <>
          <div className="flex items-center gap-3 mb-2.5">
            <label className="flex-1 min-w-0 flex items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" aria-label="Filter" placeholder="Filter by statement, user or error" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />All connections</label>
          </div>
          {entries.length === 0 ? <div className="text-ink-2">{none}</div> : (
            <div className={`${FRAME} max-h-[60vh]`} tabIndex={0} role="region" aria-label="Statements">
              <table className={`${TABLE} ${CARDS}`}>
                <thead><tr>{['Time', 'From', 'User', 'Connection', 'Statement'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
                <tbody>{entries.map((e, i) => (
                  <tr key={i} className={CARD} data-ok={e.ok}>
                    <td className={`${TD} whitespace-nowrap`}>{!isNaN(Date.parse(e.time)) ? new Date(e.time).toLocaleString() : e.time}</td>
                    <td className={TD}>{e.ui}</td><td className={TD}>{e.user}</td><td className={TD}>{e.connection}</td>
                    <td className={`${TD} whitespace-pre-wrap [overflow-wrap:anywhere]`}>{e.statement}{!e.ok && <div className={e.unknown ? 'text-ink-2' : 'text-del'}>{e.error}</div>}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
          {q.hasNextPage && <div className={ACTIONS}><button className="btn-ghost" disabled={q.isFetching} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading…' : 'Load older'}</button></div>}
          {noOlder && <div className="mt-2 text-small text-ink-2" role="status">No older entries.</div>}
        </>
      )}
    </Dialog>
  )
}
