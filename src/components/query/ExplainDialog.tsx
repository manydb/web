// Explain as a tree, with the indexes the plan suggests. Both come from the /explain endpoint.
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '../../utils/api'
import { copyText } from '../../utils/copy'
import { Dialog } from '../shell/Dialogs'
import { Sql } from '../shell/Sql'
import { ACTIONS, msg } from '../shell/ui'

type Node = { depth: number; label: string; cost?: string; rows?: string }
type Suggestion = { table: string; columns: string[]; sql: string; reason: string }
type Answer = { statement: string; nodes: Node[]; suggestions?: Suggestion[]; suggestError?: string; indexNote?: string; noSuggestion?: string } // no suggestions field: the engine has none

// onParams: the statement has parameters without a value (the answer lists them), so the values have to be asked for first
export function ExplainDialog({ sid, body, onClose, onParams, onSql, notify }: { sid: string; body: Record<string, unknown>; onClose: () => void; onParams: (e: ApiError) => void; onSql?: (text: string) => void; notify: (m: string) => void }) {
  const q = useQuery({ queryKey: ['explain', sid, body], queryFn: ({ signal }) => api<Answer>('POST', `/sessions/${sid}/explain`, body, signal), gcTime: 0, retry: false })
  const asks = q.error instanceof ApiError && q.error.status === 422 && q.error.body.params ? q.error : null
  useEffect(() => { if (asks) onParams(asks) }, [asks]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog title="Explain" onClose={onClose}>
      {(q.isLoading || asks) && <div className="text-ink-2">Planning…</div>}
      {q.error && !asks && <div className="text-del whitespace-pre-wrap">{msg(q.error)}</div>}
      {q.data && <>
        <pre><Sql sid={sid} text={q.data.statement} /></pre>
        <div className="font-mono text-small mt-3 max-h-[50vh] overflow-auto overscroll-contain" role="tree" aria-label="Query plan">
          {q.data.nodes.map((n, i) => (
            <div key={i} role="treeitem" aria-level={n.depth + 1} className="flex gap-3 py-1 border-b border-hair last:border-b-0" style={{ paddingLeft: n.depth * 18 }}>
              <span className="flex-1 min-w-0 wrap-anywhere"><span className="text-ink-3">{n.depth ? '└ ' : ''}</span>{n.label}</span>
              {n.cost && <span className="text-ink-2 whitespace-nowrap">cost {n.cost}</span>}
              {n.rows && <span className="text-ink-2 whitespace-nowrap">rows {n.rows}</span>}
            </div>
          ))}
          {!q.data.nodes.length && <div className="font-sans text-body text-ink-2">The plan is empty.</div>}
        </div>
        {q.data.suggestions && <Suggestions a={q.data} onSql={onSql && ((t) => { onClose(); onSql(t) })} notify={notify} />}
      </>}
      <div className={ACTIONS}><button className="btn-primary" autoFocus onClick={onClose}>Close</button></div>
    </Dialog>
  )
}

// Suggestions never run anything: the statement is copied, or opens as text in a new query tab.
function Suggestions({ a, onSql, notify }: { a: Answer; onSql?: (text: string) => void; notify: (m: string) => void }) {
  const list = a.suggestions ?? []
  return (
    <section aria-label="Index suggestions" className="mt-5 text-body">
      <h3 className="m-0 mb-1.5 text-body font-semibold">Index suggestions</h3>
      {a.suggestError && <div className="text-del" role="alert">Could not be checked: {a.suggestError}</div>}
      {!list.length && !a.suggestError && <div className="text-ink-2">None: {a.noSuggestion}</div>}
      {list.map((s) => (
        <div key={s.sql} className="mb-3">
          <div className="mb-1.5">{s.reason}</div>
          <pre><Sql text={s.sql} /></pre>
          <div className="flex gap-2 mt-1.5">
            <button onClick={() => copyText(s.sql).then(() => notify('Copied the CREATE INDEX'), (e) => notify(String(e)))}>Copy</button>
            {onSql && <button onClick={() => onSql(`-- ${s.reason}\n${s.sql}\n`)} title="Opens the statement in a new query tab; nothing is run">Open in editor</button>}
          </div>
        </div>
      ))}
      {list.length > 0 && <div className="text-small text-ink-2">{a.indexNote}</div>}
    </section>
  )
}
