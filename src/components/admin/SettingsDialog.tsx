// The settings page. A form over GET /settings/schema grouped by section, and a keymap editor that writes [keys].
// The server validates (PUT /settings answers with the message of the first bad value, PUT /settings/keys answers 409 with the conflict).
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, type Meta } from '../../utils/api'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { Icon } from '../shell/Icon'
import { copyText } from '../../utils/copy'
import { ACTIONS, msg } from '../shell/ui'
import { ThemeDialog } from './ThemeDialog'

// The Go struct has no json tags yet, so both spellings are read.
type Field = { Key: string; Type: string; Enum?: string[]; Doc?: string; Value: string; Section: string; ReadOnly?: boolean }
const norm = (f: any): Field => ({ Key: f.Key ?? f.key, Type: f.Type ?? f.type, Enum: f.Enum ?? f.enum, Doc: f.Doc ?? f.doc, Value: String(f.Value ?? f.value ?? ''), Section: f.Section ?? f.section ?? '', ReadOnly: !!(f.readOnly ?? f.ReadOnly) })
const KEYMAP = '\x00keymap'
// the sections run to the dialog's edges, as the button row does, so their hairlines meet: the body's own padding (18px) is taken back
const EDGE = '-mx-[18px] max-[760px]:-mx-4'
// a setting is its key in a fixed left column, the control beside it and the help under the control
const PAIR = 'grid grid-cols-[172px_minmax(0,1fr)] gap-x-4 items-start max-[760px]:grid-cols-1 max-[760px]:gap-y-1'

// keyText / parseKeys: one input per action, keys separated by spaces, "-n" before a key that needs no prefix (the [keys] spelling).
export const keyText = (bs: { Key: string; NoPrefix: boolean }[]) => bs.map((b) => (b.NoPrefix ? '-n ' : '') + b.Key).join(' ')
export function parseKeys(t: string): string[] {
  const out: string[] = [], tok = t.trim().split(/\s+/).filter(Boolean)
  for (let i = 0; i < tok.length; i++) out.push(tok[i] === '-n' && i + 1 < tok.length ? `-n ${tok[++i]}` : tok[i])
  return out
}

export function SettingsDialog({ onClose, notify }: { onClose: () => void; notify: (m: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['settings-schema'], queryFn: () => api<{ fields: any[]; path?: string }>('GET', '/settings/schema'), gcTime: 0 })
  const meta = qc.getQueryData<Meta>(['meta'])
  const fields = useMemo(() => (q.data?.fields ?? []).map(norm), [q.data])
  const sections = useMemo(() => [...new Set(fields.map((f) => f.Section))], [fields])
  const [sec, setSec] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [err, setErr] = useState<{ key?: string; text: string } | null>(null)
  const [restart, setRestart] = useState<string[]>([]) // the saved settings that wait for a restart
  const [busy, setBusy] = useState(false)
  const cur = sec || sections[0] || ''
  const val = (f: Field) => edits[f.Key] ?? f.Value
  const changed = fields.filter((f) => !f.ReadOnly && edits[f.Key] !== undefined && edits[f.Key] !== f.Value)
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      const r = await api<{ restartKeys?: string[]; warning?: string }>('PUT', '/settings', { values: Object.fromEntries(changed.map((f) => [f.Key, edits[f.Key]])) })
      setEdits((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== edits[k]))) // what was typed meanwhile is still to be saved
      await q.refetch(); qc.invalidateQueries({ queryKey: ['meta'] })
      // most settings apply at once; the server names those it reads only when it starts
      const wait = r?.restartKeys ?? []
      if (wait.length) setRestart((l) => [...new Set([...l, ...wait])]); else notify('Settings saved')
      if (r?.warning) notify(r.warning)
    } catch (e) {
      const text = msg(e), body = e instanceof ApiError ? e.body : {}
      const key = body?.field ?? body?.key ?? fields.map((f) => f.Key).filter((k) => text.includes(k)).sort((a, b) => b.length - a.length)[0]
      setErr({ key, text })
      const f = fields.find((x) => x.Key === key); if (f) setSec(f.Section)
    } finally { setBusy(false) }
  }
  return (
    <Dialog title="Settings" onClose={onClose} wide="mid">
      {q.isLoading && <div className="pb-4 text-ink-2">Loading…</div>}
      {q.error && <div className="pb-4 text-del" role="alert">{q.error.message}</div>}
      {/* on a phone the dialog is the window: 105px are its title bar and its button row */}
      {q.data && <div className={`${EDGE} grid grid-cols-[168px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] h-[min(600px,calc(88vh-120px))] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[auto_minmax(0,1fr)] max-[760px]:h-[calc(100dvh-105px)]`}>
        <nav className="flex flex-col gap-px pt-1 pb-3 pl-2.5 pr-2 border-r border-rule font-mono text-small overflow-y-auto overscroll-contain min-h-0 max-[760px]:flex-row max-[760px]:flex-wrap max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:overflow-visible" aria-label="Settings sections">
          {[...sections, KEYMAP].map((s) => <button key={s} className={`menu-item flex-none max-[760px]:w-auto ${s === (cur === '' ? KEYMAP : cur) ? 'bg-tint hover:bg-tint! text-ink' : 'text-ink-2'}`} aria-current={s === cur || undefined} onClick={() => setSec(s)}>{s === KEYMAP ? 'keymap' : s || 'general'}</button>)}
        </nav>
        <div className="min-w-0 min-h-0 overflow-y-auto overscroll-contain px-5 pt-1.5 pb-[18px] max-[760px]:px-4">
          {cur === KEYMAP ? <KeymapEditor meta={meta} notify={notify} /> : <>
            {restart.length > 0 && <p className="mt-0 text-edit" role="status">Saved. Restart manydb for {restart.length === 1 ? 'this' : 'these'} to apply: <span className="font-mono text-small wrap-anywhere">{restart.join(', ')}</span></p>}
            {err && <p className="mt-0 text-del" role="alert">{err.text}</p>}
            <div className="flex flex-col gap-3.5">
              {fields.filter((f) => f.Section === cur).map((f) => (
                <FieldRow key={f.Key} f={f} value={val(f)} bad={err?.key === f.Key ? err.text : ''} onChange={(v) => { setEdits((now) => ({ ...now, [f.Key]: v })); if (err?.key === f.Key) setErr(null) }} />
              ))}
            </div>
          </>}
        </div>
      </div>}
      <div className={`${ACTIONS} mt-0!`}>
        {q.data?.path && <button className="btn-ghost" onClick={() => copyText(q.data!.path!).then(() => notify('Path copied'), (e) => notify(msg(e)))} title={q.data.path}>Copy config path</button>}
        <span className="flex-1" />
        <button onClick={onClose}>Close</button>
        {cur !== KEYMAP && <button className="btn-primary" disabled={!changed.length || busy} onClick={save}>{busy ? 'Saving…' : `Save${changed.length ? ` ${changed.length}` : ''}`}</button>}
      </div>
    </Dialog>
  )
}

function FieldRow({ f, value, bad, onChange }: { f: Field; value: string; bad: string; onChange: (v: string) => void }) {
  const id = 'set-' + f.Key
  const [browse, setBrowse] = useState(false)
  return (
    <div className={PAIR}>
      <label htmlFor={id} className="font-mono text-small pt-[5px] wrap-anywhere">{f.Key.split('.').slice(1).join('.') || f.Key}</label>
      <div className="min-w-0">
        <div className="flex items-center min-h-7">{f.ReadOnly ? <input id={id} className="w-full text-ink-2" type="text" value={value} readOnly aria-readonly title="Set in the config file; the web UI does not write paths or the audit log settings" />
          : f.Type === 'bool' ? <input id={id} type="checkbox" checked={value === 'true'} onChange={(e) => onChange(e.target.checked ? 'true' : 'false')} aria-invalid={!!bad} />
          : f.Key === 'theme.name' ? <button id={id} type="button" className="w-full flex items-center justify-between gap-2 px-2 bg-canvas border-rule-2 font-normal hover:border-ink-3" aria-haspopup="dialog" onClick={() => setBrowse(true)}><span className="truncate font-mono text-small">{value}</span><span className="text-small text-ink-2">Browse…</span></button>
          // mono, as the keys are: these are the words the config file holds, not labels
          : f.Type === 'enum' ? <Select id={id} look="data" className="w-full" aria-label={f.Key} value={value} onChange={onChange} options={f.Enum ?? []} />
            : <input id={id} className="w-full" type={f.Type === 'int' ? 'number' : 'text'} value={value} placeholder={f.Type === 'list' ? 'comma separated' : undefined} aria-invalid={!!bad} aria-describedby={bad ? id + '-e' : undefined} onChange={(e) => onChange(e.target.value)} />}</div>
        {bad && <div id={id + '-e'} className="text-del text-small mt-1">{bad}</div>}
        {f.Doc && <div className="text-ink-2 text-small mt-1">{f.Doc}</div>}
        {browse && <ThemeDialog names={f.Enum ?? []} value={value} onPick={onChange} onClose={() => setBrowse(false)} />}
      </div>
    </div>
  )
}

// Each action with its keys; Enter or Save writes [keys] for that action and a conflict (409) is shown beside it.
function KeymapEditor({ meta, notify }: { meta?: Meta; notify: (m: string) => void }) {
  const qc = useQueryClient()
  const bs = meta?.keymap.bindings ?? []
  const actions = useMemo(() => [...new Set(bs.map((b) => b.Action))], [bs])
  const [q, setQ] = useState(''), [edits, setEdits] = useState<Record<string, string>>({}), [errs, setErrs] = useState<Record<string, string>>({})
  const keysOf = (a: string) => keyText(bs.filter((b) => b.Action === a))
  const t = q.trim().toLowerCase()
  const shown = actions.filter((a) => !t || a.includes(t.replace(/\s+/g, '_')) || (bs.find((b) => b.Action === a)?.Desc ?? '').toLowerCase().includes(t))
  const save = async (a: string) => {
    const keys = parseKeys(edits[a] ?? keysOf(a))
    if (!keys.length) return setErrs({ ...errs, [a]: 'Give the action at least one key.' })
    try {
      const r = await api<{ warning?: string } | undefined>('PUT', '/settings/keys', { keys: { [a]: keys } })
      setEdits(({ [a]: _, ...rest }) => rest); setErrs(({ [a]: _, ...rest }) => rest)
      await qc.invalidateQueries({ queryKey: ['meta'] }); notify(r?.warning ? `Key saved. ${r.warning}` : 'Key saved')
    } catch (e) { setErrs((cur) => ({ ...cur, [a]: msg(e) })) } // 409: the conflict message from keymap.Build
  }
  return (
    <div>
      <p className="mt-0 mb-2.5 text-ink-2 text-small leading-relaxed">Keys use the config spelling: <kbd>alt+q</kbd>, <kbd>ctrl+d</kbd>, <kbd>P</kbd>; put <kbd>-n</kbd> before a key that needs no prefix. A key already taken is refused.</p>
      <div className="sticky -top-1.5 z-[1] -mt-1.5 mb-1.5 py-1.5 bg-panel"><label className="flex items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" aria-label="Search the actions" placeholder="Search by action or description…" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
      <div className="flex flex-col gap-3.5">
        {shown.map((a) => (
          <div key={a} className={PAIR}>
            <span className="font-mono text-small pt-[5px] wrap-anywhere">{a}</span>
            <div className="min-w-0"><div className="flex items-center gap-2">
              <input className="flex-1 min-w-0" aria-label={`Keys for ${a}`} value={edits[a] ?? keysOf(a)} onChange={(e) => setEdits({ ...edits, [a]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') save(a) }} />
              <button disabled={edits[a] === undefined || edits[a] === keysOf(a)} onClick={() => save(a)}>Save</button>
            </div>
            {errs[a] && <div className="text-del text-small mt-1" role="alert">{errs[a]}</div>}
            <div className="text-ink-2 text-small mt-1">{bs.find((b) => b.Action === a)?.Desc}</div></div>
          </div>
        ))}
        {!shown.length && <div className="text-ink-2">No action matches.</div>}
      </div>
    </div>
  )
}
