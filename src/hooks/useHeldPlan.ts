import { useEffect, useRef } from 'react'
import { beacon } from '../utils/api'

// The server keeps a previewed change with all its values until it is sent. Closing the dialog gives it back, as the tabs do with
// their results. The call waits for a moment, because StrictMode takes a new component away once and puts it back at once.
// It returns the function that says that the change was sent.
export function useHeldPlan(sid: string, planId: string): () => void {
  const timer = useRef(0), sent = useRef(false)
  useEffect(() => {
    clearTimeout(timer.current)
    const give = () => { if (!sent.current) beacon(`/sessions/${sid}/plans/${planId}`) }
    window.addEventListener('pagehide', give)
    return () => { window.removeEventListener('pagehide', give); timer.current = window.setTimeout(give) }
  }, [sid, planId])
  return () => { sent.current = true }
}
