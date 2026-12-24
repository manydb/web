// Metrics board tab.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Layer, MENU, at as place, useFocusHome, useReturnFocus } from '../shell/Layer'
import { api, ApiError, download, exportFormats, exportSaved, saveBlob, watchJob, type BoardInfo, type BoardPanel, type ObjRef, type PanelOut, type SessionInfo } from '../../utils/api'
import { ask, askMatch, Dialog, openSession } from '../shell/Dialogs'
import { enterSubmits } from '../../utils/forms'
import { boardSession, isVarPanel, panelVals, tableRef } from '../../utils/boards'
import { latest } from '../../utils/latest'
import { show } from '../../utils/showing'
import { forget, openSessions, remember } from '../../utils/workspaces'
import { Select } from '../shell/Select'
import { PublishDialog } from '../admin/SharedDialog'
import { ImportDialog } from '../tools/ImportDialog'
import { Plot } from '../query/Chart'
import { ACTIONS, msg } from '../shell/ui'
import { Icon } from '../shell/Icon'
import { TabMenu } from '../shell/TabMenu'

type Layout = { order: number[]; span: Record<number, number>; h: Record<number, number> }
const layoutKey = (board: string) => 'manydb-board:' + board
// shortcut: the arrangement lives in this browser's localStorage, not in the board's .toml (the engine's Board type would drop unknown keys on its next save)
const loadLayout = (board: string): Layout => { try { return { order: [], span: {}, h: {}, ...JSON.parse(localStorage.getItem(layoutKey(board)) ?? '{}') } } catch { return { order: [], span: {}, h: {} } } }
const KINDS = ['number', 'table', 'bar', 'line', 'button', 'import', 'exporter', 'input', 'dropdown']
const EXPORT_FORMATS = [{ value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }, { value: 'sql', label: 'SQL INSERTs' }, { value: 'excel', label: 'Excel' }]
const SHARED = 'A shared board is read-only: duplicate it and change the copy'
const ACTION_KINDS = new Set(['button', 'import', 'exporter', 'input', 'dropdown'])

export function MetricsTab({ sid, info, shown, notify }: { sid: string; info: SessionInfo; shown: boolean; notify: (m: string) => void }) {
  const list = useQuery({ queryKey: ['boards'], queryFn: () => api<BoardInfo[]>('GET', '/boards'), gcTime: 0 })
  const [name, setName] = useState('')
  const [publish, setPublish] = useState(false)
  const [more, setMore] = useState<{ x: number; y: number } | null>(null) // the ⋯ menu
  const [picked, setPicked] = useState<{ board: string; sid: string } | null>(null) // Run on: another open connection, chosen by hand
  const [, redraw] = useState(0) // the open connections are kept outside of React
  const [vals, setVals] = useState<Record<string, string>>({})
  const [panels, setPanels] = useState<PanelOut[]>([])
  const [err, setErr] = useState('')
  const [ranAt, setRanAt] = useState<Date | null>(null) // when the board last refreshed and which panels failed
  const [errsOpen, setErrsOpen] = useState(false)
  const errsBtn = useRef<HTMLButtonElement>(null)
  const [opts, setOpts] = useState<Record<string, string[]>>({}) // query-loaded dropdown options by panel title
  const [fmts, setFmts] = useState<Record<string, string>>({})
  const [layout, setLayoutState] = useState<Layout>({ order: [], span: {}, h: {} })
  const [cols, setCols] = useState(3)
  const [form, setForm] = useState<'' | 'new' | 'panel'>('')
  const [importInto, setImportInto] = useState<{ sid: string; obj: ObjRef } | null>(null) // the connection the board ran on, and its table
  const dragging = useRef<number | null>(null)
  const board = (list.data ?? []).find((b) => b.name === name && !b.error)
  const others = openSessions(), bound = board?.connection ?? ''
  // where the board runs; '' while the connection it is bound to is not open. A choice made for another board does not move a bound one
  const runSid = picked && (!bound || picked.board === name) ? picked.sid : boardSession(bound, info.name, sid, others)
  const runInfo = useQuery({ queryKey: ['session', runSid], queryFn: () => api<SessionInfo>('GET', `/sessions/${runSid}`), enabled: !!runSid && runSid !== sid })
  const sql = exportFormats((runSid === sid ? info : runInfo.data)?.caps.Dialect ?? '').some((f) => f.value === 'sql')
  const formats = EXPORT_FORMATS.filter((f) => f.value !== 'sql' || sql) // of the engine the board runs on
  const formatOf = (p: BoardPanel) => { const f = fmts[p.Title] || p.format || 'csv'; return formats.some((x) => x.value === f) ? f : 'csv' }
  const valsRef = useRef(vals); valsRef.current = vals
  useEffect(() => { if (!name && list.data?.length) setName(list.data.find((b) => !b.error)?.name ?? '') }, [list.data, name])
  useEffect(() => { setPanels([]); setErr(''); setRanAt(null); if (board) setVals(panelVals(board.vars, board.panels)) }, [board?.name]) // another board starts empty, not with the last one's panels
  useEffect(() => { if (board) setVals((v) => ({ ...panelVals(board.vars, board.panels), ...v })) }, [board?.panels]) // a panel added to the board brings its variable, and leaves the others as they were set
  useEffect(() => { if (name) setLayoutState(loadLayout(name)) }, [name])
  useEffect(() => { setPanels([]); setErr(''); setRanAt(null) }, [runSid]) // nor with the numbers of another connection
  const setLayout = (l: Layout) => { setLayoutState(l); try { localStorage.setItem(layoutKey(name), JSON.stringify(l)) } catch { /* private mode: the arrangement lasts until reload */ } }
  const curBoard = useRef(''); curBoard.current = board?.name ?? ''
  const runs = useRef(latest()), optRuns = useRef(latest()) // a slow answer of another board, connection or variable value must not land on this one
  // the other connection's session ended on the server: it is not open any more, and the board says so
  const ended = (e: unknown) => { if (runSid !== sid && e instanceof ApiError && e.status === 404) { forget(runSid); if (bound) setPicked(null); redraw((n) => n + 1) } }
  const connect = async () => { try { remember(bound, (await openSession(bound)).id); redraw((n) => n + 1) } catch (e) { notify(msg(e)) } }
  // The panels are never read twice at the same time: a run that finds the same one on its way leaves it alone, so a board that takes longer
  // than its refresh time shows what it read instead of asking a slow server once more (tick in the terminal's boards.go). Other
  // variables, or force (the data has changed), take its place: that one is cancelled, on the server too.
  const going = useRef<{ key: string; stop: AbortController } | null>(null), alone = useRef(new Map<string, AbortController>()) // the whole board; single panels by title
  const [since, setSince] = useState<Date | null>(null) // when the run on its way began
  const stopAll = () => { going.current?.stop.abort(); going.current = null; for (const a of alone.current.values()) a.abort(); alone.current.clear(); setSince(null) }
  const run = async (force = false) => {
    if (!board) return
    const mine = board.name, Vals = { ...panelVals(board.vars, board.panels), ...valsRef.current }, key = JSON.stringify([mine, runSid, Vals, board.panels])
    if (!force && going.current?.key === key) return
    stopAll()
    const last = runs.current.start()
    if (!runSid) return
    const me = going.current = { key, stop: new AbortController() }
    setSince(new Date())
    try { const p = (await api<{ panels: PanelOut[] }>('POST', `/sessions/${runSid}/boards/run`, { Name: mine, Vals }, me.stop.signal)).panels; if (last() && curBoard.current === mine) { setPanels(p); setErr(''); setRanAt(new Date()) } } catch (e) { if (last() && curBoard.current === mine && !me.stop.signal.aborted) { setErr(msg(e)); ended(e) } }
    finally { if (going.current === me) { going.current = null; setSince(null) } }
  }
  const runRef = useRef(run); runRef.current = run
  // a button runs its target panel alone, then the panels set to refresh on it (a panel runs once per click, so a cycle ends)
  const runPanel = async (title: string, seen = new Set<string>()) => {
    if (!board || seen.has(title)) return
    if (going.current || alone.current.has(title)) return notify(`${title} is still running`)
    seen.add(title)
    const last = runs.current.now(), stop = new AbortController() // a run of the whole board that started since brings this panel too
    alone.current.set(title, stop)
    try {
      const r = await api<{ panel: PanelOut; dependents: string[] }>('POST', `/sessions/${runSid}/boards/panel`, { Name: board.name, Title: title, Vals: valsRef.current }, stop.signal)
      alone.current.delete(title)
      if (last() && curBoard.current === board.name) setPanels((l) => (l.some((p) => p.title === title) ? l.map((p) => (p.title === title ? r.panel : p)) : [...l, r.panel]))
      if (last()) for (const d of r.dependents) await runPanel(d, seen)
    } catch (e) { if (!stop.signal.aborted) notify(msg(e)) } finally { if (alone.current.get(title) === stop) alone.current.delete(title) }
  }
  // dropdown panels without a fixed list load their options from the panel's query
  const loadOpts = async () => {
    if (!board) return
    const mine = board.name, last = optRuns.current.start(), o: Record<string, string[]> = {}
    if (!runSid) return
    for (const p of board.panels) if (p.Kind === 'dropdown' && !p.options?.length && p.Query) {
      try { const r = await api<{ options: string[]; truncated?: boolean }>('GET', `/sessions/${runSid}/boards/${encodeURIComponent(mine)}/options?panel=${encodeURIComponent(p.Title)}`); o[p.Title] = r.options ?? []; if (r.truncated) notify(`${p.Title}: only the first ${r.options.length} options are listed`) } catch (e) { if (last() && curBoard.current === mine) setErr(msg(e)) }
    }
    if (last() && curBoard.current === mine) setOpts(o)
  }
  useEffect(() => { loadOpts() }, [board?.name, board?.panels, runSid]) // eslint-disable-line react-hooks/exhaustive-deps
  // exporter: the server runs the panel's query as an export job, then the file downloads like any other export
  const exportPanel = async (p: BoardPanel) => {
    try {
      const { job } = await api<{ job: string }>('POST', `/sessions/${runSid}/boards/${encodeURIComponent(board!.name)}/export`, { panel: p.Title, format: formatOf(p), vals: valsRef.current })
      const j = await watchJob(runSid, job, () => {})
      if (j.error) throw new Error(j.error)
      const f = await download(`/sessions/${runSid}/jobs/${job}/file`)
      saveBlob(f.blob, f.name); notify(exportSaved(j.cut, f.note))
    } catch (e) { notify(msg(e)) }
  }
  // refresh while the board is open and on screen, and at once when its panels change (one was added); the timer dies with the tab
  useEffect(() => {
    if (!board || !shown) return
    runRef.current()
    if (board.refreshSecs <= 0) return
    const t = setInterval(() => { if (!alone.current.size) runRef.current() }, board.refreshSecs * 1000)
    return () => clearInterval(t)
  }, [board?.name, board?.panels, board?.refreshSecs, shown, runSid])
  useEffect(() => stopAll, [board?.name, runSid]) // eslint-disable-line react-hooks/exhaustive-deps -- closed, or another board or connection: nobody waits for these any more
  const ro = useRef<ResizeObserver | null>(null)
  const box = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect(); ro.current = null // the callback ref gets null on unmount: the observer goes with the element
    if (!el) return
    const on = () => setCols(Math.max(1, Math.floor(el.clientWidth / 320)))
    on(); (ro.current = new ResizeObserver(on)).observe(el)
  }, [])
  // display order: the saved order first, then panels the layout does not know yet
  const order = [...layout.order.filter((i) => i < panels.length), ...panels.map((_, i) => i).filter((i) => !layout.order.includes(i))]
  const move = (from: number, to: number) => { const o = order.filter((i) => i !== from); o.splice(Math.max(0, Math.min(o.length, to)), 0, from); setLayout({ ...layout, order: o }) }
  const dup = async () => {
    const n = await ask('Name for the copy', `${board?.shared ? name.slice(name.indexOf('/') + 1) : name} copy`); if (!n) return
    try { await api('POST', '/boards/duplicate', { Name: name, NewName: n }); await list.refetch(); setName(n.trim()); notify(`Copied to ${n.trim()}`) } catch (e) { notify(msg(e)) }
  }
  // on: the session the board runs on; the server asks its dialect whether the panels only read
  const save = (from: string, b: BoardInfo, nameTo = b.name, on = runSid) => api('PUT', `/boards/${encodeURIComponent(from)}`, { Name: nameTo, RefreshSecs: b.refreshSecs, Connection: b.connection ?? '', Vars: b.vars, Panels: b.panels, Sid: on }).then(async () => { await list.refetch(); setName(nameTo) })
  // rename = save under the new name; the server removes the old file
  const rename = async () => {
    if (!board) return
    const n = (await ask('Rename board', board.name))?.trim(); if (!n || n === board.name) return
    try { await save(board.name, board, n); notify(`Renamed to ${n}`) } catch (e) { notify(msg(e)) }
  }
  const del = async () => {
    if (!board) return
    const t = await askMatch(`Type ${board.name} to delete this board`, board.name); if (t === null) return
    if (t !== board.name) return notify('The name did not match; nothing deleted.')
    try { await api('DELETE', `/boards/${encodeURIComponent(board.name)}`); setName(''); setPanels([]); await list.refetch(); notify('Board deleted') } catch (e) { notify(msg(e)) }
  }
  const conns = Object.keys(others)
  const actions = (board?.panels ?? []).filter((p) => ACTION_KINDS.has(p.Kind))
  const failed = panels.filter((p) => p.error)
  // an import goes where the board runs: that connection's database and schema, not the workspace's
  const importTo = async (t: string) => {
    try {
      const on = runSid === sid ? info : await api<SessionInfo>('GET', `/sessions/${runSid}`)
      if (runSid !== sid) show(runSid, on) // its database is checked too, until the dialog closes
      setImportInto({ sid: runSid, obj: tableRef(t, on) })
    } catch (e) { notify(msg(e)) }
  }
  const importDone = () => { if (importInto && importInto.sid !== sid) show(importInto.sid, null); setImportInto(null) }
  // Connect goes away once the connection is open, and the errors button when the panels are well again
  const refreshBtn = useRef<HTMLButtonElement>(null), connectBtn = useRef<HTMLButtonElement>(null), noteFocus = useFocusHome(() => connectBtn.current ?? refreshBtn.current)
  return (
    <div className="flex-1 min-h-0 flex flex-col" onFocusCapture={noteFocus}>
      <div className="toolbar bg-canvas">
        {!!list.data?.some((b) => !b.error) && <Select placeholder="Pick a board" look="bar" aria-label="Board" value={name} onChange={setName} options={(list.data ?? []).filter((b) => !b.error).map((b) => b.name)} />}
        {board?.vars.map((v) => (
          <label key={v.Name} className="flex items-center gap-1.5 text-ink-2">{v.Label || v.Name}
            {v.Options?.length ? <Select look="bar" className="font-mono text-small" aria-label={v.Name} value={vals[v.Name] ?? ''} onChange={(x) => setVals({ ...vals, [v.Name]: x })} options={v.Options} />
              : <input className="w-28" aria-label={v.Name} value={vals[v.Name] ?? ''} onChange={(e) => setVals({ ...vals, [v.Name]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && run()} />}
          </label>))}
        {conns.length > 1 && <label className="flex items-center gap-1.5 text-ink-2">Run on
          <Select look="bar" placeholder="Pick one" aria-label="Run on connection" value={conns.find((c) => others[c] === runSid) ?? ''} onChange={(c) => setPicked({ board: name, sid: others[c] })} options={conns} /></label>}
        {bound && runSid && runSid !== boardSession(bound, info.name, sid, others) && <span className="text-edit text-small" role="status">This board belongs to {bound}</span>}
        <button ref={refreshBtn} onClick={() => { run(); loadOpts() }} disabled={!board || !runSid}>Refresh</button>
        {ranAt && runSid && <span className="text-ink-2 text-small" role="status">Updated {ranAt.toLocaleTimeString()}</span>}
        {since && <Running since={since} />}
        {failed.length > 0 && <span className="relative">
          <button ref={errsBtn} className="btn-danger" aria-expanded={errsOpen} aria-haspopup="true" onClick={() => setErrsOpen(!errsOpen)}>{failed.length} error{failed.length === 1 ? '' : 's'}</button>
          {errsOpen && <PanelErrors failed={failed} under={errsBtn.current} onClose={() => setErrsOpen(false)} />}
        </span>}
        {(runSid ? actions : []).map((a) => a.Kind === 'button'
          ? <button key={a.Title} className="btn-primary" onClick={() => runPanel(a.Target ?? '')} title={`Runs the panel ${a.Target}`}>{a.Title}</button>
          : a.Kind === 'import' ? <button key={a.Title} onClick={() => importTo(a.Table ?? '')} title={`Import into ${a.Table}`}>{a.Title}</button>
          : a.Kind === 'exporter' ? <span key={a.Title} className="flex items-center gap-1">
              <Select look="bar" aria-label={`${a.Title} format`} value={formatOf(a)} onChange={(v) => setFmts({ ...fmts, [a.Title]: v })} options={formats} />
              <button onClick={() => exportPanel(a)} title={`Exports the result of ${a.Title}`}>{a.Title}</button></span>
          : a.var ? <label key={a.Title} className="flex items-center gap-1.5 text-ink-2">{a.Title}
              {a.Kind === 'dropdown'
                ? <Select look="bar" className="font-mono text-small" aria-label={a.Title} value={vals[a.var] ?? ''} onChange={(x) => { valsRef.current = { ...vals, [a.var!]: x }; setVals(valsRef.current); runRef.current() }} options={a.options?.length ? a.options : opts[a.Title] ?? []} />
                : <input className="w-28" aria-label={a.Title} value={vals[a.var] ?? ''} onChange={(e) => setVals({ ...vals, [a.var!]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && run()} />}</label> : null)}
        <span className="flex-1 min-w-0" />
        {!board && <button onClick={() => setForm('new')}>New board…</button>}
        <button onClick={() => setForm('panel')} disabled={!board || board.shared} title={board?.shared ? SHARED : undefined}>Add panel…</button>
        {board && <button className="btn-icon" aria-label="More for this board" title="New board; rename, duplicate, publish or delete this one" aria-haspopup="menu" aria-expanded={!!more} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.left, y: r.bottom + 2 }) }}><Icon n="more" /></button>}
        {layout.order.length + Object.keys(layout.span).length + Object.keys(layout.h).length > 0 && <button className="btn-ghost" onClick={() => setLayout({ order: [], span: {}, h: {} })} title="Forget the arrangement of the panels">Reset layout</button>}
        {board && board.refreshSecs > 0 && <span className="text-ink-2 text-small">every {board.refreshSecs}s</span>}
      </div>
      {more && board && <TabMenu x={more.x} y={more.y} label="Board" onClose={() => setMore(null)} items={[
        ['New board…', () => setForm('new')],
        ['Rename…', rename, board.shared ? SHARED : undefined], ['Duplicate', dup],
        ['Publish…', () => setPublish(true), board.shared ? 'This board is in a shared folder already' : undefined], ['Delete…', del, board.shared ? SHARED : undefined],
      ]} />}
      {list.isLoading && <div className="p-2.5 text-ink-2">Loading…</div>}
      {list.error && <div className="p-2.5 text-del">{list.error.message}</div>}
      {list.data && !board && <div className="px-8 py-14 max-w-[56ch] text-ink-2 text-title leading-normal">{list.data.length ? 'None of the boards can be read.' : 'No boards yet. Choose New board…, chart a query result and choose Add to Metrics Board, or put a .toml file in the boards folder of the data directory.'}</div>}
      {err && <div className="p-2.5 text-del">{err}</div>}
      {board && runSid && !panels.length && since && <div className="p-2.5 text-ink-2" role="status">Reading the panels…</div>}
      {board && !runSid && <div className="px-8 py-14 max-w-[56ch] text-ink-2 text-title leading-normal" role="status">
        <p className="m-0">connection "{bound}" is not open: connect to it first (this board runs there)</p>
        <button ref={connectBtn} className="btn-primary mt-4" onClick={connect}>Connect to {bound}</button></div>}
      <div ref={box} className="flex-1 min-h-0 overflow-auto overscroll-contain p-3 grid gap-3 content-start" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {order.map((i, at) => {
          const p = panels[i], span = Math.min(cols, layout.span[i] ?? 1)
          return (
            <section key={i} className="border border-rule bg-panel rounded-lg min-w-0 flex flex-col" style={{ gridColumn: `span ${span}` }}
              onDragOver={(e) => { if (dragging.current !== null) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); if (dragging.current !== null && dragging.current !== i) move(dragging.current, at); dragging.current = null }}>
              <header draggable className="flex items-center gap-0.5 pl-3 pr-1.5 py-1 border-b border-hair font-medium cursor-grab active:cursor-grabbing" title="Drag to rearrange the panels"
                onDragStart={(e) => { dragging.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }} onDragEnd={() => { dragging.current = null }}>
                <span className="flex-1 min-w-0 truncate">{p.title}</span>
                <button className="btn-ghost btn-icon" aria-label={`Run ${p.title} alone`} title="Run only this panel" onClick={() => runPanel(p.title)}><Icon n="refresh" /></button>
                <button className="btn-ghost btn-icon" aria-label={`Move ${p.title} earlier`} disabled={at === 0} onClick={() => move(i, at - 1)}><Icon n="left" /></button>
                <button className="btn-ghost btn-icon" aria-label={`Move ${p.title} later`} disabled={at === order.length - 1} onClick={() => move(i, at + 1)}><Icon n="right" /></button>
                <button className="btn-ghost btn-icon" aria-label={`Make ${p.title} narrower`} disabled={span <= 1} onClick={() => setLayout({ ...layout, span: { ...layout.span, [i]: span - 1 } })}>−</button>
                <button className="btn-ghost btn-icon" aria-label={`Make ${p.title} wider`} disabled={span >= cols} onClick={() => setLayout({ ...layout, span: { ...layout.span, [i]: span + 1 } })}><Icon n="plus" /></button>
              </header>
              <div className="p-2.5 overflow-auto max-h-[80vh] min-h-[90px] resize-y text-small font-mono" style={{ height: layout.h[i] ?? 260 }}
                onMouseUp={(e) => { const h = Math.round(e.currentTarget.offsetHeight); if (Math.abs(h - (layout.h[i] ?? 0)) > 4 && e.currentTarget.dataset.resized === '1') setLayout({ ...layout, h: { ...layout.h, [i]: h } }) }}
                onMouseDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.dataset.resized = e.clientY > r.bottom - 16 && e.clientX > r.right - 16 ? '1' : '0' }}>
                {p.error ? <div className="text-del whitespace-pre-wrap">{p.error}</div>
                  : p.kind === 'number' ? <div className="text-display leading-none font-medium">{p.number || '–'}</div>
                  : p.kind === 'table' && p.result ? (
                    <table className="border-collapse w-full"><thead><tr>{p.result.columns.map((c) => <th key={c.name} className="text-left px-1.5 py-1 border-b border-rule font-medium text-ink-2">{c.name}</th>)}</tr></thead>
                      <tbody>{p.result.cells.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="px-1.5 py-1 border-b border-hair">{c ?? <span className="text-ink-3 italic">NULL</span>}</td>)}</tr>)}
                        {!p.result.cells.length && <tr><td className="px-1.5 py-1 font-sans text-ink-2" colSpan={p.result.columns.length}>No rows.</td></tr>}</tbody></table>)
                  : p.values.length ? <Plot s={{ kind: p.kind, labels: p.labels, values: p.values, series: p.series }} /> : <span className="font-sans text-ink-2">No data.</span>}
              </div>
            </section>)
        })}
      </div>
      {form && <BoardForm mode={form} board={form === 'panel' ? board : undefined} onClose={() => setForm('')} onSave={async (from, b, n) => { if (form === 'new' && list.data?.some((x) => x.name === n)) return notify(`A board named ${n} already exists`); try { await save(from, b, n, form === 'new' ? picked?.sid ?? sid : runSid); setForm(''); notify('Board saved') } catch (e) { notify(msg(e)) } }} />}
      {publish && board && <PublishDialog what={{ title: `Publish board ${board.name}`, name: board.name, board: board.name }} notify={notify} onClose={() => setPublish(false)} />}
      {importInto && <ImportDialog sid={importInto.sid} table={importInto.obj} notify={notify} onClose={importDone} onDone={() => run(true)} />}
    </div>
  )
}

// Running says for how long, once it takes longer than a moment
function Running({ since }: { since: Date }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.floor((now - since.getTime()) / 1000)
  return s < 2 ? null : <span className="text-edit text-small">Running for {s} s</span>
}

function PanelErrors({ failed, under, onClose }: { failed: PanelOut[]; under: HTMLElement | null; onClose: () => void }) {
  useReturnFocus()
  return (
    <Layer onClose={onClose}><div className={`${MENU} w-[min(420px,90vw)] p-2.5 overscroll-contain`} style={under ? place(under.getBoundingClientRect(), { width: 420, height: 300 }) : undefined} role="dialog" aria-label="Panel errors" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      {failed.map((p) => <div key={p.title} className="mb-1.5"><b className="font-medium">{p.title}</b><div className="text-del text-small whitespace-pre-wrap">{p.error}</div></div>)}
      <button className="btn-ghost" autoFocus onClick={onClose}>Close</button>
    </div></Layer>
  )
}

// New board (name and a first panel) or Add panel (one more panel on the open board). The server checks the whole board when it saves it.
function BoardForm({ mode, board, onSave, onClose }: { mode: 'new' | 'panel'; board?: BoardInfo; onSave: (from: string, b: BoardInfo, name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(mode === 'new' ? '' : board!.name)
  const [secs, setSecs] = useState(String(board?.refreshSecs ?? 30))
  const [p, setP] = useState<BoardPanel>({ Title: '', Kind: 'number', Query: '', Chart: '', Target: '', RefreshOn: '', Table: '', var: '', options: [], format: 'csv', default: '' })
  const [optText, setOptText] = useState('')
  const set = (k: keyof BoardPanel, v: string) => setP({ ...p, [k]: v })
  const titles = (board?.panels ?? []).filter((x) => !ACTION_KINDS.has(x.Kind)).map((x) => x.Title)
  const all = (board?.panels ?? []).map((x) => x.Title)
  const plot = p.Kind === 'bar' || p.Kind === 'line'
  const runs = !ACTION_KINDS.has(p.Kind) // panels the board itself runs
  const hasQuery = runs || p.Kind === 'exporter' || p.Kind === 'dropdown'
  const fixed = optText.split(',').map((x) => x.trim()).filter(Boolean)
  const ok = name.trim() && p.Title.trim() && (runs || p.Kind === 'exporter' ? p.Query.trim() : p.Kind === 'button' ? p.Target : p.Kind === 'import' ? p.Table?.trim() : p.Kind === 'input' ? p.var?.trim() : p.var?.trim() && (fixed.length || p.Query.trim()))
  const go = () => {
    const keep: BoardPanel = { Title: p.Title.trim(), Kind: p.Kind, Query: hasQuery ? p.Query : '', Chart: plot ? p.Chart : '', Target: p.Kind === 'button' ? p.Target : '', RefreshOn: runs ? p.RefreshOn : '', Table: p.Kind === 'import' ? p.Table?.trim() : '',
      ...(isVarPanel(p) ? { var: p.var?.trim(), default: p.default ?? '', options: p.Kind === 'dropdown' ? fixed : [] } : {}), ...(p.Kind === 'exporter' ? { format: p.format || 'csv' } : {}) }
    const b: BoardInfo = { name: name.trim(), refreshSecs: Number(secs) || 0, vars: board?.vars ?? [], panels: [...(board?.panels ?? []), keep], error: '' }
    onSave(board?.name ?? name.trim(), b, name.trim())
  }
  return (
    <Dialog title={mode === 'new' ? 'New board' : `Add a panel to ${board!.name}`} onClose={onClose}>
      <div className="grid grid-cols-[128px_minmax(0,1fr)] gap-x-2.5 gap-y-2 items-center [&_label]:text-ink-2 max-[760px]:grid-cols-1 max-[760px]:gap-y-[3px] max-[760px]:[&_label]:mt-1.5" onKeyDown={(e) => enterSubmits(e, () => ok && go())}>
        {mode === 'new' && <><label>Board name</label><input className="font-sans text-body" aria-label="Board name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <label>Refresh (seconds)</label><input aria-label="Refresh (seconds)" type="number" min={0} value={secs} onChange={(e) => setSecs(e.target.value)} /></>}
        <label>Panel title</label><input className="font-sans text-body" aria-label="Panel title" autoFocus={mode === 'panel'} value={p.Title} onChange={(e) => set('Title', e.target.value)} />
        <label>Kind</label><Select look="choice" aria-label="Kind" value={p.Kind} onChange={(v) => set('Kind', v)} options={KINDS} />
        {hasQuery && <><label className="self-start pt-1">{p.Kind === 'dropdown' ? 'Options query' : 'Query'}</label><textarea className="min-h-[5em]" aria-label="Query" placeholder={p.Kind === 'dropdown' ? 'select name from regions (first column)' : 'select count(*) from orders'} value={p.Query} onChange={(e) => set('Query', e.target.value)} /></>}
        {plot && <><label>Chart columns</label><input aria-label="Chart columns" placeholder="x: day, y: orders, refunds" value={p.Chart} onChange={(e) => set('Chart', e.target.value)} /></>}
        {p.Kind === 'button' && (titles.length
          ? <><label>Runs panel</label><Select look="choice" aria-label="Target" value={p.Target ?? ''} onChange={(v) => set('Target', v)} options={[{ value: '', label: 'pick a panel' }, ...titles]} /></>
          : <><span className="max-[760px]:hidden" /><p role="status" className="m-0 text-ink-2">A button runs another panel: add a panel that shows data first, then the button.</p></>)}
        {isVarPanel(p) && <><label>Variable</label><input aria-label="Variable" placeholder="region (used as $region in queries)" value={p.var ?? ''} onChange={(e) => set('var', e.target.value)} />
          <label>Default</label><input aria-label="Default" value={p.default ?? ''} onChange={(e) => set('default', e.target.value)} /></>}
        {p.Kind === 'dropdown' && <><label>Fixed options</label><input aria-label="Fixed options" placeholder="a, b, c (empty: use the query)" value={optText} onChange={(e) => setOptText(e.target.value)} /></>}
        {p.Kind === 'exporter' && <><label>Format</label><Select look="choice" aria-label="Format" value={p.format || 'csv'} onChange={(v) => set('format', v)} options={EXPORT_FORMATS} /></>}
        {p.Kind === 'import' && <><label>Import into</label><input aria-label="Table" placeholder="table name" value={p.Table ?? ''} onChange={(e) => set('Table', e.target.value)} /></>}
        {runs && all.length > 0 && <><label>Refresh on</label><Select look="choice" aria-label="Refresh on" value={p.RefreshOn ?? ''} onChange={(v) => set('RefreshOn', v)} options={[{ value: '', label: 'nothing' }, ...all]} /></>}
      </div>
      <div className={ACTIONS}><button onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ok} onClick={go}>Save</button></div>
    </Dialog>
  )
}
