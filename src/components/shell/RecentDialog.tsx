// Recent files list.
import { useQuery } from '@tanstack/react-query'
import { api } from '../../utils/api'
import { Dialog } from './Dialogs'
import { localRecent } from '../../utils/files'
import { endClick } from './Layer'
import { ACTIONS } from './ui'

export function RecentDialog({ onPick, onClose }: { onPick: (entry: string) => void; onClose: () => void }) {
  const q = useQuery({ queryKey: ['recent-files'], queryFn: () => api<{ files: string[] }>('GET', '/state/recent-files'), gcTime: 0 })
  // the server's list holds paths (the terminal's); files picked in this browser are only names, kept in this browser
  const files = q.data ? [...new Set([...q.data.files, ...localRecent()])] : []
  return (
    <Dialog title="Open a recent file" onClose={onClose}>
      {q.error && <div className="text-del">{q.error.message}</div>}
      {q.data && !files.length && <div className="text-ink-2">No file was opened yet.</div>}
      <div className="flex flex-col gap-px -mx-2">{files.map((f, i) => <button key={f} autoFocus={i === 0} className="menu-item btn-still block font-mono text-small truncate" title={f} onClick={() => { endClick(); onClose(); onPick(f) }}>{f}</button>)}</div>
      <p className="mt-3 mb-0 text-ink-2 text-small">A browser cannot reopen a file by name: files first opened here ask for the file again.</p>
      <div className={ACTIONS}><button onClick={onClose}>Cancel</button></div>
    </Dialog>
  )
}
