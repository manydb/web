// Scheduled queries: the [[schedule]] entries of config.toml with their latest outcome. Run now executes one at once,
// Send test sends a test alert to its targets.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../utils/api'
import { FRAME, TABLE } from '../tools/form'
import { Dialog } from '../shell/Dialogs'
import { CARD, CARDS, TH, TD, msg } from '../shell/ui'

export type ScheduleRun = { time: string; value: string; rows: number; alert: boolean; error: string; ms: number }
export type Delivery = { target: string; time: string; test: boolean; error: string; tries: number }
export type ScheduleItem = { name: string; connection: string; query: string; every: string; alert: string; running: boolean; alerting: boolean; since?: string; next?: string; last: ScheduleRun | null; targets?: string[]; deliveries?: Delivery[] }
export type ScheduleList = { configured: boolean; error?: string; leader?: boolean; schedules: ScheduleItem[]; alerts: { name: string; alert: boolean; message: string }[] }

// stateOf is the one-word state the terminal dialog shows for a schedule.
export function stateOf(s: ScheduleItem): 'running' | 'never' | 'error' | 'alert' | 'ok' {
  if (s.running) return 'running'
  if (!s.last) return 'never'
  if (s.last.error) return 'error'
  return s.alerting ? 'alert' : 'ok'
}
const LABEL = { running: '… running', never: '· not run yet', error: '✗ error', alert: '▲ ALERT', ok: '✓ ok' }
// deliveryText is the line the terminal dialog shows for the latest alert sent to a target.
export const deliveryText = (d: Delivery) => {
  const kind = d.test ? 'test alert' : 'alert'
  return d.error ? `✗ ${kind} not delivered to ${d.target}: ${d.error}${d.tries > 1 ? ` (${d.tries} tries)` : ''}` : `✓ ${kind} sent to ${d.target}`
}
const when = (t?: string) => (t && !isNaN(Date.parse(t)) ? new Date(t).toLocaleString() : '—')

export function SchedulesDialog({ connection, onClose }: { connection: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['schedules'], queryFn: () => api<ScheduleList>('GET', '/schedules'), gcTime: 0, refetchInterval: 5000 })
  const [err, setErr] = useState(''), [busy, setBusy] = useState('')
  const run = async (name: string) => {
    setBusy(name); setErr('')
    try { await api('POST', '/schedules/run', { name }) } catch (e) { setErr(msg(e)) }
    setBusy(''); q.refetch()
  }
  const test = async (name: string) => {
    setBusy(name + ' test'); setErr('')
    try { await api('POST', '/schedules/test', { name }) } catch (e) { setErr(msg(e)) } // the outcome of each target is in its row
    setBusy(''); q.refetch()
  }
  const d = q.data
  return (
    <Dialog title="Scheduled queries" onClose={onClose} wide>
      {q.error && <div className="text-del" role="alert">{q.error.message}</div>}
      {d?.error && <div className="text-del" role="alert">The [[schedule]] entries in config.toml are not valid: {d.error}</div>}
      {d && !d.configured && !d.error && (
        <div className="text-ink-2">
          No schedules yet. Add one to config.toml:
          <pre className="!mt-2">{`[[schedule]]\nname = "failed jobs"\nconnection = "${connection}"\nquery = "SELECT count(*) FROM jobs WHERE state = 'failed'"\nevery = "5m"\nalert = "> 0"           # or "rows > 100", "changed"; leave out for no alert\ntargets = ["ops"]       # optional: the [[alert_target]]s it is sent to\nnotify = "..."          # optional shell command, run when the alert starts\n\n[[alert_target]]\nname = "ops"\ntype = "slack"          # or "webhook", "email"\nurl_cmd = "..."         # a command that prints the webhook URL`}</pre>
        </div>
      )}
      {d?.configured && d.leader === false && <div className="text-ink-2 mb-2">Another manydb is running the schedules; this shows what it logged.</div>}
      {err && <div className="text-del mb-2" role="alert">{err}</div>}
      {d?.configured && (
        <div className={`${FRAME} max-h-[60vh]`}>
          <table className={`${TABLE} ${CARDS}`}>
            <thead><tr>{['Schedule', 'State', 'Last run', 'Result', ''].map((h, i) => <th key={i} className={TH}>{h}</th>)}</tr></thead>
            <tbody>{d.schedules.map((s) => {
              const st = stateOf(s)
              return (
                <tr key={s.name} className={CARD} data-schedule={s.name} data-state={st}>
                  <td className={`${TD} min-w-[26ch] max-w-[52ch] max-[760px]:max-w-none`}><b className="font-sans text-body font-medium text-ink">{s.name}</b><div className="font-sans text-ink-2">on {s.connection} every {s.every}{s.alert && `, alert when ${s.alert}`}</div><div className="my-1 whitespace-pre-wrap break-words">{s.query}</div>
                    {!!s.targets?.length && <div className="font-sans text-ink-2">alerts go to {s.targets.join(', ')}</div>}
                    {s.deliveries?.map((x) => <div key={x.target} data-delivery={x.target} title={when(x.time)} className={`font-sans break-words ${x.error ? 'text-del' : 'text-ink-2'}`}>{deliveryText(x)}</div>)}</td>
                  <td className={`${TD} font-sans whitespace-nowrap ${st === 'alert' || st === 'error' ? 'text-del' : ''}`}>{LABEL[st]}{st === 'alert' && s.since && <div className="text-ink-2">since {when(s.since)}</div>}</td>
                  <td className={`${TD} whitespace-nowrap`}>{when(s.last?.time)}</td>
                  <td className={`${TD} min-w-[12ch] max-w-[30ch] max-[760px]:max-w-none break-words`}>{s.last?.error ? <span className="text-del">{s.last.error}</span> : s.last ? `${s.last.rows} row${s.last.rows === 1 ? '' : 's'}${s.last.value !== '' ? `, value ${s.last.value}` : ''}` : ''}</td>
                  <td className={`${TD} font-sans`}><div className="flex flex-col items-start gap-1 max-[760px]:flex-row">
                    <button className="whitespace-nowrap" disabled={!!busy || s.running} onClick={() => run(s.name)}>{busy === s.name ? 'Running…' : 'Run now'}</button>
                    {!!s.targets?.length && <button className="whitespace-nowrap" title="Send a test alert to where this schedule's alerts go" disabled={!!busy} onClick={() => test(s.name)}>{busy === s.name + ' test' ? 'Sending…' : 'Send test'}</button>}
                  </div></td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}
    </Dialog>
  )
}
