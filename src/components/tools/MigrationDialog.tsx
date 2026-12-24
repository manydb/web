// The up and down script of a schema diff, with the marks the server wrote above risky statements, and the form that saves them.
import { useState } from 'react'
import { api, saveBlob } from '../../utils/api'
import { revealPath } from '../../utils/files'
import { markTone } from '../../utils/migration'
import { FIELD, HINT, INTRO, LABEL } from './form'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { Sql } from '../shell/Sql'
import { ACTIONS, ROW, msg } from '../shell/ui'

type Script = { text: string; summary: string }
export type Migration = { id: string; folder: string; style: string; kept: string[]; up: Script; down: Script }
const TONE = { bad: 'text-del', warn: 'text-edit', note: 'text-ink-2', '': '' }
const base = (p: string) => p.split(/[\\/]/).pop()!

export function MigrationDialog({ sid, migration: m, onBack, onClose, notify }: { sid: string; migration: Migration; onBack: () => void; onClose: () => void; notify: (m: string) => void }) {
  const [tab, setTab] = useState<'up' | 'down'>('up')
  const [name, setName] = useState('schema_diff'), [style, setStyle] = useState(m.style)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [saved, setSaved] = useState<{ up: string; down: string } | null>(null)
  const save = async () => {
    setBusy(true); setErr('')
    try { setSaved(await api<{ up: string; down: string }>('POST', `/sessions/${sid}/tools/migration/save`, { ID: m.id, Name: name, Style: style })) } catch (e) { setErr(msg(e)) }
    setBusy(false)
  }
  const show = async () => {
    if (!saved) return
    try { // a browser on another machine cannot open the folder: it gets the files instead
      await revealPath(saved.up, () => { for (const s of ['up', 'down'] as const) saveBlob(new Blob([m[s].text], { type: 'application/sql' }), base(saved[s])); notify('Downloaded both files') })
    } catch (e) { setErr(msg(e)) }
  }
  if (saved) return (
    <Dialog title="Migration saved" onClose={onClose}>
      <p className={INTRO}>Both files are on the machine that runs manydb. Nothing was sent to the database.</p>
      <pre className="wrap-anywhere">{saved.up + '\n' + saved.down}</pre>
      {err && <div className="text-del mt-2" role="alert">{err}</div>}
      <div className={ACTIONS}><button onClick={show}>Show in folder</button><button className="btn-primary" autoFocus onClick={onClose}>Close</button></div>
    </Dialog>
  )
  const s = m[tab]
  return (
    <Dialog title="Migration files" wide onClose={onClose}>
      <div className="seg mb-2" role="tablist" aria-label="Script">
        {(['up', 'down'] as const).map((k) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{k === 'up' ? 'Up script' : 'Down script'}</button>)}
      </div>
      <div className="mb-2 text-small" role="status">{s.summary ? <>Marked statements: <span className="text-edit">{s.summary}</span></> : <span className="text-ink-2">No statement in this script is marked.</span>}</div>
      <pre className="wrap-anywhere" aria-label={tab === 'up' ? 'Up script' : 'Down script'} tabIndex={0}>{s.text.split('\n').map((l, i) => <span key={i} className={TONE[markTone(l)]}><Sql sid={sid} text={l + '\n'} /></span>)}</pre>
      <div className={ROW}><label className={LABEL} htmlFor="mig-name">Name</label><input id="mig-name" className="flex-1 min-w-0" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) save() }} /></div>
      <div className={ROW}><label className={LABEL}>Numbering</label><Select className={FIELD} look="choice" aria-label="Numbering" value={style} onChange={setStyle} options={[{ value: 'numbered', label: 'Number (000001)' }, { value: 'timestamp', label: 'Date and time (UTC)' }]} /></div>
      <div className={ROW}><span className={LABEL}>Folder</span><span className="flex-1 min-w-0 font-mono text-small wrap-anywhere" title="Set general.migrations_dir in config.toml to change it">{m.folder}</span></div>
      <div className={HINT}>The number continues after the last file in the folder. A file that is there is never replaced.</div>
      {err && <div className="text-del mt-2 whitespace-pre-wrap" role="alert">{err}</div>}
      <div className={ACTIONS}><button onClick={onBack}>Back</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save files'}</button></div>
    </Dialog>
  )
}
