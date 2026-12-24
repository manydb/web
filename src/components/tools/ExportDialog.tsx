// Export a table, query result or selection to a file.
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, startJob, download, exportFormats, exportSaved, qs, saveBlob, sqlStructure, watchJob, type Column, type FilterSet, type Meta, type ObjRef } from '../../utils/api'
import { enterSubmits } from '../../utils/forms'
import { hiddenWord, mayHide, unreadable } from '../../utils/columns'
import { CHECK, FIELD, HINT, LABEL } from './form'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { askNotify, desktopNotify } from '../../utils/theme'
import { ACTIONS, ROW, msg } from '../shell/ui'

// formats that are containers of their own: gzip on top is not offered (export.Binary on the server)
const BINARY = new Set(['xlsx', 'parquet'])

export type ExportSource =
  | { mode: 'table'; ref: ObjRef; filters: FilterSet; sort: { Column: string; Desc: boolean }[]; columns: string[]; limit: number; offset: number; at?: string }
  | { mode: 'query'; text: string; columns: string[]; limit: number; resultId?: string; loaded: number; cut: boolean } // loaded: the rows on screen, Load more included; cut: the query returns more

export function ExportDialog({ sid, dialect, source, onClose, notify }: { sid: string; dialect: string; source: ExportSource; onClose: () => void; notify: (m: string) => void }) {
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity }).data
  const table = source.mode === 'table'
  const [format, setFormat] = useState('csv')
  const [gzip, setGzip] = useState(false)
  const [structure, setStructure] = useState(false)
  const [drop, setDrop] = useState(false)
  const [page, setPage] = useState(false) // current page only
  const [invisible, setInvisible] = useState(false)
  const cols = useQuery({ queryKey: ['cols', sid, table ? source.ref : null], enabled: table && (mayHide(dialect) || dialect === 'postgres'), queryFn: ({ signal }) => api<Column[]>('GET', `/sessions/${sid}/object/columns` + (source.mode === 'table' ? qs({ schema: source.ref.Schema, name: source.ref.Name, kind: source.ref.Kind }) : ''), undefined, signal), gcTime: 0 })
  const unseen = (cols.data ?? []).filter((c) => c.Invisible && !unreadable(c)).map((c) => c.Name) // SELECT * leaves them out, and so does the file unless asked
  const [nullAs, setNullAs] = useState('')
  const [headerSet, setHeader] = useState<boolean | null>(null)
  const header = headerSet ?? meta?.export?.header ?? true // [export] header until the box is clicked
  const [lineBreak, setLineBreak] = useState('')
  const ext = format + (gzip && !BINARY.has(format) ? '.gz' : '')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<number | null>(null) // a whole-table export runs as a background job: its progress
  const [err, setErr] = useState('')
  const abort = useRef<AbortController | null>(null)
  const running = useRef('') // the server job of a whole-table export: a cancel stops it there too, not only the progress poll
  const cancel = () => { abort.current?.abort(); if (running.current) api('DELETE', `/sessions/${sid}/jobs/${running.current}`).catch(() => {}); running.current = '' }
  useEffect(() => cancel, []) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    setBusy(true); setErr(''); askNotify()
    const ac = abort.current = new AbortController()
    try {
      let cut = 0, note = ''
      const body = {
        mode: source.mode === 'query' ? 'query' : page ? 'page' : 'table', format, gzip: gzip && !BINARY.has(format),
        structure: structure && format === 'sql' && table, drop: drop && format === 'sql' && table, columns: source.columns, invisible: table && !page && invisible, filename: name.trim() || undefined, fileName: name.trim() || undefined,
        header: format === 'csv' ? header : undefined,
        // shortcut: the camelCase twins are the older spelling, drop them once the server only reads the snake_case names
        null_as: format === 'csv' && nullAs !== '' ? nullAs : undefined, nullAs: format === 'csv' && nullAs !== '' ? nullAs : undefined, lineBreak: format === 'csv' && lineBreak !== '' ? lineBreak : undefined,
        ...(source.mode === 'table' ? { ref: source.ref, filters: source.filters, sort: source.sort, limit: source.limit, offset: source.offset, at: source.at } : { text: source.text, limit: source.limit, resultId: source.resultId, loaded: source.loaded }),
      }
      if (body.mode === 'table') {
        const { job } = await startJob(sid, 'export', { ...body, job: true }, ac.signal)
        setRows(0); running.current = job
        const j = await watchJob(sid, job, (x) => setRows(x.rows), ac.signal)
        running.current = ''
        if (j.error) throw new Error(j.error)
        const f = await download(`/sessions/${sid}/jobs/${job}/file`, undefined, ac.signal)
        saveBlob(f.blob, f.name); note = f.note
      } else {
        const f = await download(`/sessions/${sid}/export`, body, ac.signal)
        saveBlob(f.blob, f.name); cut = f.cut; note = f.note
      }
      notify(exportSaved(cut, note)); desktopNotify('Export finished'); onClose()
    } catch (e) { if (!ac.signal.aborted) { setErr(msg(e)); setBusy(false); setRows(null) } }
  }
  return (
    <Dialog title={`Export ${table ? source.ref.Name : 'result'}`} onClose={() => { cancel(); onClose() }}>
      <div className={ROW}><label className={LABEL}>Format</label><Select className={FIELD} look="choice" aria-label="Format" value={format} onChange={setFormat} options={exportFormats(dialect)} /></div>
      {table && <div className={ROW}><label className={LABEL}>Rows</label><Select className={FIELD} look="choice" aria-label="Rows" value={page ? 'page' : 'all'} onChange={(v) => setPage(v === 'page')} options={[{ value: 'all', label: 'Whole table (filters applied)' }, { value: 'page', label: 'Current page only' }]} /></div>}
      {unseen.length > 0 && !page && <label className={CHECK}><input type="checkbox" checked={invisible} onChange={(e) => setInvisible(e.target.checked)} />Include {hiddenWord(dialect)} columns ({unseen.join(', ')})</label>}
      {format === 'csv' && meta?.csvWarning && <div className={`${HINT} !text-edit`} role="alert">{meta.csvWarning}</div>}
      {format === 'csv' && <>
        <label className={CHECK}><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header row</label>
        <div className={ROW}><label className={LABEL}>NULL as</label><input className="flex-1 min-w-0" aria-label="NULL as" placeholder={meta?.config.csv.NullAs ? `${meta.config.csv.NullAs} (from the settings)` : 'empty (from the settings)'} value={nullAs} onChange={(e) => setNullAs(e.target.value)} /></div>
        <div className={ROW}><label className={LABEL}>Line breaks</label><Select className={FIELD} look="choice" aria-label="Line breaks" value={lineBreak} onChange={setLineBreak} options={[{ value: '', label: 'As in the settings' }, { value: '\n', label: 'LF (Unix)' }, { value: '\r\n', label: 'CRLF (Windows)' }]} /></div>
      </>}
      {!BINARY.has(format) && <label className={CHECK}><input type="checkbox" checked={gzip} onChange={(e) => setGzip(e.target.checked)} />Compress with gzip</label>}
      {format === 'sql' && table && sqlStructure(dialect) && <>
        <label className={CHECK}><input type="checkbox" checked={structure} onChange={(e) => setStructure(e.target.checked)} />Include the table structure (CREATE TABLE)</label>
        <label className={CHECK}><input type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} />Drop the table first</label>
      </>}
      <div className={ROW}><label className={LABEL}>File name</label><input className="flex-1 min-w-0" aria-label="File name" placeholder={`${meta?.export?.filename || '{table}'}.${ext}`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => enterSubmits(e, () => !busy && go())} /></div>
      <div className={HINT}>Pattern tokens: <code>{'{connection} {database} {table} {tag} {date} {time}'}</code>. Default: <code>{meta?.export?.filename || '{table}'}</code>.</div>
      <div className={HINT}>{source.columns.length ? `${source.columns.length} visible column${source.columns.length === 1 ? '' : 's'}.` : 'All columns.'}</div>
      {source.mode === 'query' && source.cut && <div className={`${HINT} !text-edit`} role="note">Only the first {source.loaded.toLocaleString()} rows are exported: the query returns more.</div>}
      {rows !== null && <div className={`${HINT} mt-2`} role="status">{rows} rows written…</div>}
      {err && <div role="alert" className="text-del mt-2">{err}</div>}
      <div className={ACTIONS}><button onClick={() => { cancel(); onClose() }}>Cancel</button><button className="btn-primary" disabled={busy} onClick={go}>{busy ? 'Exporting…' : 'Export'}</button></div>
    </Dialog>
  )
}
