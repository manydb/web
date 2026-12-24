import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, api, type Gate, type Plan, type SessionInfo } from '../../utils/api'
import { openInWindow } from '../../utils/binary'
import { enterSubmits } from '../../utils/forms'
import { raiseModal } from '../../utils/keys'
import { askMatch, askSecret, enterAnswers, isDanger, setPromptHost, typedOk, type PromptReq } from '../../utils/prompts'
import { onPlace } from '../../utils/showing'
import { visible } from '../../utils/visible'
import { sqlParts } from '../../utils/bidi'
import { Sql } from './Sql'
import { layersOpen, useReturnFocus } from './Layer'
import { Icon } from './Icon'
import { ACTIONS } from './ui'
import { mayHaveSaved, saveFailed } from '../../utils/failure'
import { useHeldPlan } from '../../hooks/useHeldPlan'
import { WAITING, useSend } from '../../hooks/useSend'

export { ask, askMatch, askSecret, choose, confirm } from '../../utils/prompts'

// openSession opens a saved connection. A password = "ask" connection answers 422 passwordRequired: the password is asked for here and the call retried.
// still: whether the user still waits for it (utils/going.ts). When not, no password is asked for in the middle of something else: it throws notWanted.
export const notWanted = new Error('Cancelled')
export const closeSession = (sid: string) => { api('DELETE', `/sessions/${sid}`).catch(() => {}) } // one that opened too late, or in vain
export async function openSession(name: string, still: () => boolean = () => true): Promise<SessionInfo> {
  const open = (body: Record<string, string>) => api<SessionInfo>('POST', '/sessions', body)
  try { return await open({ Name: name }) } catch (e) {
    if (!(e instanceof ApiError && e.status === 422 && e.body.passwordRequired)) throw e
    if (!still()) throw notWanted
    const pw = await askSecret(`Password for ${name}`)
    if (pw === null) throw new Error('Cancelled')
    return open({ Name: name, Password: pw })
  }
}

// openAgain opens a second session in the place of was, on the same database and schema: a connection opens on its default
// database, where the tabs and their unsent changes would belong to other tables of the same names. It fails rather than land there.
export async function openAgain(was: SessionInfo, still: () => boolean): Promise<SessionInfo> {
  let at = await openSession(was.name, still)
  try {
    if (at.place !== was.place && !at.host) return at // another file or account has other databases; the caller asks before it goes there
    if (at.database !== was.database) at = await api<SessionInfo>('POST', `/sessions/${at.id}/database`, { Name: was.database })
    if (at.database !== was.database) throw new Error(`the connection opened on ${at.database || 'another database'}, not on ${was.database}`)
    if (was.schema && at.schema !== was.schema && was.caps.Schemas) at = await api<SessionInfo>('POST', `/sessions/${at.id}/schema`, { Name: was.schema })
    return at
  } catch (e) {
    api('DELETE', `/sessions/${at.id}`).catch(() => {})
    throw e
  }
}

// focusInto gives the focus to what took the place of a control that had it and went away (Try again), unless the part took it itself or the user moved on.
export function focusInto(box: HTMLElement | null) {
  const at = document.activeElement
  if (!box || (at && at !== document.body)) return
  const first = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].find((x) => x.getClientRects().length && x.role !== 'separator') // not the edge that sizes the part
  if (first) return first.focus()
  const el = box.firstElementChild // nothing in it takes the focus: the part itself does, with no ring, as it is not a control
  if (el instanceof HTMLElement) { el.tabIndex = -1; el.style.outline = 'none'; el.focus() }
}

export const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

const stack: object[] = [] // the open dialogs, the top-most last: Escape closes only that one

// wide: 960px for tables and side-by-side panes; 'mid' is 800px, for a form with a list of its sections beside it; otherwise 680px
// onOutside: what a click beside the dialog does, where that is not the same as closing it
// unasked: it opened by itself, so the first focus is on the dialog and not on a control, where the next Space or Enter would press it
export function Dialog({ title, children, onClose, onOutside = onClose, wide, unasked }: { title: string; children: ReactNode; onClose: () => void; onOutside?: () => void; wide?: boolean | 'mid'; unasked?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose); close.current = onClose
  useReturnFocus()
  // focus moves into the dialog (unless a field took it with autoFocus), Tab stays inside it, and closing returns focus to where it was
  useEffect(() => {
    const el = box.current
    if (el && !el.contains(document.activeElement)) ((!unasked && el.querySelector<HTMLElement>(FOCUSABLE)) || el).focus()
    const me = {}
    stack.push(me)
    const lower = raiseModal(el)
    // Escape is heard on the window, not on the box: when Save disables the focused button the focus falls to <body>, where the box hears nothing.
    // An open menu (Layer) takes Escape first; a field that used it (preventDefault) keeps it.
    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me || e.defaultPrevented || layersOpen()) return
      if (e.key === 'Escape') { e.preventDefault(); close.current() }
      else if (e.key === 'Tab' && el && !el.contains(document.activeElement)) { e.preventDefault(); (el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus() }
    }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); stack.splice(stack.indexOf(me), 1); lower() }
  }, [])
  useEffect(() => { // the focused control went away or was disabled (Save while saving): keep the focus inside the dialog
    // looked at a moment later: between one field's blur and the next one's focus nothing has the focus either, and a render just
    // then (an onBlur that sets state) must not pull it to the dialog itself, away from the field Tab was going to
    const t = setTimeout(() => { const el = box.current, a = document.activeElement; if (el?.isConnected && (!a || a === document.body)) el.focus() })
    return () => clearTimeout(t)
  })
  // closed on the click, not the press: the release must not land on whatever the dialog covered (F-02); a press inside dragged out does not count
  const downOut = useRef(false)
  const trap = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || (e.target as Element).closest('[role=dialog]') !== e.currentTarget) return // a dialog nested in this one traps its own Tab
    const l = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length && x.closest('[role=dialog]') === e.currentTarget)
    if (!l.length) return
    const first = l[0], last = l[l.length - 1], at = document.activeElement
    if (e.shiftKey && (at === first || at === e.currentTarget)) { e.preventDefault(); last.focus() } else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus() }
  }
  return (
    <div className="fixed inset-0 bg-backdrop flex items-center justify-center z-50 motion-safe:animate-fade max-[760px]:items-stretch" onMouseDown={(e) => { downOut.current = e.target === e.currentTarget }} onClick={(e) => { if (downOut.current && e.target === e.currentTarget) onOutside(); downOut.current = false }}>
      <div className={`popover rounded-xl motion-safe:animate-rise flex flex-col focus:outline-none font-sans [font-stretch:normal] [font-variant-numeric:normal] text-body font-normal text-ink text-left whitespace-normal ${wide === 'mid' ? 'w-[min(800px,94vw)]' : wide ? 'w-[min(960px,94vw)]' : 'w-[min(680px,94vw)]'} max-h-[88vh] overflow-hidden overscroll-contain max-[760px]:w-full max-[760px]:max-h-none max-[760px]:h-full max-[760px]:rounded-none max-[760px]:border-0 [&_input]:bg-canvas [&_select]:bg-canvas [&_pre]:m-0 [&_pre]:bg-canvas [&_pre]:border [&_pre]:border-rule [&_pre]:rounded-md [&_pre]:px-3 [&_pre]:py-[10px] [&_pre]:max-h-[40vh] [&_pre]:overflow-auto [&_pre]:text-small [&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere`} role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1} onKeyDown={trap}>
        {/* the title and the close button stay put; only the body scrolls, so a long form never loses its way out */}
        <div className="flex-none flex items-start gap-3 pl-[18px] pr-3 pt-[14px] pb-[10px] max-[760px]:pl-4">
          <h2 className="flex-1 min-w-0 m-0 pt-0.5 text-title leading-snug [overflow-wrap:anywhere]">{visible(title)}</h2>
          <button className="btn-ghost btn-icon" onClick={onClose} aria-label="Close" title="Close (Esc)"><Icon n="x" /></button>
        </div>
        {/* data-dialog-body: what scrolls. A form with a section list (the connection form) listens to it */}
        <div data-dialog-body className="flex-auto min-h-0 overflow-auto overscroll-contain scroll-pb-16 px-[18px] pb-[18px] pt-[2px] max-[760px]:px-4">
          {children}
        </div>
      </div>
    </div>
  )
}

// Prompts renders the pending ask / confirm (utils/prompts.ts); it is mounted once at the root.
export function Prompts() {
  const [req, setReq] = useState<PromptReq | null>(null)
  const [val, setVal] = useState('')
  useEffect(() => { setPromptHost((r) => { setReq(r); setVal(r?.init ?? '') }); return () => setPromptHost(null) }, [])
  if (!req) return null
  const done = (v: string | null | boolean) => { setReq(null); req.resolve(v) }
  const cancel = () => done(req.kind === 'prompt' ? null : false)
  const ok = () => { if (req.kind === 'prompt' && !typedOk(val, req.match)) return; done(req.kind === 'prompt' ? val : true) }
  const danger = req.kind === 'confirm' && isDanger(req.ok) // red dialog: Cancel has the focus, so a reflexive Enter cancels
  return (
    <Dialog title={req.title} onClose={cancel}>
      {req.text && <pre className="m-0 mb-2 max-h-[40vh] overflow-auto whitespace-pre-wrap wrap-anywhere text-small"><Sql text={req.text} /></pre>}
      {req.kind === 'prompt' && <input autoFocus aria-label={req.title} className="w-full" type={req.secret ? 'password' : 'text'} autoComplete="off" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (enterAnswers('prompt', val, req.match)) ok() } }} />}
      <div className={ACTIONS}>
        <button autoFocus={danger} onClick={cancel}>{req.no ?? 'Cancel'}</button>
        {req.alt && <button onClick={() => done('alt')}>{req.alt}</button>}
        <button className="btn-primary" autoFocus={req.kind === 'confirm' && !danger} disabled={req.kind === 'prompt' && !typedOk(val, req.match)} onClick={ok}>{req.ok ?? (req.kind === 'prompt' ? 'OK' : 'Continue')}</button>
      </div>
    </Dialog>
  )
}

// onEnter: Enter in the password box presses the dialog's own button
export function GateFields({ gate, label, what = 'the statements', password, setPassword, onEnter }: { gate: Gate; label: string; what?: string; password: string; setPassword: (s: string) => void; onEnter: () => void }) {
  if (!gate.confirm && !gate.password) return null
  return (
    <div className="mt-2.5">
      <div className="text-ink-2"><span className="chip mr-1.5">{label}</span>{gate.password ? 'enter the database password to continue' : `check ${what} above, then continue`}</div>
      {gate.password && (
        <input type="password" autoFocus placeholder="database password" aria-label="Database password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (password) enterSubmits(e, onEnter) }} className="mt-1.5 w-full" />
      )}
    </div>
  )
}

// On names the connection, database and schema that a dialog's action goes to
export function On({ sid, text }: { sid: string; text?: string }) {
  const t = text ?? onPlace(sid)
  return t ? <div className="mb-2 text-ink-2 wrap-anywhere"><Sql text={t} /></div> : null
}

// PlanDialog previews statements the server planned and applies them. The server re-checks the
// safe-mode gate on apply, so a wrong password or missing confirmation comes back as a 409 here.
// Until that answer is there the dialog stays: closing it would look like a cancel, and only Cancel (useSend) stops the change.
// before is a last question: nothing is sent unless it answers true. It is asked once, also when the password was wrong and Send is pressed
// again; what its yes agreed to lose goes in onApplied, because the server may still refuse.
// staged: the plan is made of changes that the page still holds.
export function PlanDialog({ sid, plan, staged, onClose, before, onApplied, onFailed }: { staged?: boolean; sid: string; plan: Plan; onClose: () => void; before?: () => Promise<boolean>; onApplied: () => void; onFailed?: (e: unknown) => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState(''), [spent, setSpent] = useState(false) // spent: the server does not take it a second time
  const { send: apply, stop, sending } = useSend(sid, setErr), busy = !!sending
  const sent = useHeldPlan(sid, plan.planId)
  const sql = plan.statements.map((s) => s.display).join('\n')
  const agreed = useRef(false)
  const send = async () => {
    setErr('')
    if (plan.ask) { // the terminal asks the same (confirmBulk)
      const n = String(plan.statements.length)
      if (await askMatch(`Send ${n} statement${n === '1' ? '' : 's'}? ${plan.ask} Type ${n} to confirm`, n, onPlace(sid, plan.schema)) === null) return
    }
    if (before && !agreed.current && !(await before())) return
    agreed.current = true
    try { await apply(plan.planId, password) } catch (e) { setErr(saveFailed(e, plan.statements, !staged)); setSpent(mayHaveSaved(e)); onFailed?.(e); return }
    sent()
    onApplied()
  }
  return (
    <Dialog title={`Send ${plan.statements.length} statement${plan.statements.length === 1 ? '' : 's'}?`} onClose={() => !busy && onClose()}>
      <On sid={sid} text={onPlace(sid, plan.schema)} />
      {!!plan.warnings?.length && <ul className="m-0 mb-2.5 pl-4 text-ink-2" aria-label="Warnings">{plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      <pre><Sql sid={sid} text={sql} /></pre>
      {!plan.transactions && <div className="text-ink-2">This database applies statements one at a time. If one fails, the ones before it stay applied.</div>}
      <GateFields gate={plan.gate} label={plan.levelLabel} password={password} setPassword={setPassword} onEnter={() => { if (!busy && !spent) send() }} />
      {err && <div className="text-del mt-2 whitespace-pre-wrap wrap-anywhere" role="alert">{err}</div>}
      <div role="status">{sending?.slow && <div className="text-ink-2 mt-2">{WAITING}</div>}</div>
      <div className={ACTIONS}>
        <button className="btn-ghost mr-auto" onClick={() => openInWindow('SQL preview', sqlParts(visible(sql)))} title="Open the SQL preview in its own window">Open in window</button>
        <button disabled={sending?.stopping} onClick={busy ? stop : onClose}>{sending?.stopping ? 'Cancelling…' : 'Cancel'}</button>
        <button className="btn-primary" disabled={busy || spent || (plan.gate.password && !password)} onClick={send}>{busy ? 'Sending…' : 'Send changes'}</button>
      </div>
    </Dialog>
  )
}
