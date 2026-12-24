import { useEffect, useRef } from 'react'

// useLeaving gives the signal for a request that a dialog starts by a button: it is aborted when the dialog closes, so the server
// stops the work and no answer comes back into a dialog that is gone. (A useQuery hands its own signal to queryFn.)
export function useLeaving(): () => AbortSignal {
  const ac = useRef<AbortController | null>(null)
  useEffect(() => () => { ac.current?.abort(); ac.current = null }, [])
  return () => (ac.current ??= new AbortController()).signal
}
