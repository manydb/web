// A standalone SQL viewer: .sql files opened without a connection, read only. Reached by Open file on the connection list.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import CodeMirror from '@uiw/react-codemirror'
import { StandardSQL, sql } from '@codemirror/lang-sql'
import { EditorState } from '@codemirror/state'
import { cmTheme } from './cmtheme'
import { sqlBidi } from './bidi'
import { api, type Meta } from '../../utils/api'
import { openRecentFile, openSqlFile } from '../../utils/files'
import { useKeymap } from '../../hooks/useKeymap'
import { RecentDialog } from '../shell/RecentDialog'
import { Icon } from '../shell/Icon'
import { removes } from '../shell/Layer'
import { msg } from '../shell/ui'

type File = { name: string; text: string }
let files: File[] = [] // kept for the page's life, so Open file on the list and then coming back here keeps the tabs
let current = 0
export function addViewerFile(f: File) { files = [...files, f]; current = files.length - 1 }

export function SqlViewer() {
  const nav = useNavigate()
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity })
  const [, bump] = useState(0)
  const [recent, setRecent] = useState(false), [err, setErr] = useState('')
  const add = (opened: Promise<File | null>) => { opened.then((f) => { if (f) { setErr(''); addViewerFile(f); bump((n) => n + 1) } }, (e) => setErr(msg(e))) }
  useKeymap(meta.data?.keymap, ['open_file', 'open_recent'], (a) => { if (a === 'open_file') add(openSqlFile()); else setRecent(true) })
  const close = (i: number) => { files = files.filter((_, j) => j !== i); current = Math.max(0, Math.min(current, files.length - 1)); bump((n) => n + 1) }
  const f = files[current], strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.children[current]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [f]) // a file just opened may be past the edge of a narrow window
  return (
    <div className="flex flex-col h-full">
      <div className="toolbar bg-canvas">
        <div className="tool-group"><button onClick={() => nav({ to: '/' })}>Connections</button></div>
        <div className="tool-group">
        <button onClick={() => add(openSqlFile())}>Open file…</button>
        <button onClick={() => setRecent(true)}>Recent…</button>
        </div>
        <div className="tool-group"><span className="text-ink-2 text-small">Read only, no connection. Open the file from a workspace to run it.</span></div>
      </div>
      {err && <div role="alert" className="flex-none px-3.5 py-2 text-del border-b border-rule">{err}</div>}
      <div ref={strip} role="tablist" aria-label="Open files" className="flex flex-none h-9 text-small border-b border-rule overflow-x-auto [scrollbar-width:none] bg-panel font-mono">
        {files.map((x, i) => (
          <div key={x.name + i} role="tab" aria-selected={i === current} tabIndex={i === current ? 0 : -1}
            onKeyDown={(e) => { // Enter/Space select, arrows move between files, Delete closes
              const bar = e.currentTarget.parentElement
              const go = (j: number) => { current = (j + files.length) % files.length; bump((n) => n + 1); setTimeout(() => (bar?.children[current] as HTMLElement | undefined)?.focus()) }
              if (e.target !== e.currentTarget) return
              if (e.key === 'ArrowRight') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1); else if (e.key === 'Enter' || e.key === ' ') go(i); else if (e.key === 'Delete') close(i); else return
              e.preventDefault()
            }}
            className={`group flex items-center gap-2 pl-3.5 pr-1.5 cursor-pointer whitespace-nowrap border-r border-rule ${i === current ? 'text-ink bg-canvas shadow-[inset_0_2px_0_var(--accent)]' : 'text-ink-2 hover:text-ink hover:bg-hover'}`} onClick={() => { current = i; bump((n) => n + 1) }}>
            {x.name}<button className="btn-ghost btn-icon" aria-label={`Close ${x.name}`} onClick={(e) => { e.stopPropagation(); removes(() => close(i))(e) }}><Icon n="x" /></button>
          </div>
        ))}
      </div>
      {f ? <div className="flex-1 min-h-0 overflow-auto" data-ctx="editor"><CodeMirror key={current + f.name} value={f.text} className="h-full" height="100%" theme={cmTheme} editable={false} extensions={[sql({ dialect: StandardSQL }), sqlBidi, EditorState.readOnly.of(true)]} basicSetup={{ lineNumbers: true, foldGutter: true }} /></div>
        : <div className="px-8 py-14 max-w-[46ch] text-title leading-normal">Open a .sql file to read it here.</div>}
      {recent && <RecentDialog onClose={() => setRecent(false)} onPick={(e) => add(openRecentFile(e))} />}
    </div>
  )
}
