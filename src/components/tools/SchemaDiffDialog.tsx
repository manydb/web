// Schema diff: compare a schema with another one, here or in another connection of the same SQL family. The server returns a plan
// that opens in the preview dialog, or an up and a down script that open in MigrationDialog.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Plan, type SessionInfo } from '../../utils/api'
import { useLeaving } from '../../hooks/useLeaving'
import { FIELD, INTRO, LABEL } from './form'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { ACTIONS, ROW, msg } from '../shell/ui'
import { MigrationDialog, type Migration } from './MigrationDialog'

const NONE = 'No differences: the two schemas have the same structure.' // an older engine does not say what it did not compare

export function SchemaDiffDialog({ sid, info, onPlan, onText, onClose, notify }: { sid: string; info: SessionInfo; onPlan: (p: Plan) => void; onText: (sql: string) => void; onClose: () => void; notify: (m: string) => void }) {
  const hasSchemas = !!info.caps.Schemas
  const q = useQuery({ queryKey: ['schemas', sid], queryFn: () => api<{ schemas: string[]; current: string }>('GET', `/sessions/${sid}/schemas`), gcTime: 0, enabled: hasSchemas })
  const targets = useQuery({ queryKey: ['diff-targets', sid], queryFn: () => api<{ connections: string[] }>('GET', `/sessions/${sid}/tools/schema-diff`), gcTime: 0 })
  const [from, setFrom] = useState(info.schema), [to, setTo] = useState(''), [conn, setConn] = useState('')
  const [drops, setDrops] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState<'' | 'plan' | 'text' | 'files'>(''), [same, setSame] = useState('')
  const [mig, setMig] = useState<Migration | null>(null)
  const schemas = q.data?.schemas ?? [], others = targets.data?.connections ?? []
  const here = '', body = { From: hasSchemas ? from : '', To: to, With: conn }
  // another connection's schemas are not listed here: its field is typed, and empty means its current schema
  const ready = hasSchemas ? !!from && (conn !== here || (!!to && from !== to)) : conn !== here
  const leaving = useLeaving()
  const run = async (what: 'plan' | 'text' | 'files') => {
    setBusy(what); setErr(''); setSame('')
    try {
      if (what !== 'files') {
        const p = await api<Plan & { same?: string; text?: string }>('POST', `/sessions/${sid}/tools/schema-diff`, what === 'text' ? { ...body, Text: true, Drops: drops } : body, leaving())
        if (p.text) { onClose(); onText(p.text); return }
        if (p.statements.length) { onClose(); onPlan({ ...p, schema: body.From || undefined }); return }
        setSame(p.same ?? NONE)
      } else {
        const m = await api<Migration & { empty?: boolean; same?: string }>('POST', `/sessions/${sid}/tools/migration`, { ...body, Drops: drops }, leaving())
        if (!m.empty) setMig(m)
        else setSame(m.kept.length ? `Nothing to migrate: only ${m.kept.join(', ')} would go, and dropping tables is off.` : m.same ?? NONE)
      }
    } catch (e) { setErr(msg(e)) }
    setBusy('')
  }
  if (mig) return <MigrationDialog sid={sid} migration={mig} onBack={() => setMig(null)} onClose={onClose} notify={notify} />
  return (
    <Dialog title="Schema diff" onClose={onClose}>
      <p className={INTRO}>Plans the statements that make the first schema look like the second: tables, columns, indexes, keys, CHECK constraints and enum types. Other objects that differ are named. You see them before anything is sent or saved.</p>
      {(q.error || targets.error) && <div className="text-del">{msg(q.error ?? targets.error)}</div>}
      {!hasSchemas && targets.data && !others.length && <div className="text-ink-2">{info.driver} has no schemas to compare. Save another {info.driver} connection to compare the two databases.</div>}
      {hasSchemas && <div className={ROW}><label className={LABEL}>Change schema</label><Select className={FIELD} placeholder="Pick a schema" aria-label="From schema" value={from} onChange={setFrom} options={schemas} /></div>}
      {!hasSchemas && <div className={ROW}><span className={LABEL}>Change</span><span className="flex-1 min-w-0 wrap-anywhere"><span className="font-mono text-small">{info.database}</span> (this connection)</span></div>}
      {(others.length > 0 || !hasSchemas) && <div className={ROW}><label className={LABEL}>To look like</label><Select className={FIELD} look="choice" aria-label="In connection" value={conn} onChange={(v) => { setConn(v); setTo('') }}
        options={[{ value: here, label: hasSchemas ? 'This connection' : 'Pick a connection' }, ...others.map((n) => ({ value: n, label: n }))]} /></div>}
      {hasSchemas && <div className={ROW}><label className={LABEL}>{others.length ? 'Schema' : 'To look like'}</label>
        {conn === here ? <Select className={FIELD} placeholder="Pick a schema" aria-label="To schema" value={to} onChange={setTo} options={schemas.filter((s) => s !== from)} />
          : <input aria-label="To schema" className="flex-1 min-w-0" placeholder="empty: the schema that connection opens in" value={to} onChange={(e) => setTo(e.target.value)} />}</div>}
      <label className="flex items-start gap-2.5 my-2 pl-[138px] max-[760px]:pl-0"><input type="checkbox" className="mt-[3px]" checked={drops} onChange={(e) => setDrops(e.target.checked)} /><span>Drop the tables that only the first schema has
        <span className="block mt-0.5 text-small text-ink-2">Off, migration files leave those tables alone and an editor tab has their drops as comments. Plan changes always includes the drops.</span></span></label>
      {same && <div className="text-ink-2" role="status">{same}</div>}
      {err && <div className="text-del whitespace-pre-wrap" role="alert">{err}</div>}
      <div className={ACTIONS}>
        <button onClick={onClose}>Cancel</button>
        <button disabled={!!busy || !ready} onClick={() => run('files')} title="Preview an up and a down script and save them as a pair">{busy === 'files' ? 'Comparing…' : 'Migration files…'}</button>
        <button disabled={!!busy || !ready} onClick={() => run('text')} title="Write the statements to a new editor tab, to change them or leave some out">{busy === 'text' ? 'Comparing…' : 'Open in editor'}</button>
        <button className="btn-primary" disabled={!!busy || !ready} onClick={() => run('plan')}>{busy === 'plan' ? 'Comparing…' : 'Plan changes'}</button>
      </div>
    </Dialog>
  )
}
