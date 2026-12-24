// Backup and restore dialog, with the dump/restore tool paths of the connection.
import { Fragment, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, download, etags, qs, saveBlob, watchJob, type Connection, type Gate, type Job, type SessionInfo } from '../../utils/api'
import { CHECK, FIELD, GROUP, HINT, LABEL, STACK } from '../tools/form'
import { Dialog, GateFields, On, confirm } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { askNotify, desktopNotify } from '../../utils/theme'
import { BACKUP_TOOLS, commonBackupOptions, extraArgs, extraExample, plainName, restoreQuestion, type BackupOption } from '../../utils/backup'
import { enterSubmits } from '../../utils/forms'
import { ACTIONS, ROW, msg } from '../shell/ui'
import { showing, whereIs } from '../../utils/showing'
import { Sql } from '../shell/Sql'
import { written } from '../../utils/written'

type Review = { display: string; tool: { Name: string; Path?: string; Found: boolean }; gate?: Gate; levelLabel: string; job?: string; exists?: boolean; create?: { Text: string }[] }

export function BackupDialog({ sid, info, restore, onClose, notify }: { sid: string; info: SessionInfo; restore: boolean; onClose: () => void; notify: (m: string) => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState('')
  const [gzip, setGzip] = useState(false)
  const [format, setFormat] = useState('plain')
  const [dataOnly, setDataOnly] = useState(false)
  const [schemaOnly, setSchemaOnly] = useState(false)
  const [rev, setRev] = useState<Review | null>(null)
  const [newDb, setNewDb] = useState(false), [dbName, setDbName] = useState(''), [enc, setEnc] = useState(''), [col, setCol] = useState('') // restore into a database created on the spot
  const [paths, setPaths] = useState(false)
  const [extra, setExtra] = useState(''), [ticked, setTicked] = useState<string[]>([]), [pattern, setPattern] = useState(restore ? '' : '{database}-{date}.sql') // extra tool options and a file-name pattern; a backup starts from the default name, so Review command works at once
  // a Postgres restore runs psql for a plain .sql file and pg_restore for an archive: once a file is named, ask for that tool's options
  const [pickedFile, setPickedFile] = useState('')
  useEffect(() => { const t = setTimeout(() => setPickedFile(file.trim()), 300); return () => clearTimeout(t) }, [file])
  const byFile = restore && info.driver === 'postgres' ? pickedFile : ''
  const common = useQuery({ queryKey: ['backup-common', sid, restore, byFile, byFile ? format : ''], gcTime: 0, retry: false, placeholderData: (prev) => prev, queryFn: async (): Promise<{ options: BackupOption[]; extra: string[]; server?: { hint: string } }> => {
    // the server's list (backup.CommonOptionsFor / AllowedExtraFor); the static copy is only the fallback when the request fails
    try { const r = await api<{ options?: BackupOption[]; extra?: string[]; server?: { hint: string } }>('GET', `/sessions/${sid}/backup/options?restore=${restore ? 1 : 0}${byFile ? qs({ file: byFile, format: format === 'custom' ? 'custom' : undefined }).replace(/^\?/, '&') : ''}`); return { options: r.options ?? [], extra: r.extra ?? [], server: r.server } } catch { return { options: commonBackupOptions(info.driver, restore), extra: [] } }
  } })
  // engines whose server runs the backup (db.SQLBackup): a location the server reaches instead of a file, and no tool options
  const server = common.data?.server
  useEffect(() => { // a flag the new tool does not take must not stay ticked
    if (common.data && !common.isPlaceholderData) setTicked((t) => { const keep = t.filter((f) => common.data!.options.some((o) => o.Flag === f)); return keep.length === t.length ? t : keep })
  }, [common.data, common.isPlaceholderData])
  const [job, setJob] = useState<{ id: string; data: Job } | null>(null)
  // what was chosen last time on this connection (remembered by the server, shared with the terminal UI)
  const last = useQuery({ queryKey: ['backup-options', info.name], queryFn: () => api<{ options: Record<string, string> }>('GET', '/state/backup-options' + qs({ conn: info.name, session: sid })), gcTime: 0 })
  const used = useRef(false)
  useEffect(() => {
    const o = last.data?.options; if (!o || used.current) return
    used.current = true
    const p = restore ? 'restore.' : 'backup.' // the terminal UI's keys
    if (plainName(o[p + 'file'])) setFile(o[p + 'file'])
    if (o[p + 'location']) setFile(o[p + 'location'])
    setGzip(o[p + 'gzip'] === 'true'); if (o[p + 'format']) setFormat(o[p + 'format']); setDataOnly(o[p + 'data'] === 'true'); setSchemaOnly(o[p + 'schema'] === 'true')
  }, [last.data])
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const logEnd = useRef<HTMLPreElement>(null)
  const path = `/sessions/${sid}/${restore ? 'restore' : 'backup'}`
  const opts = info.caps.Dialect === 'postgres' || info.caps.Dialect === 'mysql'
  const body = server ? { File: file, ...(restore && newDb && dbName.trim() ? { NewDatabase: dbName.trim() } : {}) } : { File: file, filename: pattern.trim() || undefined, extra: extraArgs(ticked, extra), Gzip: gzip, Format: format, DataOnly: dataOnly, SchemaOnly: schemaOnly, ...(restore && newDb && dbName.trim() ? { NewDatabase: dbName.trim(), CreateOpts: opts ? { encoding: enc.trim(), collation: col.trim() } : undefined } : {}) }
  const asks = JSON.stringify(body), asksNow = useRef(asks); asksNow.current = asks
  const call = async (run: boolean) => {
    setErr('')
    if (run && !restore && rev?.exists && !(await confirm('That backup file already exists in the backups folder. Overwrite it?', undefined, 'Overwrite'))) return
    const q = restoreQuestion(info.name, showing(sid)?.database ?? info.database, newDb ? dbName.trim() : '', !!server)
    if (run && restore && !(await confirm(q.title, [...(q.note ? [q.note, ''] : []), ...(rev?.create?.length ? [`First creates database ${dbName.trim()}:`, ...rev.create.map((c) => c.Text), ''] : []), rev?.display ?? ''].join('\n'), 'Restore'))) return // it overwrites data: asked like the terminal does, whichever key or button got here
    if (run) askNotify()
    try {
      const r = await api<Review>('POST', path, { ...body, Run: run, Confirmed: run, Password: password })
      if (!run) return asksNow.current === asks ? setRev(r) : undefined // the form was changed meanwhile: this is not the command it runs now
      setJob({ id: r.job!, data: { done: false, error: '', lines: [] } as unknown as Job })
    } catch (e) { setErr(msg(e)); if (e instanceof ApiError && e.status === 409 && e.body.gate) setRev((v) => v && { ...v, gate: e.body.gate }) }
  }
  useEffect(() => {
    if (!job?.id) return
    const ac = new AbortController(), id = job.id
    watchJob(sid, id, (d) => setJob({ id, data: d }), ac.signal).then((d) => {
      const m = d.error ? `${restore ? 'Restore' : 'Backup'} failed: ${d.error}` : `${restore ? 'Restore' : 'Backup'} finished`
      notify(m); desktopNotify(m)
      if (restore) { for (const k of ['objects', 'schemas', 'cols']) qc.invalidateQueries({ queryKey: [k, sid] }); written({ sid, tables: null }) } // also after an error: a part may be there
      api<Job>('GET', `/sessions/${sid}/jobs/${id}`).then((j) => j.file && setJob({ id, data: { ...d, file: j.file } })).catch(() => {}) // the finished job names its file
    }).catch((e) => { if (!ac.signal.aborted) setErr(msg(e)) })
    return () => ac.abort()
  }, [job?.id])
  useEffect(() => { logEnd.current?.scrollTo(0, logEnd.current.scrollHeight) }, [job?.data.lines.length])
  const running = !!job && !job.data.done
  return (
    <Dialog title={restore ? 'Restore database' : 'Back up database'} onClose={running ? () => {} : onClose}>
      {!job && (
        <>
          <div className={ROW}><span className={LABEL} aria-hidden>{server ? 'Location' : 'File'}</span><input autoFocus className={FIELD} onKeyDown={(e) => enterSubmits(e, () => { if (rev?.display && rev.tool.Found) { if (!rev.gate?.password || password) call(true); else setErr('Enter the database password first') } else if (file || (!server && pattern.trim())) call(false) })} placeholder={server ? 'location on the server' : restore ? 'name of the file to restore' : 'name of the backup file'} title={server ? server.hint : 'Files live in the backups folder of the data directory'} aria-label={server ? 'Location' : 'File path'} value={file} onChange={(e) => { setFile(e.target.value); setRev(null) }} /></div>
          {server && <div className={`${HINT} mb-1`}>{server.hint}. The server reads and writes it, not this computer.</div>}
          {!server && <div className={ROW}><label className={LABEL} htmlFor="backup-pattern">File name pattern</label><input id="backup-pattern" className={FIELD} placeholder="{database}-{date}.sql" title="Tokens: {connection} {database} {table} {tag} {date} {time}. Used instead of the name above when filled." value={pattern} onChange={(e) => { setPattern(e.target.value); setRev(null) }} /></div>}
          {!server && <div className={ROW}><span className={LABEL} aria-hidden>Format</span><div className={`${FIELD} flex flex-wrap items-center gap-x-4 gap-y-1.5 min-h-7`}>
            {info.driver === 'postgres' && <Select look="choice" aria-label="Format" value={format} onChange={(v) => { setFormat(v); setRev(null) }} options={['plain', 'custom']} />}
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={gzip} onChange={(e) => { setGzip(e.target.checked); setRev(null) }} />gzip</label>
            {!restore && <label className="flex items-center gap-1.5"><input type="checkbox" checked={dataOnly} onChange={(e) => { setDataOnly(e.target.checked); setRev(null) }} />data only</label>}
            {!restore && <label className="flex items-center gap-1.5"><input type="checkbox" checked={schemaOnly} onChange={(e) => { setSchemaOnly(e.target.checked); setRev(null) }} />schema only</label>}
          </div></div>}
          {restore && <div>
            <label className={CHECK}><input type="checkbox" checked={newDb} onChange={(e) => { setNewDb(e.target.checked); setRev(null) }} />{server || info.driver === 'mongodb' ? 'Restore into a new database' : 'Restore into a new database, created first' /* mongorestore makes it */}</label>
            {server && !newDb && <div className={HINT}>The restore goes into a new database first; only once it worked is the current one renamed aside (kept) and replaced.</div>}
            {newDb && <div className={`${CHECK} flex-wrap [&>input]:flex-1 [&>input]:min-w-[15em] [&>input:first-child]:basis-full`}><input aria-label="New database name" placeholder="new database name" value={dbName} onChange={(e) => { setDbName(e.target.value); setRev(null) }} />
              {opts && !server && <><input aria-label="Encoding" placeholder="encoding (optional)" value={enc} onChange={(e) => { setEnc(e.target.value); setRev(null) }} /><input aria-label="Collation" placeholder="collation (optional)" value={col} onChange={(e) => { setCol(e.target.value); setRev(null) }} /></>}</div>}
          </div>}
          {!server && <>
          {!!common.data?.options.length && <fieldset className="min-w-0 mt-4"><legend className={`${GROUP} mb-1.5`}>Common options</legend>
            {restore && info.driver === 'postgres' && !byFile && <div className="text-ink-2 text-small mb-1.5">Pick a file to see its tool's options (psql for .sql, pg_restore for an archive).</div>}
            <div className="flex flex-col gap-1.5">{common.data.options.map((o) => <label key={o.Flag} className="flex items-start gap-2" title={o.Desc}><input type="checkbox" className="mt-[3px] flex-none" checked={ticked.includes(o.Flag)} onChange={(e) => { setTicked(e.target.checked ? [...ticked, o.Flag] : ticked.filter((x) => x !== o.Flag)); setRev(null) }} /><code className="flex-none text-small">{o.Flag}</code><span className="text-small text-ink-2">{o.Desc}</span></label>)}</div></fieldset>}
          <div className={`${ROW} mt-3`}><label className={LABEL} htmlFor="backup-extra">Extra options</label><input id="backup-extra" className={FIELD} placeholder={restore && info.driver === 'postgres' && !byFile ? '' : extraExample(common.data)} value={extra} onChange={(e) => { setExtra(e.target.value); setRev(null) }} /></div>
          {!!common.data?.extra.length && <div className={HINT}>Also accepted: <code>{common.data.extra.map((x, i) => <Fragment key={x}>{i ? ' ' : ''}<span className="whitespace-nowrap">{x}</span></Fragment>)}</code></div>}</>}
          {rev && (
            <div className="mt-3">
              {restore && <On sid={sid} text={newDb ? `Into the new database ${dbName} on ${info.name}` : `Into ${whereIs(sid, '')}`} />}
              {rev.create && rev.create.length > 0 && <><div className="text-ink-2 mb-1">First this is sent to the server:</div><pre className="wrap-anywhere"><Sql sid={sid} text={rev.create.map((c) => c.Text).join('\n')} /></pre></>}
              {!rev.tool.Found && <div className="text-del">{rev.tool.Name || 'The backup tool'} {rev.tool.Path ? `was not found at ${rev.tool.Path}` : 'is not on PATH'}. Install it, or set its path.</div>}
              {rev.tool.Found && rev.tool.Path && <div className="text-ink-2 text-small my-2">Tool: <span className="font-mono">{rev.tool.Path}</span></div>}
              {rev.display && <><div className="text-ink-2 mb-1">{server ? 'The server runs:' : 'This will run:'}</div><pre className="wrap-anywhere"><Sql sid={sid} text={rev.display} /></pre></>}
              {rev.display && rev.gate && <GateFields gate={rev.gate} label={rev.levelLabel} password={password} setPassword={setPassword} onEnter={() => call(true)} />}
            </div>
          )}
          {err && <div className="text-del mt-2">{err}</div>}
          <div className={ACTIONS}>
            {server ? <span className="mr-auto" /> : <button className="btn-ghost mr-auto" onClick={() => setPaths(true)} title="Where the dump and restore programs are, for this connection">Tool paths…</button>}
            <button onClick={onClose}>Cancel</button>
            {!rev?.display || !rev.tool.Found ? <button className="btn-primary" disabled={(!file && (!!server || !pattern.trim())) || (restore && newDb && !dbName.trim())} onClick={() => call(false)}>Review command</button>
              : <button className="btn-primary" disabled={!!rev.gate?.password && !password} onClick={() => call(true)}>{restore ? 'Restore' : 'Back up'}</button>}
          </div>
        </>
      )}
      {job && (
        <>
          <pre ref={logEnd} className="min-h-[8em] max-h-[40vh] overflow-auto wrap-anywhere" role="log" aria-live="polite" aria-label="Output">{job.data.lines.join('\n') || (job.data.done ? '(no output)' : 'Starting…')}</pre>
          {job.data.error && <div className="text-del mt-2 wrap-anywhere">{job.data.error}</div>}
          {job.data.done && !job.data.error && <div className="mt-2">Done.</div>}
          {err && <div className="text-del mt-2">{err}</div>}
          <div className={ACTIONS}>
            {running ? <button className="btn-danger" onClick={() => api('POST', `/sessions/${sid}/jobs/${job.id}/cancel`).catch((e) => setErr(msg(e)))}>Cancel</button> : <>
              {job.data.file && !job.data.error && <button onClick={async () => { try { const f = await download(`/sessions/${sid}/jobs/${job.id}/file`); saveBlob(f.blob, f.name) } catch (e) { setErr(msg(e)) } }}>Download {job.data.file}</button>}
              <button className="btn-primary" autoFocus onClick={onClose}>Close</button></>}
          </div>
        </>
      )}
      {paths && <ToolPathsDialog info={info} onClose={() => setPaths(false)} onSaved={() => { setPaths(false); setRev(null) }} />}
    </Dialog>
  )
}

// Where this connection's dump and restore programs are, instead of looking them up on PATH. Saved on the connection.
function ToolPathsDialog({ info, onClose, onSaved }: { info: SessionInfo; onClose: () => void; onSaved: () => void }) {
  const conns = useQuery({ queryKey: ['conns-tools'], queryFn: () => api<Connection[]>('GET', '/connections'), gcTime: 0 })
  const [vals, setVals] = useState<Record<string, string>>({}), [err, setErr] = useState('')
  const mine = conns.data?.find((c) => c.Name === info.name)
  const names = BACKUP_TOOLS[info.driver] ?? []
  useEffect(() => { if (mine) setVals({ ...mine.Tools }) }, [mine?.Name, JSON.stringify(mine?.Tools)]) // eslint-disable-line react-hooks/exhaustive-deps -- newer paths saved elsewhere replace the stale copy
  const save = async () => {
    const tools = Object.fromEntries(Object.entries(vals).filter(([k, v]) => names.includes(k) && v.trim()).map(([k, v]) => [k, v.trim()]))
    try {
      await api('PUT', '/connections', conns.data!.map((c) => (c.Name === info.name ? { ...c, Tools: Object.keys(tools).length ? tools : undefined } : c)), undefined, etags['/connections'] ? { 'If-Match': etags['/connections'] } : undefined)
      onSaved()
    } catch (e) { setErr(msg(e)) }
  }
  return (
    <Dialog title={`Tool paths for ${info.name}`} onClose={onClose}>
      {conns.isLoading && <div className="text-ink-2">Loading…</div>}
      {mine?.Source && <div className="text-ink-2">This connection comes from a connection source file: edit that file to set tool paths.</div>}
      {mine && !mine.Source && <>
        {names.length === 0 && <div className="text-ink-2">{info.driver} needs no dump program.</div>}
        {names.map((n) => <div key={n} className={ROW}><label className={`w-32 flex-none font-mono text-small ${STACK}`}>{n}</label><input className={FIELD} aria-label={`Path of ${n}`} placeholder="empty = look it up on PATH" value={vals[n] ?? ''} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} /></div>)}
        <p className={`${HINT} m-0`}>An absolute path to the program, named like it (pg_dump, pg_dump-16). The server runs it, so it must be a dump tool.</p>
      </>}
      {err && <div className="text-del mt-2">{err}</div>}
      <div className={ACTIONS}><button onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!mine || !!mine.Source || !names.length} onClick={save}>Save</button></div>
    </Dialog>
  )
}
