// A part of the app in a script of its own, loaded when it is first drawn. Loaded already (every time but the first), it is
// drawn at once. A load takes a few milliseconds, so it says something only when it takes longer, and a failure is said in
// the place of the part, with the ways on.
import { useEffect, useRef, useState, type ComponentType } from 'react'
import { once } from '../../utils/once'
import { Dialog, FOCUSABLE } from './Dialogs'
import { ACTIONS } from './ui'

export const PATIENCE = 200 // ms before "Loading…" shows: a shorter wait would only flash it

export const Loading = () => <p className="m-0 px-8 py-14 text-ink-2" role="status">Loading…</p>

// part makes the component name (as a message calls it) out of what load answers. dialog: it opens over the page, so its messages do too.
export function part<P extends object>(name: string, load: () => Promise<ComponentType<P>>, dialog = false) {
  const code = once(load)
  function Part(p: P) {
    const [state, setState] = useState<'' | 'slow' | 'failed' | 'here'>('')
    const [tries, setTries] = useState(0)
    useEffect(() => {
      if (code.now()) return setState('here')
      let on = true
      const slow = setTimeout(() => setState('slow'), PATIENCE)
      const end = (s: 'here' | 'failed') => { clearTimeout(slow); if (on) setState(s) }
      code.get().then(() => end('here'), (e) => { console.error(e); end('failed') })
      return () => { on = false; clearTimeout(slow) }
    }, [tries])
    // Try again goes away with the focus it had: what takes its place gets it, unless the part took it itself or the user moved on
    const box = useRef<HTMLDivElement>(null), held = useRef(false)
    useEffect(() => {
      if (!held.current || (state !== 'here' && state !== 'failed')) return
      held.current = false
      const at = document.activeElement
      if (dialog || !box.current || (at && at !== document.body)) return
      const first = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].find((x) => x.getClientRects().length)
      if (first) return first.focus()
      const el = box.current.firstElementChild // nothing in it takes the focus: the part itself does, with no ring, as it is not a control
      if (el instanceof HTMLElement) { el.tabIndex = -1; el.style.outline = 'none'; el.focus() }
    }, [state])
    const C = code.now()
    if (C) return tries && !dialog ? <div ref={box} className="contents"><C {...p} /></div> : <C {...p} />
    if (!state || state === 'here') return null
    const failed = state === 'failed'
    const said = <p className="m-0" role="alert">{name} could not be loaded. Check that manydb is running, then try again. If manydb was updated after this page was opened, reload the page.</p>
    const again = <button className="btn-primary" onClick={() => { held.current = true; setState(''); setTries((n) => n + 1) }}>Try again</button>, reload = <button onClick={() => location.reload()}>Reload the page</button>
    if (dialog) return <Dialog title={failed ? 'Not loaded' : 'Loading…'} onClose={(p as { onClose?: () => void }).onClose ?? (() => {})}>{failed ? <>{said}<div className={ACTIONS}>{reload}{again}</div></> : <Loading />}</Dialog>
    return failed ? <div ref={box} className="px-8 py-14 max-w-[56ch] text-ink-2 text-title leading-normal">{said}<p className="mt-4 mb-0 flex flex-wrap gap-2">{again}{reload}</p></div> : <Loading />
  }
  return Part
}
