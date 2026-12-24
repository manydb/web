// Process list: running sessions of the server, with kill.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError, api, saveBlob, type Gate, type Meta, type SessionInfo } from '../../utils/api'
import { copyText, formatRows, type CopyFormat } from '../../utils/copy'
import { filterMenu, whyNot, type MenuItem } from '../../utils/menus'
import { onPlace } from '../../utils/showing'
import { killNotes, sortProcs, type ProcRow } from '../../utils/processes'
import { CellEditor } from '../grid/CellEditor'
import { FRAME, TABLE } from './form'
import { Dialog, GateFields, confirm } from '../shell/Dialogs'
import { TabMenu } from '../shell/TabMenu'
import { CopyAsDialog } from '../query/CopyAsDialog'
import { ACTIONS, TD, TH, msg } from '../shell/ui'

type Proc = ProcRow

// on a phone a process is a block: its facts side by side, the query on a line of its own, then Kill. The heads stay (they sort, and one
// ticks every row), so this is not the CARDS of ui.ts
const PHONE = 'max-[760px]:block max-[760px]:[&_:is(thead,tbody,tr)]:block max-[760px]:[&_tr]:py-1 max-[760px]:[&_tr]:border-b max-[760px]:[&_tr]:border-rule max-[760px]:[&_tbody_tr:last-child]:border-b-0 max-[760px]:[&_:is(th,td)]:inline-block max-[760px]:[&_:is(th,td)]:border-b-0'

const PROC_MENU: MenuItem[] = [{ label: 'Kill selected', action: 'kill' }, { label: 'Quick look', action: 'quick_look' }, { label: 'Copy as…', action: 'copy_rows_as' }, { label: 'Export…', action: 'export' }, { label: 'Dismiss', action: 'close' }]

export function ProcessDialog({ sid, info, onClose, notify }: { sid: string; info: SessionInfo; onClose: () => void; notify: (m: string) => void }) {
  const q = useQuery({ queryKey: ['procs', sid], queryFn: ({ signal }) => api<{ supported: boolean; processes: Proc[] }>('GET', `/sessions/${sid}/processes`, undefined, signal), gcTime: 0 })
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity }).data
  const menu = filterMenu(meta?.menus?.process_list, {}).length ? filterMenu(meta?.menus?.process_list, {}) : PROC_MENU // the labels come from the shared list (menus.ProcessList)
  const label = (a: string) => menu.find((m) => m.action === a)?.label ?? a
  const [by, setBy] = useState('elapsed'), [desc, setDesc] = useState(true) // sort column; elapsed puts the slowest first
  const [sel, setSel] = useState<Set<string>>(new Set()) // multi-select for Kill selected, Copy as and Export
  const [look, setLook] = useState<string | null>(null) // quick look at a query
  const [copyAs, setCopyAs] = useState(false), [ctx, setCtx] = useState<{ x: number; y: number; id: string } | null>(null)
  const [kill, setKill] = useState<{ list: Proc[]; gate: Gate } | null>(null)
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  // kills the processes, as the list showed them, one after the other; a safe-mode gate stops the loop and asks, the rest follows once confirmed
  const send = async (list: Proc[], confirmed: boolean) => {
    setErr(''); let n = 0
    for (const p of list) {
      try { await api('POST', `/sessions/${sid}/processes/kill`, { ID: p.id, Ends: !!p.ends, Confirmed: confirmed, Password: password }); n++ } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.body.gate) { setKill({ list: list.slice(n), gate: e.body.gate }); if (confirmed) setErr(e.message) } else setErr(msg(e))
        break
      }
    }
    if (n === list.length) { setKill(null); setPassword('') }
    if (n) { notify(n === 1 ? `Killed process ${list[0].id}` : `Killed ${n} processes`); setSel((s) => new Set([...s].filter((x) => !list.slice(0, n).some((p) => p.id === x)))); q.refetch() }
  }
  const procs = sortProcs(q.data?.processes ?? [], by, desc)
  const chosen = sel.size ? procs.filter((p) => sel.has(p.id)) : procs // no selection = every row
  const header = (k: string) => { if (k === by) setDesc(!desc); else { setBy(k); setDesc(k === 'elapsed') } }
  const rowsOf = (l: Proc[]) => l.map((p) => [p.id, p.user, p.db, p.state, String(p.elapsedMs), p.query])
  const COLS = ['id', 'user', 'db', 'state', 'elapsed_ms', 'query'].map((name) => ({ name, type: 'text' }))
  const copyRows = (f: CopyFormat) => { setCopyAs(false); copyText(formatRows(f, COLS, rowsOf(chosen), meta?.config.csv ?? { Delimiter: ',', Quote: '"', LineBreak: '\n', Decimal: '.' }, info.caps.Dialect, 'processes')).then(() => notify(`Copied ${sel.size ? '' : 'all '}${chosen.length} processes as ${f}${sel.size ? '' : ' (none ticked)'}`), (e) => notify(msg(e))) }
  const exportPage = () => saveBlob(new Blob([formatRows('CSV with Header', COLS, rowsOf(chosen), meta?.config.csv ?? { Delimiter: ',', Quote: '"', LineBreak: '\n', Decimal: '.' }, info.caps.Dialect) + '\n'], { type: 'text/csv;charset=utf-8' }), 'processes.csv')
  const askKill = async (ids: string[]) => { const list = procs.filter((p) => ids.includes(p.id)); if (list.length && await confirm(list.length === 1 ? `Kill process ${list[0].id}?` : `Kill ${list.length} processes?`, [onPlace(sid, ''), ...killNotes(list)].filter(Boolean).join('\n'), 'Kill')) send(list, true) }
  const killSelected = () => (sel.size ? askKill([...sel]) : notify('Tick the processes to kill first'))
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const run = (a: string, id?: string) => {
    setCtx(null)
    if (a === 'kill') id && !sel.has(id) ? askKill([id]) : killSelected()
    else if (a === 'quick_look') { const p = procs.find((x) => x.id === (id ?? [...sel][0])); if (p) setLook(p.query); else notify('Click a row first') }
    else if (a === 'copy_rows_as') setCopyAs(true)
    else if (a === 'export') exportPage()
    else if (a === 'close') onClose()
  }
  const HEADS = [['Id', 'id'], ['User', 'user'], ['Database', 'db'], ['State', 'state'], ['Elapsed', 'elapsed']] as const
  return (
    <Dialog title="Process list" onClose={onClose} wide>
      {q.isLoading && <div className="text-ink-2">Loading…</div>}
      {q.error && <div className="text-del">{q.error.message}</div>}
      {q.data && !q.data.supported && <div className="text-ink-2">The process list is not supported by {info.driver}.</div>}
      {q.data?.supported && (q.data.processes.length === 0 ? <div className="text-ink-2">No other processes.</div> : (
        <div className={`${FRAME} max-h-[50vh]`}>
          <table className={`${TABLE} ${PHONE} [&_td]:align-middle`}>
            <thead><tr>
              <th className={`${TH} pl-2.5 max-[760px]:pl-1.5`}><input type="checkbox" aria-label="Select all processes" checked={sel.size === procs.length && procs.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(procs.map((p) => p.id)) : new Set())} /></th>
              {HEADS.map(([h, k]) => <th key={k} className={`${TH} ${k === 'elapsed' ? 'text-right' : ''}`} aria-sort={k === by ? (desc ? 'descending' : 'ascending') : undefined}><button className="btn-ghost p-0" title={`Sort by ${h}`} onClick={() => header(k)}>{h}{k === by ? (desc ? ' ▾' : ' ▴') : ''}</button></th>)}
              <th className={`${TH} max-[760px]:!hidden`}>Query</th><th className={`${TH} max-[760px]:!hidden`} aria-label="Actions" />
            </tr></thead>
            <tbody>{procs.map((p) => (
              <tr key={p.id} className={sel.has(p.id) ? 'bg-tint' : 'hover:bg-hover'} aria-selected={sel.has(p.id)} onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, id: p.id }) }}>
                <td className={`${TD} pl-2.5 max-[760px]:pl-1.5`}><input type="checkbox" aria-label={`Select process ${p.id}`} checked={sel.has(p.id)} onChange={() => toggle(p.id)} /></td>
                <td className={TD}>{p.id}</td><td className={TD}>{p.user}</td><td className={TD}>{p.db}</td><td className={TD}>{p.state}</td>
                <td className={`${TD} whitespace-nowrap text-right`}>{(p.elapsedMs / 1000).toFixed(1)}s</td>
                <td className={`${TD} max-w-[52ch] truncate cursor-pointer max-[760px]:!block max-[760px]:max-w-none`} title="Click for a closer look" onClick={() => setLook(p.query)}>{p.query}</td>
                <td className={`${TD} py-0.5 font-sans max-[760px]:!pl-0`}><button className="btn-ghost btn-danger" aria-label={`Kill process ${p.id}`} onClick={() => askKill([p.id])}>Kill</button></td>
              </tr>))}</tbody>
          </table>
        </div>))}
      {kill && <><GateFields gate={kill.gate} label="Safe mode" what="the process" password={password} setPassword={setPassword} onEnter={() => send(kill.list, true)} />{err && <div className="text-del mt-2" role="alert">{err}</div>}<div className="flex flex-wrap justify-end gap-2 mt-3"><button onClick={() => setKill(null)}>Cancel</button><button className="btn-primary" disabled={kill.gate.password && !password} onClick={() => send(kill.list, true)}>Kill {kill.list.length === 1 ? kill.list[0].id : `${kill.list.length} processes`}</button></div></>}
      {err && !kill && <div className="text-del mt-2" role="alert">{err}</div>}
      {look !== null && <CellEditor col="Query" readOnly value={look} onDone={() => setLook(null)} />}
      {copyAs && <CopyAsDialog onPick={copyRows} onClose={() => setCopyAs(false)} />}
      {ctx && <TabMenu x={ctx.x} y={ctx.y} label="Process" onClose={() => setCtx(null)} items={menu.map((it): [string, () => void, string?] => [it.label, () => run(it.action, ctx.id), whyNot(it)])} />}
      <div className={ACTIONS}>
        <button onClick={() => q.refetch()}>Refresh</button>
        {procs.length > 0 && <>
          <button className="btn-danger" disabled={!sel.size} onClick={killSelected}>{label('kill')}{sel.size ? ` (${sel.size})` : ''}</button>
          <button onClick={() => setCopyAs(true)}>{label('copy_rows_as')}</button><button onClick={exportPage}>{label('export')}</button></>}
        <button className={kill ? '' : 'btn-primary'} onClick={onClose}>{label('close')}</button>
      </div>
    </Dialog>
  )
}
