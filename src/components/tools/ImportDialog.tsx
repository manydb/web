// Import a CSV, JSON or SQL file into a table.
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, documentJSON, qs, upload, watchJob, type Column, type Gate, type Job, type ObjRef, type SessionInfo } from '../../utils/api'
import { previewLength } from '../../utils/forms'
import { CHECK, FIELD, FRAME, HINT, LABEL, TABLE } from './form'
import { Dialog, GateFields, On } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { askNotify, desktopNotify } from '../../utils/theme'
import { ACTIONS, ROW, msg } from '../shell/ui'

const ENCODINGS = [{ value: 'utf-8', label: 'UTF-8' }, { value: 'latin1', label: 'Latin-1' }, { value: 'utf-16le', label: 'UTF-16 LE' }, { value: 'utf-16be', label: 'UTF-16 BE' }, { value: 'windows-1252', label: 'Windows-1252' }]

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : one.endsWith('h') ? 'es' : 's'}`

// autoMap picks a table column for every file column. name = same name ignoring case; order = same position;
// both = by name, then the file columns left over take the table columns left over, in order.
export function autoMap(file: string[], table: string[], match: string, create: boolean): Record<string, string> {
  if (create) return Object.fromEntries(file.map((c) => [c, c]))
  const out: Record<string, string> = {}, used = new Set<string>()
  if (match !== 'order') for (const c of file) { const t = table.find((n) => n.toLowerCase() === c.toLowerCase() && !used.has(n)); if (t) { out[c] = t; used.add(t) } }
  if (match !== 'name') { const free = table.filter((n) => !used.has(n)); file.forEach((c, i) => { if (out[c] === undefined) { const t = match === 'order' ? table[i] : free.shift(); if (t) out[c] = t } }) }
  return Object.fromEntries(file.map((c) => [c, out[c] ?? '']))
}

// docMap is autoMap for a document engine (MongoDB, DynamoDB): a field the table does not show yet is a new field, so every
// one keeps its own name (which is case-sensitive there) until the user picks another or skips it.
export function docMap(file: string[]): Record<string, string> {
  return Object.fromEntries(file.map((c) => [c, c]))
}

const sourceOf = (file: string) => (/\.json(\.gz)?$/i.test(file) ? 'json' : /\.sql(\.gz)?$/i.test(file) ? 'sql' : /\.(parquet|pq)$/i.test(file) ? 'parquet' : 'csv')

// `file` starts the dialog with a file dropped on the table (the drop zones live in the grid and the sidebar).
export function ImportDialog({ sid, table: ref, file: dropped, onClose, onDone, notify }: { sid: string; table: ObjRef; file?: File; onClose: () => void; onDone: () => void; notify: (m: string) => void }) {
  const base = `/sessions/${sid}`
  const [file, setFile] = useState<File | null>(dropped ?? null)
  const [fileName, setFileName] = useState(dropped?.name ?? '')
  const [source, setSource] = useState(dropped ? sourceOf(dropped.name) : 'csv')
  const [header, setHeader] = useState(true)
  const [delimiter, setDelimiter] = useState('')
  const [encoding, setEncoding] = useState('utf-8')
  const [matchBy, setMatch] = useState('') // how file columns find table columns: both | name | order
  const match = matchBy || (source === 'csv' && !header ? 'order' : 'name') // by position only when the file has no names: a value in the wrong column is worse than one left out
  const [create, setCreate] = useState(false), [newName, setNewName] = useState('')
  const target = create ? { ...ref, Kind: 'table', Name: newName.trim() } : ref
  const qc = useQueryClient()
  const [nullAs, setNullAs] = useState(''), [emptyNull, setEmptyNull] = useState(false), [keepQuote, setKeepQuote] = useState(false) // cell transform: shared by the preview and the import
  const [prev, setPrev] = useState<{ columns: string[]; rows: string[][] } | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [gate, setGate] = useState<Gate | null>(null)
  const [password, setPassword] = useState('')
  const [job, setJob] = useState<Job | null>(null)
  const [jobId, setJobId] = useState(''), [stopping, setStopping] = useState(false)
  const startingRef = useRef(false)
  const [starting, setStarting] = useState(false) // true from the click until the POST answers, so a double click cannot start two imports
  const cols = useQuery({ queryKey: ['cols', sid, ref], queryFn: () => api<Column[]>('GET', `${base}/object/columns` + qs({ schema: ref.Schema, name: ref.Name, kind: ref.Kind })), gcTime: 0 })
  // the session asks for itself: a board imports into a connection that is not the one on screen
  const info = useQuery({ queryKey: ['session', sid], queryFn: () => api<SessionInfo>('GET', base) })
  const documents = !!info.data && documentJSON(info.data.caps)
  const noKey = info.data?.caps.Dialect === 'partiql' // DynamoDB cannot create a table without its key
  const tcols = (cols.data ?? []).map((c) => c.Name)

  useEffect(() => {
    if (!file) return
    const t = setTimeout(async () => {
      try {
        let body: Blob = file
        if ((source === 'csv' || source === 'sql') && file.size > 1 << 20) { // only the first MB, cut at its last newline (UTF-16 has no single-byte newline, so it is cut as is)
          const head = file.slice(0, 1 << 20)
          body = /^utf-?16/i.test(encoding) ? head : head.slice(0, previewLength(new Uint8Array(await head.arrayBuffer())))
        }
        const p = await api<{ columns: string[]; rows: string[][] }>('POST', `${base}/import/preview`, upload({ source, header, delimiter, encoding, null_as: nullAs || undefined, empty_is_null: emptyNull, keep_formula_quote: keepQuote }, body))
        setPrev(p); setErr('')
      } catch (e) { setPrev(null); setErr(msg(e)) }
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, source, header, delimiter, encoding, nullAs, emptyNull, keepQuote, create, cols.data])
  useEffect(() => { if (prev) setMapping(documents ? docMap(prev.columns) : autoMap(prev.columns, tcols, match, create)) }, [prev, match, create, cols.data, documents]) // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (f: File | undefined) => {
    if (!f) return
    setFileName(f.name); setSource(sourceOf(f.name)); setFile(f)
  }
  const start = async (confirmed: boolean) => {
    if (startingRef.current) return
    startingRef.current = true; setStarting(true); setJobId(''); setJob(null)
    setErr(''); askNotify()
    try {
      const r = await api<{ job: string }>('POST', `${base}/import`, upload({ source, header, delimiter, encoding, null_as: nullAs || undefined, empty_is_null: emptyNull, keep_formula_quote: keepQuote, createTable: create, ref: target, mapping: source === 'sql' ? undefined : mapping, confirmed, password }, file!))
      setGate(null)
      setJob({ done: false, error: '', rows: 0, batches: 0, total: 0, checked: 0, hits: [], lines: [] }) // the job record exists from here, so `running` stays true past the POST
      follow(r.job)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.body.gate) { setGate(e.body.gate); if (confirmed) setErr(e.message) } else setErr(msg(e))
    } finally { startingRef.current = false; setStarting(false) }
  }
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const follow = async (id: string) => {
    setJobId(id); setStopping(false)
    const ac = abort.current = new AbortController()
    try {
      const j = await watchJob(sid, id, setJob, ac.signal)
      if (source === 'sql' || create) qc.invalidateQueries({ queryKey: ['objects', sid] }) // also after an error: a part of a SQL file may be there
      const done = source === 'sql' ? `Ran ${count(j.rows, 'statement')}` : `Processed ${count(j.rows, 'row')}`
      desktopNotify(j.error ? `Import failed: ${j.error}` : done)
      if (!j.error) { notify(done); onDone() }
    } catch (e) { if (!ac.signal.aborted) setErr(msg(e)) }
  }
  const stop = () => { setStopping(true); api('POST', `${base}/jobs/${jobId}/cancel`).catch((e) => { setStopping(false); setErr(msg(e)) }) }
  const running = (!!job && !job.done) || starting
  const alone = prev && source !== 'sql' && !create && cols.data ? prev.columns.filter((c) => !tcols.some((t) => t.toLowerCase() === c.toLowerCase())) : [] // no table column of that name
  const unnamed = alone.filter((c) => !mapping[c])
  const mapped = source === 'sql' || !prev || prev.columns.some((c) => mapping[c])
  const noRows = !!prev && source !== 'sql' && !create && !prev.rows.length
  const ready = !!prev && mapped && !noRows && (!create || !!newName.trim())

  return (
    <Dialog title={`Import into ${ref.Name}`} onClose={() => !running && onClose()}>
      <div className={ROW}><span className={LABEL} aria-hidden>File</span><input className={FIELD} type="file" aria-label="File" accept=".csv,.tsv,.json,.sql,.parquet,.pq,.gz,text/*" onChange={(e) => pick(e.target.files?.[0])} /></div>
      {file && <>
        <div className={ROW}><span className={LABEL} aria-hidden>Source</span>
          <Select className={FIELD} look="choice" aria-label="Source" value={source} onChange={setSource} options={[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'sql', label: 'SQL dump' }, { value: 'parquet', label: 'Parquet' }]} />
        </div>
        {source !== 'sql' && <label className={ROW}><span className={LABEL}>Encoding</span> <Select className={FIELD} look="choice" aria-label="Encoding" value={encoding} onChange={setEncoding} options={ENCODINGS} /></label>}
          {source === 'csv' && <>
            <label className={ROW}><span className={LABEL}>Delimiter</span> <input className="w-14" aria-label="Delimiter" placeholder="," value={delimiter} maxLength={1} onChange={(e) => setDelimiter(e.target.value)} /></label>
            <label className={CHECK}><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header row</label>
          </>}
        {source !== 'sql' && <>
          <label className={ROW}><span className={LABEL}>NULL as</span> <input className={FIELD} aria-label="NULL as" placeholder="(empty: the [csv] null_as setting)" value={nullAs} onChange={(e) => setNullAs(e.target.value)} /></label>
          <label className={CHECK}><input type="checkbox" checked={emptyNull} onChange={(e) => setEmptyNull(e.target.checked)} />Empty is NULL</label>
          <label className={CHECK} title="Keep the apostrophe before = + - @ instead of reading it as spreadsheet formula quoting"><input type="checkbox" checked={keepQuote} onChange={(e) => setKeepQuote(e.target.checked)} />Keep formula apostrophe</label>
          {!noKey && <label className={CHECK}><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />Create the table</label>}
        </>}
        {source !== 'sql' && !create && !documents && <div className={ROW}><label className={LABEL}>Match columns by</label><Select className={FIELD} look="choice" aria-label="Match columns by" value={match} onChange={setMatch} options={[{ value: 'both', label: 'Name, then order' }, { value: 'name', label: 'Name (ignore case)' }, { value: 'order', label: 'Order' }]} /></div>}
        {source !== 'sql' && create && <div className={ROW}><label className={LABEL} htmlFor="import-new">New table</label><input id="import-new" className={FIELD} value={newName} onChange={(e) => setNewName(e.target.value)} />{ref.Schema && <span className="text-ink-2">in <span className="font-mono text-small">{ref.Schema}</span></span>}</div>}
        {source !== 'sql' && create && !documents && <div className={HINT}>The new table gets one TEXT column per file column; choose skip to leave a column out.</div>}
        {source !== 'sql' && documents && <div className={HINT}>{create ? 'Every field keeps its name' : `Every field keeps its name, also one that ${ref.Name} does not have yet`}; choose skip to leave a field out.</div>}
        {source === 'sql' && <div className={HINT}>The file is run as it is. <span className="font-mono">{fileName}</span></div>}
        {prev && <>
          <div className="text-ink-2 text-small mt-4 mb-1.5">Preview of {prev.rows.length} row{prev.rows.length === 1 ? '' : 's'} from <span className="font-mono">{fileName}</span></div>
          <div className={`${FRAME} max-h-[220px]`}>
            <table className={TABLE}>
              {source !== 'sql' && <thead><tr>{prev.columns.map((c) => (
                <th key={c} className="text-left px-1.5 py-1.5 border-b border-rule font-medium align-top">
                  <div className="font-mono text-ink-2">{c}</div>
                  <Select aria-label={`Map ${c}`} className="mt-1 w-full" value={mapping[c] ?? ''} onChange={(v) => setMapping({ ...mapping, [c]: v })} options={[{ value: '', label: 'skip' }, ...(create ? [c] : documents && !tcols.includes(c) ? [c, ...tcols] : tcols).map((n) => ({ value: n, label: n }))]} />
                </th>))}</tr></thead>}
              <tbody>{prev.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="px-1.5 py-1 border-b border-hair whitespace-nowrap max-w-[24ch] overflow-hidden text-ellipsis">{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </>}
        {unnamed.length > 0 && <div className="text-edit text-small mt-1.5 wrap-anywhere" role="status">Skipped, {ref.Name} has no column of that name: {unnamed.join(', ')}.{mapped ? '' : ' Pick a table column for at least one.'}</div>}
        {noRows && <div className="text-edit text-small mt-1.5" role="status">The file has column names but no rows.</div>}
      </>}
      {gate && <On sid={sid} />}
      {gate && <GateFields gate={gate} label="Safe mode" what="the rows and the table" password={password} setPassword={setPassword} onEnter={() => { if (!running && ready) start(true) }} />}
      {job && <div className="mt-3" role="status">{job.done ? (job.error ? 'Not finished.' : 'Done. ') : 'Importing. '}{!job.error && <>{count(job.rows, source === 'sql' ? 'statement' : 'row')} in {count(job.batches, 'batch')}.</>}</div>}
      {job?.error && <div role="alert" className="text-del mt-1 whitespace-pre-wrap">{/^stopped/.test(job.error) ? 'S' + job.error.slice(1) : `Stopped: ${job.error}`}</div>}
      {err && <div role="alert" className="text-del mt-2 whitespace-pre-wrap">{err}</div>}
      <div className={ACTIONS}>
        {jobId && job && !job.done ? <button className="btn-danger" disabled={stopping} onClick={stop}>{stopping ? 'Stopping…' : 'Stop'}</button> : <button disabled={running} onClick={onClose}>{job?.done ? 'Close' : 'Cancel'}</button>}
        {(!job?.done || !!job.error) && <button className="btn-primary" disabled={running || !file || !ready || info.isPending || (gate?.password && !password) || undefined} onClick={() => start(!!gate)}>{job?.error ? 'Import again' : 'Import'}</button>}
      </div>
    </Dialog>
  )
}
