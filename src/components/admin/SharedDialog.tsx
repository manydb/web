// Sharing with a team: publish a saved query, notebook or metrics board into a shared folder ([queries] shared_dirs),
// and pull and push a shared folder that is a git checkout. Nothing is fetched or sent before a button is pressed.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from '../../utils/api'
import { FIELD, LABEL } from '../tools/form'
import { Dialog, confirm } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { ACTIONS, ROW, msg } from '../shell/ui'

export type SharedFolder = { path: string; name: string; git: boolean; branch: string; remote: string; files: { path: string; new: boolean }[]; commits: string[]; behind: number; stop: string; summary: string }
type Preview = SharedFolder & { diff: string; message: string; token: string }
// what is published: a saved query by its path, a board by its name, or a notebook by its text
export type Publishing = { title: string; name: string; folder?: string; query?: string; board?: string; text?: string }

const useFolders = () => useQuery({ queryKey: ['shared'], queryFn: () => api<SharedFolder[]>('GET', '/shared'), gcTime: 0, staleTime: 0 })
// the last part of the path names a folder; two that end alike show the whole path
const label = (f: SharedFolder, all: SharedFolder[]) => (all.some((o) => o !== f && o.name === f.name) ? f.path : f.name)
const NONE = <div className="text-ink-2">No shared folders yet. Add one to config.toml and restart manydb:<pre className="!mt-2">{'[queries]\nshared_dirs = ["~/team/sql"]   # a folder your team shares, for example a git checkout'}</pre></div>

export function PublishDialog({ what, notify, onClose }: { what: Publishing; notify: (m: string) => void; onClose: () => void }) {
  const q = useFolders(), qc = useQueryClient()
  const [to, setTo] = useState(''), [name, setName] = useState(what.name), [folder, setFolder] = useState(what.folder ?? ''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const dest = q.data?.find((f) => f.path === to) ?? q.data?.[0]
  const publish = async () => {
    if (!dest || busy) return
    setBusy(true); setErr('')
    const body = { path: dest.path, name: name.trim(), folder: what.board ? '' : folder, query: what.query, board: what.board, text: what.text }
    try {
      try { await api('POST', '/shared/publish', body) } catch (e) {
        if (!(e instanceof ApiError && e.status === 409 && e.body.exists)) throw e
        if (!(await confirm(`${dest.name} already has ${body.name}. Replace it for everyone?`, undefined, 'Replace'))) return setBusy(false)
        await api('POST', '/shared/publish', { ...body, overwrite: true })
      }
      qc.invalidateQueries({ queryKey: ['queries'] }); qc.invalidateQueries({ queryKey: ['boards'] })
      notify(`Published ${body.name} in ${dest.name}${dest.git ? '; open Shared folders to push it' : ''}`)
      onClose()
    } catch (e) { setErr(msg(e)); setBusy(false) }
  }
  return (
    <Dialog title={what.title} onClose={onClose}>
      {q.error && <div className="text-del" role="alert">{q.error.message}</div>}
      {q.data?.length === 0 && NONE}
      {dest && <form onSubmit={(e) => { e.preventDefault(); publish() }}>
        <div className={ROW}><label className={LABEL}>Shared folder</label><Select className={FIELD} aria-label="Shared folder" value={dest.path} onChange={setTo} options={q.data!.map((f) => ({ value: f.path, label: label(f, q.data!) }))} /></div>
        <div className={ROW}><label className={LABEL} htmlFor="pub-name">Name</label><input id="pub-name" className={FIELD} value={name} onChange={(e) => setName(e.target.value)} /></div>
        {!what.board && <div className={ROW}><label className={LABEL} htmlFor="pub-folder">Folder in it</label><input id="pub-folder" className={FIELD} placeholder="empty: the top level" value={folder} onChange={(e) => setFolder(e.target.value)} /></div>}
        {err && <div className="text-del" role="alert">{err}</div>}
        <div className={ACTIONS}><button type="button" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || !name.trim()}>{busy ? 'Publishing…' : 'Publish'}</button></div>
      </form>}
    </Dialog>
  )
}

export function SharedDialog({ notify, onClose }: { notify: (m: string) => void; onClose: () => void }) {
  const q = useFolders(), qc = useQueryClient()
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [look, setLook] = useState<Preview | null>(null), [message, setMessage] = useState('')
  const act = async (what: string, f: () => Promise<void>) => {
    setBusy(what); setErr('')
    try { await f() } catch (e) { setErr(msg(e)) }
    setBusy(''); q.refetch()
  }
  const pull = (f: SharedFolder) => act('pull ' + f.path, async () => {
    const { changed } = await api<{ changed: string[] }>('POST', '/shared/pull', { path: f.path })
    qc.invalidateQueries({ queryKey: ['queries'] }); qc.invalidateQueries({ queryKey: ['boards'] })
    notify(changed.length ? `Pulled ${f.name}: ${changed.length} file${changed.length === 1 ? '' : 's'} changed` : `${f.name} is up to date`)
  })
  const preview = (f: SharedFolder) => act('push ' + f.path, async () => { const p = await api<Preview>('POST', '/shared/preview', { path: f.path }); setLook(p); setMessage(p.message) })
  const push = () => act('send', async () => {
    try { notify((await api<{ message: string }>('POST', '/shared/push', { path: look!.path, message, token: look!.token })).message) } finally { setLook(null) } // after a failure the folder may have changed: look again
  })
  return (
    <Dialog title={look ? `Push ${look.name}?` : 'Shared folders'} onClose={onClose}>
      {q.error && <div className="text-del" role="alert">{q.error.message}</div>}
      {err && <div className="text-del mb-2 whitespace-pre-wrap [overflow-wrap:anywhere]" role="alert">{err}</div>}
      {q.data?.length === 0 && NONE}
      {!look && q.data?.map((f) => (
        <div key={f.path} className="flex items-start gap-3 py-2.5 border-b border-hair last-of-type:border-b-0" data-shared={f.name}>
          <div className="flex-1 min-w-0 [overflow-wrap:anywhere]"><b className="font-medium">{f.name}</b><div className="font-mono text-small text-ink-2">{f.path}</div><div className={`text-small ${f.stop ? 'text-del' : 'text-ink-2'}`}>{f.summary}</div></div>
          {f.git && <><button disabled={!!busy} onClick={() => pull(f)}>{busy === 'pull ' + f.path ? 'Pulling…' : 'Pull'}</button><button disabled={!!busy} onClick={() => preview(f)}>{busy === 'push ' + f.path ? 'Looking…' : 'Push…'}</button></>}
        </div>
      ))}
      {look && <form onSubmit={(e) => { e.preventDefault(); if (!busy) push() }}>
        <div className="text-ink-2 mb-2 [overflow-wrap:anywhere]">To <span className="font-mono text-small text-ink">{look.remote}</span></div>
        {look.files.length > 0 && <div className="mb-3">Files to commit:<ul className="m-0 mt-1 pl-5 font-mono text-small">{look.files.map((c) => <li key={c.path}>{c.path} <span className="font-sans text-ink-2">{c.new ? 'new' : 'changed'}</span></li>)}</ul></div>}
        {look.commits.length > 0 && <div className="mb-3">Commits that were not pushed yet:<ul className="m-0 mt-1 pl-5 text-small">{look.commits.map((c, k) => <li key={k}>{c}</li>)}</ul></div>}
        {look.diff && <pre className="overscroll-contain wrap-anywhere" aria-label="What will be committed" tabIndex={0}>{look.diff}</pre>}
        {look.files.length > 0 && <div className={ROW}><label className={LABEL} htmlFor="push-message">Message</label><input id="push-message" className={`${FIELD} font-sans text-body`} value={message} onChange={(e) => setMessage(e.target.value)} /></div>}
        <div className={ACTIONS}><button type="button" onClick={() => setLook(null)}>Back</button><button className="btn-primary" disabled={!!busy || (look.files.length > 0 && !message.trim())}>{busy ? 'Pushing…' : look.files.length ? 'Commit and push' : 'Push'}</button></div>
      </form>}
    </Dialog>
  )
}
