// Search in database: find values across tables.
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, qs, watchJob, type DbObject, type FilterSet, type Job, type ObjRef, type SessionInfo } from '../../utils/api'
import { useCutList } from '../../hooks/useCutList'
import { FRAME, LABEL, PICKS } from './form'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { ACTIONS, ROW, msg } from '../shell/ui'

const OPS = ['Contains', 'Not contains', '=', 'Has prefix', 'Has suffix']

export function SearchDialog({ sid, info, onClose, onOpen }: { sid: string; info: SessionInfo; onClose: () => void; onOpen: (ref: ObjRef, f: FilterSet) => void }) {
  const base = `/sessions/${sid}`
  const [value, setValue] = useState('')
  const [op, setOp] = useState('Contains')
  const [some, setSome] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [job, setJob] = useState<Job | null>(null)
  const [id, setId] = useState('')
  const [err, setErr] = useState('')
  const objs = useQuery({ queryKey: ['objects', sid, info.database, info.schema], queryFn: () => api<DbObject[]>('GET', `${base}/objects` + qs({ schema: info.schema })), gcTime: 0 })
  const more = useCutList(sid, info, ['objects', sid, info.database, info.schema], objs.data, '')
  const tables = (objs.data ?? []).filter((o) => o.Kind === 'table').map((o) => o.Name)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const run = async () => {
    setErr(''); setJob(null); setPaused(false)
    abort.current?.abort()
    const ac = abort.current = new AbortController() // a second Enter before the first answer, or a dialog that was closed by then: that search is not looked at any more
    try {
      const r = await api<{ job: string; total: number }>('POST', `${base}/search`, { Value: value, Op: op, Schema: info.schema, Tables: some ? picked : [] })
      if (ac.signal.aborted) return void api('DELETE', `${base}/jobs/${r.job}`).catch(() => {})
      setId(r.job); setJob({ done: false, error: '', rows: 0, batches: 0, total: r.total, checked: 0, hits: [], lines: [] })
      watchJob(sid, r.job, setJob, ac.signal).catch((e) => { if (!ac.signal.aborted) setErr(msg(e)) })
    } catch (e) { if (!ac.signal.aborted) setErr(msg(e)) }
  }
  const stop = () => { api('DELETE', `${base}/jobs/${id}`).catch(() => {}) }
  const [paused, setPaused] = useState(false)
  const pause = () => api('POST', `${base}/search/${id}/${paused ? 'resume' : 'pause'}`).then(() => setPaused(!paused), (e) => setErr(msg(e)))
  const running = !!job && !job.done
  return (
    <Dialog title="Search in database" onClose={() => { stop(); onClose() }}>
      <div className={ROW}><span className={LABEL} aria-hidden>Value</span>
        <input autoFocus className="flex-1 min-w-0" aria-label="Value" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && value && !running) run() }} />
        <Select look="choice" aria-label="Operator" value={op} onChange={setOp} options={OPS} />
      </div>
      <div className={ROW}><span className={LABEL} aria-hidden>Tables</span>
        <label className="flex items-center gap-1.5"><input type="radio" name="search-scope" checked={!some} onChange={() => setSome(false)} />All tables</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="search-scope" checked={some} onChange={() => setSome(true)} />Selected tables</label>
      </div>
      {more.cut && <div className="mt-1.5 text-small text-edit">Only the {tables.length.toLocaleString()} listed keys{more.total === undefined ? '' : ` of ${more.total.toLocaleString()}`} are searched.</div>}
      {some && <div className={`${PICKS} max-h-[160px]`}>
        {tables.map((t) => <label key={t} className="flex items-center gap-2 px-1.5 py-0.5 rounded-sm hover:bg-hover"><input type="checkbox" checked={picked.includes(t)} onChange={(e) => setPicked(e.target.checked ? [...picked, t] : picked.filter((x) => x !== t))} />{t}</label>)}
      </div>}
      {job && <div className="mt-3 text-small text-ink-2" role="status"><span className="font-mono">{job.checked}/{job.total}</span> tables{running ? (paused ? ', paused' : '…') : job.hits.length ? '' : job.checked < job.total ? '. Stopped before the end: no matches in the tables searched.' : '. No matches.'}</div>}
      {job && job.hits.length > 0 && <div className={`${FRAME} mt-1.5 p-1 max-h-[240px]`}>
        {job.hits.map((h) => (
          <button key={h.ref.Schema + '.' + h.ref.Name} className="menu-item btn-still" disabled={!!h.error} title={h.error} onClick={() => { onOpen(h.ref, h.filters); onClose() }}>
            <span className="flex-1 min-w-0 truncate font-mono text-small">{h.ref.Name}</span><span className={h.error ? 'text-small text-del' : 'text-small text-ink-2'}>{h.error ? 'failed' : `${h.count} row${h.count === 1 ? '' : 's'}`}</span>
          </button>))}
      </div>}
      {err && <div className="text-del mt-2">{err}</div>}
      <div className={ACTIONS}>
        <button onClick={() => { stop(); onClose() }}>Close</button>
        {running ? <><button onClick={pause}>{paused ? 'Resume' : 'Pause'}</button><button onClick={stop}>Stop</button></> : <button className="btn-primary" disabled={!value || (some && !picked.length)} onClick={run}>Search</button>}
      </div>
    </Dialog>
  )
}
