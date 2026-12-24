import { useEffect, useRef } from 'react'
import { beacon } from '../../utils/api'

// The server keeps the original values of an editable result for the changes made on it. ids are the results this tab shows: one that
// it no longer shows (reloaded, run again, the tab closed) is given back, or a few reloads of a table with photos hold gigabytes.
export function useHeldResults(sid: string, ids: string[]) {
  const held = useRef<string[]>([])
  const give = (id: string) => beacon(`/sessions/${sid}/results/${id}`)
  useEffect(() => { held.current.filter((id) => !ids.includes(id)).forEach(give); held.current = ids }, [ids.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const gone = () => { held.current.forEach(give); held.current = [] }
    window.addEventListener('pagehide', gone)
    return () => { window.removeEventListener('pagehide', gone); gone() }
  }, [sid]) // eslint-disable-line react-hooks/exhaustive-deps
}
