import { useEffect, useRef, useState } from 'react'
import { once } from '../../utils/once'

const code = once(() => import('./vimkeys'))
try { if (localStorage.getItem('manydb-vim') === '1') code.get().catch(() => {}) } catch { /* private mode */ } // with the workspace, so the first editor has its keys

// useVim answers the Vim key bindings while they are on, null while they are off or still loading. A failed load calls onFail.
export function useVim(on: boolean, onFail: () => void) {
  const [, loaded] = useState(false)
  const fail = useRef(onFail); fail.current = onFail
  useEffect(() => {
    if (!on) return
    let here = true
    code.get().then(() => { if (here) loaded(true) }, () => { if (here) fail.current() })
    return () => { here = false }
  }, [on])
  return on ? code.now() ?? null : null
}
