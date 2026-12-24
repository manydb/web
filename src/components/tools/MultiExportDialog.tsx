// Export with a table checklist across several schemas, each table to its own file (one download per table: a browser cannot write into a folder).
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, startJob, download, exportFormats, qs, saveBlob, sqlStructure, watchJob, type DbObject, type Meta, type SessionInfo } from '../../utils/api'
import { CHECK, FIELD, HINT, LABEL, PICKS } from './form'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { ACTIONS, ROW, msg } from '../shell/ui'
import { Icon } from '../shell/Icon'
import { enterSubmits } from '../../utils/forms'

const SYSTEM_SCHEMA = /^(information_schema|pg_.*|mysql|performance_schema|sys|system|INFORMATION_SCHEMA)$/
const at = (schema: string, name: string) => schema + '\u0000' + name

function SchemaTables({ sid, schema, picked, toggle, all }: { sid: string; schema: string; picked: Set<string>; toggle: (k: string[], on: boolean) => void; all: boolean }) {
  const q = useQuery({ queryKey: ['multi-objs', sid, schema], queryFn: () => api<DbObject[]>('GET', `/sessions/${sid}/objects` + qs({ schema })), gcTime: 0 })
  const tables = (q.data ?? []).filter((o) => o.Kind === 'table').map((o) => o.Name)
  const keys = tables.map((n) => at(schema, n))
  const every = keys.length > 0 && keys.every((k) => picked.has(k))
  return (
    <div className={schema ? 'pl-[18px]' : ''}>
      {q.isLoading && <div className="text-ink-2">Loading…</div>}{q.error && <div role="alert" className="text-del">{q.error.message}</div>}
      {all && keys.length > 1 && <label className="flex items-center gap-2 px-1.5 py-0.5 font-sans text-ink-2"><input type="checkbox" checked={every} onChange={(e) => toggle(keys, e.target.checked)} />All tables of {schema || 'this database'}</label>}
      {tables.map((n) => <label key={n} className="flex items-center gap-2 px-1.5 py-0.5 rounded-sm hover:bg-hover"><input type="checkbox" checked={picked.has(at(schema, n))} onChange={(e) => toggle([at(schema, n)], e.target.checked)} />{n}</label>)}
    </div>
  )
}

// formats that are containers of their own: gzip on top is not offered (export.Binary on the server)
const BINARY = new Set(['xlsx', 'parquet'])

export function MultiExportDialog({ sid, info, initial, onClose, notify }: { sid: string; info: SessionInfo; initial: { Schema: string; Name: string }[]; onClose: () => void; notify: (m: string) => void }) {
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity }).data
  const sch = useQuery({ queryKey: ['schemas', sid, info.database], queryFn: () => api<{ schemas: string[] | null }>('GET', `/sessions/${sid}/schemas`), enabled: info.caps.Schemas, gcTime: 0 })
  const schemas = info.caps.Schemas ? (sch.data?.schemas ?? [info.schema]).filter((n) => meta?.config.sidebar.LoadSystemSchemas || n === info.schema || !SYSTEM_SCHEMA.test(n)) : ['']
  const [picked, setPicked] = useState<Set<string>>(new Set(initial.map((o) => at(o.Schema, o.Name))))
  const [open, setOpen] = useState<Set<string>>(new Set(initial.length ? initial.map((o) => o.Schema) : [info.caps.Schemas ? info.schema : '']))
  const [format, setFormat] = useState('csv'), [gzip, setGzip] = useState(false), [structure, setStructure] = useState(false), [invisible, setInvisible] = useState(false)
  const [headerSet, setHeader] = useState<boolean | null>(null), [pattern, setPattern] = useState('')
  const header = headerSet ?? meta?.export?.header ?? true // [export] header until the box is clicked
  const [state, setState] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const running = useRef('') // the server's job: a cancel stops it there too
  const cancel = () => { abort.current?.abort(); if (running.current) api('DELETE', `/sessions/${sid}/jobs/${running.current}`).catch(() => {}); running.current = '' }
  useEffect(() => cancel, []) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (keys: string[], on: boolean) => setPicked((p) => { const n = new Set(p); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return n })
  const list = [...picked].map((k) => { const [Schema, Name] = k.split('\u0000'); return { Schema, Name } })
  const several = new Set(list.map((o) => o.Schema)).size > 1
  const go = async () => {
    const named = pattern.trim() || (several ? '{table}' : meta?.export?.filename || '{table}')
    if (list.length > 1 && !named.includes('{table}')) return setErr('With several tables the file name needs {table}, or every download gets the same name.')
    setBusy(true); setErr('')
    const ac = abort.current = new AbortController()
    let n = 0
    const notes: string[] = []
    try {
      for (const ref of list) {
        setState(`${++n}/${list.length}: ${ref.Name}`)
        const { job } = await startJob(sid, 'export', { mode: 'table', ref: { ...ref, Kind: 'table' }, format, gzip: gzip && !BINARY.has(format), structure: structure && format === 'sql', invisible, job: true, header: format === 'csv' ? header : undefined, filename: pattern.trim() || undefined, fileName: pattern.trim() ? pattern.trim() : several ? `${ref.Schema}.${ref.Name}.${format}${gzip ? '.gz' : ''}` : undefined }, ac.signal)
        running.current = job
        const j = await watchJob(sid, job, () => {}, ac.signal)
        running.current = ''
        if (j.error) throw new Error(`${ref.Name}: ${j.error}`)
        const f = await download(`/sessions/${sid}/jobs/${job}/file`, undefined, ac.signal)
        saveBlob(f.blob, f.name)
        if (f.note) notes.push(`${ref.Name}: ${f.note}`)
      }
      notify(`Exported ${list.length} table${list.length === 1 ? '' : 's'}, one file each${notes.map((x) => `. ${x}`).join('')}`); onClose()
    } catch (e) { if (!ac.signal.aborted) { setErr(msg(e) + (list.length > 1 ? `\n${n - 1} of ${list.length} files were saved before that.` : '')); setState(''); setBusy(false) } }
  }
  return (
    <Dialog title="Export tables" onClose={() => { cancel(); onClose() }}>
      <div className={`${PICKS} max-h-[36vh]`} role="group" aria-label="Tables to export" onKeyDown={(e) => enterSubmits(e, () => !busy && list.length > 0 && go())}>
        {schemas.map((s) => (
          <div key={s}>
            {info.caps.Schemas && <button className="btn-ghost btn-still inline-flex items-center gap-1" aria-expanded={open.has(s)} onClick={() => setOpen((o) => { const n = new Set(o); n.has(s) ? n.delete(s) : n.add(s); return n })}><Icon n={open.has(s) ? 'caret' : 'right'} size={12} className="text-ink-3" />{s}</button>}
            {open.has(s) && <SchemaTables sid={sid} schema={s} picked={picked} toggle={toggle} all />}
          </div>
        ))}
      </div>
      <div className={ROW}><label className={LABEL}>Format</label><Select className={FIELD} look="choice" aria-label="Format" value={format} onChange={setFormat} options={exportFormats(info.caps.Dialect)} /></div>
        {!BINARY.has(format) && <label className={CHECK}><input type="checkbox" checked={gzip} onChange={(e) => setGzip(e.target.checked)} />gzip</label>}
        {format === 'sql' && sqlStructure(info.caps.Dialect) && <label className={CHECK}><input type="checkbox" checked={structure} onChange={(e) => setStructure(e.target.checked)} />structure</label>}
        {(['oracle', 'mysql', 'mssql'].includes(info.caps.Dialect) || info.driver === 'cockroachdb') && <label className={CHECK}><input type="checkbox" checked={invisible} onChange={(e) => setInvisible(e.target.checked)} />Include INVISIBLE columns, if any</label>}
      {format === 'csv' && <label className={CHECK}><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header row</label>}
      <div className={ROW}><label className={LABEL}>File name</label><input className="flex-1 min-w-0" aria-label="File name" placeholder={`${meta?.export?.filename || '{table}'} (per table)`} value={pattern} onChange={(e) => setPattern(e.target.value)} onKeyDown={(e) => enterSubmits(e, () => !busy && list.length > 0 && go())} /></div>
      <div className={HINT}>Tokens: <code>{'{connection} {database} {table} {tag} {date} {time}'}</code>.</div>
      {format === 'csv' && meta?.csvWarning && <div className={`${HINT} !text-edit`} role="alert">{meta.csvWarning}</div>}
      <p className="mt-3 mb-0 text-ink-2 text-small">{list.length} table{list.length === 1 ? '' : 's'} chosen. Each one is a separate download{several ? ', named schema.table' : ''}; the browser may ask to allow several downloads.</p>
      {state && <div className="mt-1 font-mono text-small" role="status">{state}</div>}
      {err && <div role="alert" className="text-del mt-1 whitespace-pre-wrap">{err}</div>}
      <div className={ACTIONS}><button onClick={() => { cancel(); onClose() }}>Cancel</button><button className="btn-primary" disabled={busy || !list.length} onClick={go}>{busy ? 'Exporting…' : 'Export'}</button></div>
    </Dialog>
  )
}
