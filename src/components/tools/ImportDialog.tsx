// Import a CSV, JSON or SQL file into a table.
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, keepsFields, qs, upload, watchJob, type Column, type Gate, type Job, type ObjRef, type SessionInfo } from '../../utils/api'
import { previewLength } from '../../utils/forms'
import { DATA_FILES, importable } from '../../utils/dropped'
import { CHECK, FIELD, FRAME, HINT, LABEL, TABLE } from './form'
import { Dialog, GateFields, On } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { askNotify, desktopNotify } from '../../utils/theme'
import { ACTIONS, ROW, msg } from '../shell/ui'
import { written } from '../../utils/written'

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

// withPicked puts the columns mapped by hand over the automatic mapping. `lost` are the picks that cannot be used now: the file has
// no column of that name, or (allowed) the table has none.
export function withPicked(auto: Record<string, string>, picked: Record<string, string>, allowed: (file: string, table: string) => boolean): { mapping: Record<string, string>; lost: string[] } {
  const ok = (c: string) => Object.hasOwn(auto, c) && (picked[c] === '' || allowed(c, picked[c]))
  return { mapping: Object.fromEntries(Object.keys(auto).map((c) => [c, Object.hasOwn(picked, c) && ok(c) ? picked[c] : auto[c]])), lost: Object.keys(picked).filter((c) => !ok(c)) }
}

type Preview = { columns: string[]; rows: string[][]; likelyDelimiter?: string; delimiterNote?: string }

const sourceOf = (file: string) => (/\.json(\.gz)?$/i.test(file) ? 'json' : /\.sql(\.gz)?$/i.test(file) ? 'sql' : /\.(parquet|pq)$/i.test(file) ? 'parquet' : 'csv')

// before asks about unsent edits, once, unless the rows go to a new table; onDone(true): the user agreed to lose them, and the import is done.
// `file` starts the dialog with a file dropped on the table (the drop zones live in the grid and the sidebar).
export function ImportDialog({ sid, table: ref, file: dropped, onClose, before, onDone, notify }: { sid: string; table: ObjRef; file?: File; onClose: () => void; before?: () => Promise<boolean>; onDone: (agreed: boolean) => void; notify: (m: string) => void }) {
  const base = `/sessions/${sid}`
  const [file, setFile] = useState<File | null>(dropped ?? null)
  const [fileName, setFileName] = useState(dropped?.name ?? '')
  const [source, setSource] = useState(dropped ? sourceOf(dropped.name) : 'csv')
  const [header, setHeader] = useState(true)
  const [delimiter, setDelimiter] = useState('')
  const [delimNote, setDelimNote] = useState('') // what the server says when the file seems to have another delimiter
  const asked = useRef<File | null>(null) // the file whose delimiter was put in the field once: what is there afterwards is the user's
  const [encoding, setEncoding] = useState('utf-8')
  const [matchBy, setMatch] = useState('') // how file columns find table columns: both | name | order
  const match = matchBy || (source === 'csv' && !header ? 'order' : 'name') // by position only when the file has no names: a value in the wrong column is worse than one left out
  const [create, setCreate] = useState(false), [newName, setNewName] = useState('')
  const target = create ? { ...ref, Kind: 'table', Name: newName.trim() } : ref
  const qc = useQueryClient()
  const [nullAs, setNullAs] = useState(''), [emptyNull, setEmptyNull] = useState(false), [keepQuote, setKeepQuote] = useState(false) // cell transform: shared by the preview and the import
  const [prev, setPrev] = useState<{ columns: string[]; rows: string[][] } | null>(null)
  const [picks, setPicks] = useState<{ old?: Record<string, string>; new?: Record<string, string> }>({}) // the columns mapped by hand, apart from the automatic mapping: every option reads the preview again, and must not undo them. One set for the table, one for a table to create
  const [err, setErr] = useState('')
  const [gate, setGate] = useState<Gate | null>(null)
  const [password, setPassword] = useState('')
  const [job, setJob] = useState<Job | null>(null)
  const [jobId, setJobId] = useState(''), [stopping, setStopping] = useState(false)
  const startingRef = useRef(false)
  const [starting, setStarting] = useState(false) // true from the click until the POST answers, so a double click cannot start two imports
  const cols = useQuery({ queryKey: ['cols', sid, ref], queryFn: ({ signal }) => api<Column[]>('GET', `${base}/object/columns` + qs({ schema: ref.Schema, name: ref.Name, kind: ref.Kind }), undefined, signal), gcTime: 0 })
  // the session asks for itself: a board imports into a connection that is not the one on screen
  const info = useQuery({ queryKey: ['session', sid], queryFn: () => api<SessionInfo>('GET', base) })
  const documents = !!info.data && keepsFields(info.data.caps, source)
  const noKey = info.data?.caps.Dialect === 'partiql' || info.data?.caps.Dialect === 'elasticsearch' // DynamoDB cannot create a table without its key, Elasticsearch an index without its mapping
  const tcols = (cols.data ?? []).map((c) => c.Name)

  // otherDelimiter shows the note of a preview, and answers whether the field got the likely delimiter, which reads the preview again
  const otherDelimiter = (p: Partial<Preview> | null) => {
    const likely = p?.likelyDelimiter
    if (!likely) { if (asked.current !== file) setDelimNote(''); return false }
    if (asked.current === file) { setDelimNote(p.delimiterNote ?? ''); return false }
    asked.current = file
    setDelimNote(`${p.delimiterNote} The field Delimiter has it now.`); setDelimiter(likely); setPrev(null); setErr('')
    return true
  }
  useEffect(() => {
    if (!file) return
    let here = true // the preview is of this file with these options: the answer for an earlier one is not shown under this name
    const t = setTimeout(async () => {
      try {
        let body: Blob = file
        if ((source === 'csv' || source === 'sql') && file.size > 1 << 20) { // only the first MB, cut at its last newline (UTF-16 has no single-byte newline, so it is cut as is)
          const head = file.slice(0, 1 << 20)
          body = /^utf-?16/i.test(encoding) ? head : head.slice(0, previewLength(new Uint8Array(await head.arrayBuffer())))
        }
        const p = await api<Preview>('POST', `${base}/import/preview`, upload({ source, header, delimiter, encoding, null_as: nullAs || undefined, empty_is_null: emptyNull, keep_formula_quote: keepQuote }, body))
        if (here && !otherDelimiter(p)) { setPrev(p); setErr('') }
      } catch (e) { if (here && !otherDelimiter(e instanceof ApiError ? e.body : null)) { setPrev(null); setErr(msg(e)) } }
    }, 250)
    return () => { here = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, source, header, delimiter, encoding, nullAs, emptyNull, keepQuote, create, cols.data])
  const to = create ? 'new' : 'old', picked = picks[to] ?? {}
  const { mapping, lost } = withPicked(!prev ? {} : documents ? docMap(prev.columns) : autoMap(prev.columns, tcols, match, create), picked, (c, t) => tcols.includes(t) || ((create || documents) && t === c))

  const pick = async (f: File | undefined) => {
    if (!f) return
    setFileName(f.name); setSource(sourceOf(f.name)); setFile(f); setPicks({}); setDelimNote('')
  }
  // a file dropped anywhere on the dialog is as good as one picked in its field, and nothing behind the dialog hears of it
  const field = useRef<HTMLInputElement>(null)
  const overFile = (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = running ? 'none' : 'copy' }
  const dropFile = (e: React.DragEvent) => {
    const f = e.dataTransfer.files?.[0]
    if (!f) return
    e.preventDefault(); e.stopPropagation()
    if (running) return
    if (!importable(f.name)) return setErr(`Drop a ${DATA_FILES}`)
    const one = new DataTransfer(); one.items.add(f); if (field.current) field.current.files = one.files // the field shows its name
    setErr(''); pick(f)
  }
  const agreed = useRef(false)
  const start = async (confirmed: boolean) => {
    if (startingRef.current) return
    startingRef.current = true
    if (before && !create && !agreed.current) {
      if (!(await before())) { startingRef.current = false; return }
      agreed.current = true
    }
    setStarting(true); setJobId(''); setJob(null)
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
      written({ sid, tables: source === 'sql' ? null : [ref] }) // so may a part of the rows
      const done = [source === 'sql' ? `Ran ${count(j.rows, 'statement')}` : `Processed ${count(j.rows, 'row')}`, ...j.lines].join('. ') // lines: what the engine says of the file, as "0 in column id is kept as 0"
      desktopNotify(j.error ? `Import failed: ${j.error}` : done)
      if (!j.error) { notify(done); onDone(agreed.current && !create) }
    } catch (e) { if (!ac.signal.aborted) setErr(msg(e)) }
  }
  const stop = () => { setStopping(true); api('POST', `${base}/jobs/${jobId}/cancel`).catch((e) => { setStopping(false); setErr(msg(e)) }) }
  const running = (!!job && !job.done) || starting
  const alone = prev && source !== 'sql' && !create && cols.data ? prev.columns.filter((c) => !tcols.some((t) => t.toLowerCase() === c.toLowerCase())) : [] // no table column of that name
  const unnamed = alone.filter((c) => !mapping[c])
  const mapped = source === 'sql' || !prev || prev.columns.some((c) => mapping[c])
  const noRows = !!prev && source !== 'sql' && !create && !prev.rows.length
  const ready = !!prev && mapped && !noRows && (!create || !!newName.trim())

  return (<div className="contents" onDragOver={overFile} onDrop={dropFile}>
    <Dialog title={`Import into ${ref.Name}`} onClose={() => !running && onClose()}>
      <div className={ROW}><span className={LABEL} aria-hidden>File</span><input ref={field} className={FIELD} type="file" aria-label="File" accept=".csv,.tsv,.json,.sql,.parquet,.pq,.gz,text/*" onChange={(e) => pick(e.target.files?.[0])} /></div>
      {file && <>
        <div className={ROW}><span className={LABEL} aria-hidden>Source</span>
          <Select className={FIELD} look="choice" aria-label="Source" value={source} onChange={setSource} options={[{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'sql', label: 'SQL dump' }, { value: 'parquet', label: 'Parquet' }]} />
        </div>
        {source !== 'sql' && <label className={ROW}><span className={LABEL}>Encoding</span> <Select className={FIELD} look="choice" aria-label="Encoding" value={encoding} onChange={setEncoding} options={ENCODINGS} /></label>}
          {source === 'csv' && <>
            <label className={ROW}><span className={LABEL}>Delimiter</span> <input className="w-14" aria-label="Delimiter" placeholder="," value={delimiter} maxLength={1} onChange={(e) => { setDelimiter(e.target.value); setDelimNote('') }} />{delimiter === '\t' && <span className="text-ink-2">tab</span>}</label>
            {delimNote && <div className="text-edit text-small mt-1.5 wrap-anywhere" role="status">{delimNote}</div>}
            <label className={CHECK}><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header row</label>
          </>}
        {source !== 'sql' && <>
          <label className={ROW}><span className={LABEL}>NULL as</span> <input className={FIELD} aria-label="NULL as" placeholder="(empty: the [csv] null_as setting)" value={nullAs} onChange={(e) => setNullAs(e.target.value)} /></label>
          <label className={CHECK}><input type="checkbox" checked={emptyNull} onChange={(e) => setEmptyNull(e.target.checked)} />Empty is NULL</label>
          <label className={CHECK} title="Keep the apostrophe before = + - @ instead of reading it as spreadsheet formula quoting"><input type="checkbox" checked={keepQuote} onChange={(e) => setKeepQuote(e.target.checked)} />Keep formula apostrophe</label>
          {!noKey && <label className={CHECK}><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />Create the table</label>}
        </>}
        {source !== 'sql' && !create && !documents && <div className={ROW}><label className={LABEL}>Match columns by</label><Select className={FIELD} look="choice" aria-label="Match columns by" value={match} onChange={(m) => { setMatch(m); setPicks({ ...picks, old: undefined }) }} options={[{ value: 'both', label: 'Name, then order' }, { value: 'name', label: 'Name (ignore case)' }, { value: 'order', label: 'Order' }]} /></div>}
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
                  <Select aria-label={`Map ${c}`} className="mt-1 w-full" value={mapping[c] ?? ''} onChange={(v) => setPicks({ ...picks, [to]: { ...picked, [c]: v } })} options={[{ value: '', label: 'skip' }, ...(create ? [c] : documents && !tcols.includes(c) ? [c, ...tcols] : tcols).map((n) => ({ value: n, label: n }))]} />
                </th>))}</tr></thead>}
              <tbody>{prev.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="px-1.5 py-1 border-b border-hair whitespace-nowrap max-w-[24ch] overflow-hidden text-ellipsis">{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </>}
        {unnamed.length > 0 && <div className="text-edit text-small mt-1.5 wrap-anywhere" role="status">Skipped, {ref.Name} has no column of that name: {unnamed.join(', ')}.{mapped ? '' : ' Pick a table column for at least one.'}</div>}
        {prev && source !== 'sql' && lost.length > 0 && <div className="text-edit text-small mt-1.5 wrap-anywhere" role="status">Your choice for {lost.join(', ')} is not used: the file or {ref.Name} no longer has the column.</div>}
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
  </div>)
}
