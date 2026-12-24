// The passcode lock. With [security] passcode set the page asks for it at start, after lock_after_mins without input, and on the `lock` action.
// The page behind is hidden (display: none and inert), not covered, so nothing is readable or focusable; it stays mounted so unsent edits survive.
// Its open menus are in there too (LAYERS), and no key gets to it (keysLocked in utils/keys.ts).
// The server refuses every API call but the lock screen's while locked (passcode.go), so the token in sessionStorage is no way around it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../utils/api'
import { LAYERS, useReturnFocus } from './Layer'
import { MODAL } from '../../utils/keys'

export const LOCK_EVENT = 'manydb:lock'

export function Lock({ on, afterMins, ready = true, children }: { on: boolean; afterMins: number; ready?: boolean; children: ReactNode }) {
  const [locked, setLocked] = useState(on) // locked at start
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()
  const [opened, setOpened] = useState(false) // unlocked once: before that the server refuses everything, so there is no page to keep behind the lock
  const built = useRef(false) // a page that is up stays, hidden, also when the passcode is switched on later: it can hold unsent changes
  if (ready && (!on || opened)) built.current = true
  useEffect(() => { if (on) setLocked(true) }, [on])
  useEffect(() => { if (on && locked) api('POST', '/passcode/lock').catch(() => {}) }, [on, locked]) // lock the API too, not just the page
  useEffect(() => {
    if (!on) return
    const h = () => setLocked(true)
    window.addEventListener(LOCK_EVENT, h)
    return () => window.removeEventListener(LOCK_EVENT, h)
  }, [on])
  // idle timer: all input restarts it, the same that counts in the terminal (update in internal/ui/app.go): a return to the window and a paste
  // from the menu too. After a sleep of the computer the timer can be late: input that comes after the time is over locks, it does not start anew.
  useEffect(() => {
    if (!on || locked || !afterMins) return
    const ms = afterMins * 60_000, lock = () => setLocked(true)
    let last = Date.now(), t = setTimeout(lock, ms)
    const bump = () => { clearTimeout(t); if (Date.now() - last >= ms) return lock(); last = Date.now(); t = setTimeout(lock, ms) }
    const ev = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'paste', 'focus']
    ev.forEach((e) => window.addEventListener(e, bump, { passive: true })) // focus: only the window's own gets here, that of a field does not bubble
    return () => { clearTimeout(t); ev.forEach((e) => window.removeEventListener(e, bump)) }
  }, [on, locked, afterMins])
  useLayoutEffect(() => { // while locked no key reaches the page (keysLocked)
    if (!locked) return
    document.documentElement.dataset.locked = '1'
    window.dispatchEvent(new Event(MODAL)) // a prefix pressed before is forgotten
    input.current?.focus()
    return () => { delete document.documentElement.dataset.locked }
  }, [locked])
  const unlock = async () => {
    setBusy(true); setErr('')
    try { const r = await api<{ ok: boolean }>('POST', '/passcode/check', { passcode: pw }); if (r.ok) { setPw(''); setLocked(false); setOpened(true); qc.invalidateQueries({ predicate: (q) => q.state.status === 'error' }) /* refused while it was locked */ } else setErr('Wrong passcode') } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  if (!ready) return null // meta is not known yet: a passcode may be set, so the workspace does not render (or query) first
  return (
    <>
      {built.current && <div className="h-full" hidden={locked} {...(locked ? { inert: true } : {})}>{children}<div id={LAYERS} /></div>}
      {locked && (
        <form className="max-w-[360px] mx-auto mt-[18vh] px-4 flex flex-col gap-3" role="dialog" aria-modal="true" aria-label="Locked" onSubmit={(e) => { e.preventDefault(); if (pw) unlock() }}>
          <GiveBack />
          <h1 className="m-0 text-display leading-[1.1] tracking-[-.02em] font-semibold">Locked</h1>
          <input ref={input} type="password" autoFocus autoComplete="off" aria-label="Passcode" placeholder="Passcode" value={pw} onChange={(e) => setPw(e.target.value)} />
          {err && <div className="text-del" role="alert">{err}</div>}
          <button className="btn-primary" type="submit" disabled={!pw || busy}>Unlock</button>
        </form>
      )}
    </>
  )
}

// GiveBack: after unlocking the focus is where it was, in the cell editor or the SQL
function GiveBack() { useReturnFocus(); return null }
