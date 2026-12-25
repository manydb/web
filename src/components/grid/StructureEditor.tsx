import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Meta, type Column, type DbObject, type ObjRef, type Plan, type SessionInfo } from '../../utils/api'
import { carryOver, changeCount, changedMeanwhile, draftOf, dirty, FK_ACTIONS, newDef, oldDef, type Draft, type DraftCol, type DraftFk, type DraftIdx, type TableDef } from '../../utils/tabledef'
import { Select } from '../shell/Select'
import { confirm } from '../shell/Dialogs'
import { discardQuestion } from '../../utils/pending'
import { CopyAsDialog } from '../query/CopyAsDialog'
import { formatRows, copyText, type CopyFormat } from '../../utils/copy'
import { filterMenu, whyNot, type MenuItem } from '../../utils/menus'
import { TabMenu } from '../shell/TabMenu'
import { removes, useKeepFocus } from '../shell/Layer'
import { Triggers } from './Triggers'
import { Icon } from '../shell/Icon'
import { CENTER, FACT, FACTS, FRAME, H, NONE, TABLE } from './ledger'

// Handle the owner uses to answer the Structure-context keys (add_row, delete_rows, set_value) for whichever row has the focus,
// and the ones for the whole draft (preview, commit, discard).
export type StructureCtl = { current: { add: () => void; del: () => void; toggle: () => void; preview: () => void; discard: () => void } | null }

type Props = {
  sid: string; caps: SessionInfo['caps']; obj: ObjRef; notify: (m: string) => void
  onPlan: (p: Plan, renamed?: string) => void // renamed: the table's new name, when the plan gives it one
  columns?: Column[]; total?: { n: number; exact: boolean }; section?: string; selected?: string; onSelect?: (n: string) => void
  creating?: boolean // a new table: starts with one id column and posts old = null
  nonce?: number // changes after a plan was applied, so the draft reloads from the server
  note?: string // what became of the last change, when it was not saved as a whole
  ctl?: StructureCtl
  onDirty?: (d: boolean) => void
  onSql?: (sql: string) => void // opens a script in a query tab
}

// a field is as wide as its text and at least as wide as its column; the limit follows the window, so the row's Delete stays in view.
// It fills its cell and looks like the text of one until the pointer or the focus is on it
const FIELD = 'block [field-sizing:content] min-w-[max(13ch,100%)] h-[25px] bg-transparent! border-transparent rounded-sm px-[8px] py-0 text-small font-mono focus-visible:bg-canvas! focus-visible:border-ink focus-visible:-outline-offset-1 focus-visible:outline-2'
const IN = `${FIELD} max-w-[clamp(13ch,45vw-310px,48ch)]`
const IN_FK = `${FIELD} max-w-[clamp(13ch,45vw-370px,48ch)]` // two more drop-downs in the row
const PICK_FK = 'w-full h-[25px] py-0 bg-transparent rounded-sm font-mono text-small font-normal hover:bg-soft' // a drop-down that fills its cell the same way
const EDIT = `${TABLE} [&_td]:p-0! [&_td:last-child]:px-1.5! [&_input[type=checkbox]]:block [&_input[type=checkbox]]:mx-auto`
const ADD = 'inline-flex items-center gap-1.5 pl-2'
const DEFAULTS = ['NULL', "''", '0', 'true', 'false', 'CURRENT_TIMESTAMP', 'now()', 'gen_random_uuid()', 'uuid()']
const NO_COLUMNS: Column[] = []
type Sec = 'columns' | 'indexes' | 'fks'
const listed = (l: string[]) => (l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '))
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

// Del stands outside the editor: a component made anew on every render is a new button each time, and the press on it (which selects the
// row, so the editor renders) and the release then hit two different buttons, which is no click.
const Del = ({ g, onClick, what }: { g?: boolean; onClick: () => void; what: string }) => <button className="btn-ghost block ml-auto font-sans text-small" aria-label={`${g ? 'Keep' : 'Delete'} ${what}`} onClick={removes(onClick)}>{g ? 'Keep' : 'Delete'}</button>

// StructureEditor is the TUI's structure view on the web: columns, indexes and foreign keys are edited in place as a draft,
// and the draft is posted as an old / new TableDef to /structure/plan; the plan then goes through the usual preview / safe-mode / apply dialog.
export function StructureEditor({ sid, caps, obj, notify, onPlan, columns: given, total, section, selected, onSelect, creating, nonce = 0, note, ctl, onDirty, onSql }: Props) {
  const idxQ = useQuery({ queryKey: ['obj', sid, 'indexes', obj, nonce], queryFn: ({ signal }) => api<any[]>('GET', `/sessions/${sid}/object/indexes?${new URLSearchParams({ schema: obj.Schema, name: obj.Name, kind: obj.Kind })}`, undefined, signal), enabled: !creating && caps.Indexes, gcTime: 0 })
  const fkQ = useQuery({ queryKey: ['obj', sid, 'fks', obj, nonce], queryFn: ({ signal }) => api<any[]>('GET', `/sessions/${sid}/object/fks?${new URLSearchParams({ schema: obj.Schema, name: obj.Name, kind: obj.Kind })}`, undefined, signal), enabled: !creating && caps.ForeignKeys, gcTime: 0 })
  const trgQ = useQuery({ queryKey: ['obj', sid, 'triggers', obj, nonce], queryFn: ({ signal }) => api<any[]>('GET', `/sessions/${sid}/object/triggers?${new URLSearchParams({ schema: obj.Schema, name: obj.Name, kind: obj.Kind })}`, undefined, signal), enabled: !creating && caps.Triggers, gcTime: 0 })
  const typesQ = useQuery({ queryKey: ['datatypes', sid], queryFn: () => api<{ types: string[] }>('GET', `/sessions/${sid}/datatypes`), staleTime: Infinity, gcTime: 0 })
  const tablesQ = useQuery({ queryKey: ['fk-tables', sid, obj.Schema], queryFn: () => api<DbObject[]>('GET', `/sessions/${sid}/objects?schema=${encodeURIComponent(obj.Schema)}`), gcTime: 0 })
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity }).data
  const [copyAs, setCopyAs] = useState(false), [menu, setMenu] = useState<{ x: number; y: number } | null>(null), [dragFrom, setDragFrom] = useState(-1)
  const types = typesQ.data?.types?.length ? typesQ.data.types : caps.Types ?? []
  const tables = (tablesQ.data ?? []).filter((o) => o.Kind === 'table').map((o) => o.Name)

  const columns = given ?? NO_COLUMNS // undefined while loading; a PostgreSQL table may really have none
  const loaded = creating || (!given ? false : (!caps.Indexes || idxQ.isSuccess || idxQ.isError) && (!caps.ForeignKeys || fkQ.isSuccess || fkQ.isError))
  const base = useMemo<Draft>(() => (creating
    ? { name: obj.Name, cols: [{ orig: '', name: 'id', type: types[0] ?? 'integer', nullable: false, def: '', pk: true, extra: '' }], idx: [], fks: [] }
    : draftOf(obj.Name, columns, idxQ.data ?? [], fkQ.data ?? [], obj.Schema)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [creating, obj.Name, columns, idxQ.data, fkQ.data, creating && types[0]])
  const [d, setD] = useState<Draft>(base)
  // on: the table the draft was made on. The table may be read again at any time (a statement in a query tab changed it, another tab did, a
  // new table's types arrive after it opens): a draft with changes stays, and the user is asked what becomes of it
  const [on, setOn] = useState<Draft>(base)
  const edited = dirty(d, on), moved = loaded && !creating && edited && dirty(on, base)
  useEffect(() => {
    if (!loaded || on === base) return
    if (!edited) take(base, base); else if (!creating && !moved) setOn(base)
  }, [loaded, base, on, edited, moved]) // eslint-disable-line react-hooks/exhaustive-deps
  // take puts another draft in place. The keys act on the row that had the focus last, by its number: it is looked up in the new one
  const take = (next: Draft, of: Draft) => {
    const { sec, i } = cur.current, list = (x: Draft): { orig: string }[] => (sec === 'columns' ? x.cols : sec === 'indexes' ? x.idx : x.fks), was = list(d)[i]
    if (was) cur.current = { sec, i: list(next).findIndex((r) => (was.orig ? r.orig === was.orig : r === was)) }
    setD(next); setOn(of)
  }
  const qc = useQueryClient()

  const changed = creating || edited
  useEffect(() => { onDirty?.(!!changed && !creating) }, [changed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (creating) onDirty?.(edited) }, [d]) // eslint-disable-line react-hooks/exhaustive-deps -- a new table: edited past its one-column start
  useEffect(() => () => onDirty?.(false), []) // eslint-disable-line react-hooks/exhaustive-deps -- leaving the view drops the draft, so the tab is clean again
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  // Reload: the draft goes now, not when an answer differs from what was read before, which it may never do; what was said was about it
  useEffect(() => { setErr(''); if (!creating) take(base, base) }, [nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = useRef<{ sec: Sec; i: number }>({ sec: 'columns', i: 0 })
  const focus = (sec: Sec, i: number) => () => { cur.current = { sec, i } }

  const box = useKeepFocus<HTMLDivElement>(busy)
  // the control that takes the focus after the next render: the name of a new row, the arrow of a moved column
  const next = useRef('')
  useEffect(() => {
    const el = next.current ? box.current?.querySelector<HTMLElement>(next.current) : null
    if (el) { next.current = ''; el.focus() } // not there yet: this ran for the render before
  })

  const setCol = (i: number, p: Partial<DraftCol>) => setD((x) => ({ ...x, cols: x.cols.map((c, j) => (j === i ? { ...c, ...p } : c)) }))
  const setIdx = (i: number, p: Partial<DraftIdx>) => setD((x) => ({ ...x, idx: x.idx.map((c, j) => (j === i ? { ...c, ...p } : c)) }))
  const setFk = (i: number, p: Partial<DraftFk>) => setD((x) => ({ ...x, fks: x.fks.map((c, j) => (j === i ? { ...c, ...p } : c)) }))
  // removing a row that was added here drops it; a server row is struck through and can be restored
  const drop = <T extends { orig: string; gone?: boolean }>(l: T[], i: number) => (l[i].orig ? l.map((c, j) => (j === i ? { ...c, gone: !c.gone } : c)) : l.filter((_, j) => j !== i))
  const addCol = () => { next.current = `[aria-label="Column ${d.cols.length + 1} name"]`; setD((x) => ({ ...x, cols: [...x.cols, { orig: '', name: '', type: types[0] ?? '', nullable: true, def: '', pk: false, extra: '' }] })) }
  const addIdx = () => { next.current = `[aria-label="Index ${d.idx.length + 1} name"]`; setD((x) => ({ ...x, idx: [...x.idx, { orig: '', name: '', cols: '', unique: false, algorithm: '', condition: '' }] })) }
  const addFk = () => { next.current = `[aria-label="Foreign key ${d.fks.length + 1} name"]`; setD((x) => ({ ...x, fks: [...x.fks, { orig: '', name: '', cols: '', refSchema: obj.Schema, refTable: '', refCols: '', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' }] })) }
  const wait = () => notify('The structure is still being read')
  const discard = async () => {
    if (creating || !edited) return
    const q = discardQuestion(changeCount(d, on))
    if (!q || (await confirm(q, undefined, 'Discard'))) { take(baseNow.current, baseNow.current); setErr('') }
  }
  const baseNow = useRef(base); baseNow.current = base
  const carry = () => {
    const { d: next, left, both } = carryOver(d, on, base)
    take(next, base)
    setErr([left.length && `Not carried over, because it is gone from the table: your change of ${left.join(', ')}.`, both.length && `Changed by you and in the table: ${both.join(', ')}. Your version is in the draft.`].filter(Boolean).join('\n'))
  }
  const ops = {
    preview: () => { if (!changed) notify('No structure changes'); else if (moved) notify('The table was changed meanwhile: carry your changes over first, or discard them'); else if (!busy) preview() },
    discard,
    add: () => ({ columns: addCol, indexes: addIdx, fks: addFk })[cur.current.sec](),
    del: () => {
      const { sec, i } = cur.current
      if (sec === 'columns') setD((x) => (x.cols[i] ? { ...x, cols: drop(x.cols, i) } : x))
      else if (sec === 'indexes') setD((x) => (x.idx[i] ? { ...x, idx: drop(x.idx, i) } : x))
      else setD((x) => (x.fks[i] ? { ...x, fks: drop(x.fks, i) } : x))
    },
    toggle: () => { const { sec, i } = cur.current; if (sec === 'columns') setD((x) => (x.cols[i] ? { ...x, cols: x.cols.map((c, j) => (j === i ? { ...c, nullable: !c.nullable } : c)) } : x)); else notify('Set value toggles Null on a column row') },
  }
  if (ctl) ctl.current = loaded ? ops : { add: wait, del: wait, toggle: wait, preview: wait, discard: wait }

  const failed = [idxQ.isError && 'indexes', fkQ.isError && 'foreign keys', trgQ.isError && 'triggers'].filter(Boolean).join(' and ')

  const preview = async () => {
    setErr('')
    let nd: TableDef
    try { nd = newDef(obj.Schema, d, creating ? undefined : on) } catch (e) { return setErr(msg(e)) }
    setBusy(true)
    try {
      const p = await api<Plan>('POST', `/sessions/${sid}/structure/plan`, { old: creating ? null : oldDef(obj.Schema, on), new: nd })
      if (!p.statements?.length) notify('No structure changes')
      else onPlan(p, !creating && nd.Name !== on.name ? nd.Name : undefined)
    } catch (e) {
      setErr(msg(e))
      if (!creating) for (const k of [['cols', sid, obj], ['obj', sid]]) qc.invalidateQueries({ queryKey: k }) // it may say that somebody else changed the table
    } finally { setBusy(false) }
  }

  const reorder = !!caps.ReorderColumns && !creating
  // copy as: the column rows as the grid shows them, in any of the "Copy as" formats
  const copyRows = (fmt: CopyFormat) => {
    const rows = d.cols.filter((c) => !c.gone).map((c) => [c.name, c.type, c.nullable ? 'YES' : 'NO', c.def || null, c.pk ? 'PK' : '', c.extra])
    const cols = ['Name', 'Type', 'Null', 'Default', 'PK', 'Extra'].map((name) => ({ name, type: 'text' }))
    setCopyAs(false)
    copyText(formatRows(fmt, cols, rows, meta?.config.csv ?? { Delimiter: ',', Quote: '"', LineBreak: '\n', Decimal: '.' }, caps.Dialect, obj.Name)).then(() => notify(`Copied ${rows.length} columns as ${fmt}`), (e) => notify(msg(e)))
  }
  // a move reorders the draft, so several moves (and other edits) are planned together on Preview; the planner emits FIRST / AFTER where the order changed
  const move = (from: number, to: number) => setD((x) => {
    if (from === to || to < 0 || to >= x.cols.length) return x
    const cols = [...x.cols], [c] = cols.splice(from, 1)
    cols.splice(to, 0, c)
    return { ...x, cols }
  })
  useEffect(() => { if (section) document.getElementById('sec-' + section)?.scrollIntoView({ block: 'start' }) }, [section, idxQ.data, trgQ.data])

  // the structure menu comes from the shared list (menus.Structure); menu ids are the keymap actions
  const items = filterMenu(meta?.menus?.structure, { caps: caps as unknown as Record<string, unknown> })
  const act = (a: string) => {
    setMenu(null)
    const { i } = cur.current, c = d.cols[i]
    if (a === 'add_row') ops.add()
    else if (a === 'delete_rows') ops.del()
    else if (a === 'set_value') ops.toggle()
    else if ((a === 'move_up' || a === 'move_down') && c && cur.current.sec === 'columns') { const to = a === 'move_up' ? i - 1 : i + 1; move(i, to); cur.current = { sec: 'columns', i: Math.max(0, Math.min(d.cols.length - 1, to)) } }
    else if (a === 'copy_rows_as') setCopyAs(true)
  }
  const struck = (g?: boolean) => (g ? '[&_input]:text-del [&_input]:line-through [&_input]:opacity-100' : '')
  const sorted = (l: string[]) => [...new Set(l)]

  return (
    // inert until everything is read: a row added before that is lost, and a row number means another column afterwards
    <div ref={box} inert={!loaded} aria-busy={!loaded} className="flex-1 min-h-0 flex flex-col" data-ctx="structure" onContextMenu={(e) => { if (items.length && (e.target as Element).closest('tr')) { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }) } }}>
      <datalist id={`types-${sid}`}>{sorted(types).map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id={`defaults-${sid}`}>{DEFAULTS.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id={`tables-${sid}`}>{tables.map((t) => <option key={t} value={t} />)}</datalist>
      <div className={`flex flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2 border-b border-rule ${creating ? '' : 'px-2.5'}`}>
        <button className="btn-primary" disabled={busy || !changed || moved} onClick={preview}>{busy ? 'Planning…' : creating ? 'Preview CREATE' : 'Preview changes'}</button>
        {!creating && <button disabled={!changed} onClick={discard}>Discard</button>}
        <button onClick={() => setCopyAs(true)} title="Copy the column rows in CSV, JSON, Markdown and other formats">Copy as…</button>
        <span className="text-ink-2 min-w-[16ch] flex-1 pl-1.5">{!loaded ? 'Reading the structure…' : creating ? 'Describe the table, then preview the statements.' : changed ? 'Not sent to the database yet.' : 'Edit a cell to start a change.'}</span>
      </div>
      <div className={`flex-1 min-h-0 overflow-auto ${creating ? 'px-1 pt-3 pb-1' : 'px-5 pt-[18px] pb-7'}`}>
      {moved && <div className="mb-3" role="alert">
        <p className="m-0 mb-2">The table was changed meanwhile: {listed(changedMeanwhile(on, base))}. Your draft is kept, but it was made on the table as it was.</p>
        <div className="flex flex-wrap gap-1.5"><button className="btn-primary" onClick={carry}>Carry my changes over</button><button onClick={discard}>Discard my changes</button></div></div>}
      {err && !moved && <div className="text-del whitespace-pre-wrap mb-3" role="alert">{err}</div>}
      {note && <div className="text-del whitespace-pre-wrap wrap-anywhere mb-3" role="alert">{note}</div>}
      {failed && <div className="text-del mb-3" role="alert">The {failed} of this table could not be read, so they are not shown here: {msg(idxQ.error ?? fkQ.error ?? trgQ.error)}</div>}
      <dl className={FACTS}>
        <div className={FACT}><dt>Name</dt><dd><input className="[field-sizing:content] min-w-[220px] max-w-[min(48ch,60vw)]" aria-label="Table name" value={d.name} title={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></dd></div>
        {!creating && <div className={FACT}><dt>Kind</dt><dd>{obj.Kind}</dd></div>}
        {!creating && total && <div className={FACT}><dt>Rows</dt><dd className="font-mono text-small">{total.exact ? '' : '~'}{total.n.toLocaleString()}</dd></div>}
      </dl>
      <h4 className={H}>Columns</h4>
      <div className={FRAME}><table className={EDIT}><thead><tr>{reorder && <th aria-label="Order" colSpan={2} />}<th>Name</th><th>Type</th><th className={CENTER}>Null</th><th>Default</th><th className={CENTER}>PK</th><th>Extra</th><th aria-label="Actions" /></tr></thead><tbody>
        {d.cols.map((c, i) => (
          <tr key={i} aria-selected={selected === c.orig && !!c.orig} className={`${struck(c.gone)} ${selected === c.orig && c.orig ? 'bg-tint' : 'hover:bg-hover'} ${dragFrom >= 0 && dragFrom !== i ? 'outline-dashed outline-1 outline-rule-2 -outline-offset-1' : ''}`}
            onDragOver={(e) => { if (dragFrom >= 0) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); const from = dragFrom; setDragFrom(-1); if (from >= 0) move(from, i) }} onFocusCapture={() => { focus('columns', i)(); if (c.orig) onSelect?.(c.orig) }}>
            {reorder && <td className="cursor-grab text-ink-3">
              <span className="px-1.5" draggable role="img" aria-label={`Drag ${c.name} to reorder`} title="Drag to move the column" onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.name); setDragFrom(i) }} onDragEnd={() => setDragFrom(-1)}>⠿</span></td>}
            {reorder && <td>
              <button className="btn-ghost btn-icon" disabled={i === 0} data-move={`up${i}`} aria-label={`Move ${c.name} up`} onClick={() => { next.current = `[data-move="${i > 1 ? 'up' : 'down'}${i - 1}"]`; move(i, i - 1) }}><Icon n="caret" size={12} className="rotate-180" /></button>
              <button className="btn-ghost btn-icon" disabled={i === d.cols.length - 1} data-move={`down${i}`} aria-label={`Move ${c.name} down`} onClick={() => { next.current = `[data-move="${i < d.cols.length - 2 ? 'down' : 'up'}${i + 1}"]`; move(i, i + 1) }}><Icon n="caret" size={12} /></button></td>}
            <td className="relative">{c.pk && <Icon n="key" size={8} className="absolute left-[9px] top-[9px] text-accent-ink" />}<input className={`${IN} ${c.pk ? 'pl-[21px]' : ''}`} aria-label={`Column ${i + 1} name`} value={c.name} title={c.name} disabled={c.gone} onChange={(e) => setCol(i, { name: e.target.value })} /></td>
            <td><input className={`${IN} text-ink-2`} aria-label={`Column ${i + 1} type`} list={`types-${sid}`} value={c.type} title={c.type} disabled={c.gone} onChange={(e) => setCol(i, { type: e.target.value })} /></td>
            <td><input type="checkbox" aria-label={`Column ${i + 1} allows NULL`} checked={c.nullable} disabled={c.gone} onChange={(e) => setCol(i, { nullable: e.target.checked })} /></td>
            <td><input className={IN} aria-label={`Column ${i + 1} default`} list={`defaults-${sid}`} placeholder="none" value={c.def} title={c.def} disabled={c.gone} onChange={(e) => setCol(i, { def: e.target.value })} /></td>
            <td><input type="checkbox" aria-label={`Column ${i + 1} is part of the primary key`} checked={c.pk} disabled={c.gone} onChange={(e) => setCol(i, { pk: e.target.checked })} /></td>
            <td><input className={IN} aria-label={`Column ${i + 1} extra`} value={c.extra} title={c.extra} disabled={c.gone} onChange={(e) => setCol(i, { extra: e.target.value })} /></td>
            <td><Del g={c.gone} what={`column ${c.name}`} onClick={() => setD({ ...d, cols: drop(d.cols, i) })} /></td>
          </tr>))}
      </tbody></table></div>
      <button className={ADD} onClick={addCol}><Icon n="plus" />Add column</button>
      {caps.Indexes && <>
        <h4 id="sec-indexes" className={H}>Indexes</h4>
        {d.idx.length === 0 ? <p className={NONE}>{loaded && !idxQ.isError ? 'This table has no indexes.' : '…'}</p> : <div className={FRAME}><table className={EDIT}><thead><tr><th>Name</th><th>Columns</th><th className={CENTER}>Unique</th><th>Algorithm</th><th>Condition</th><th aria-label="Actions" /></tr></thead><tbody>
          {d.idx.map((x, i) => (
            <tr key={i} className={struck(x.gone)} onFocusCapture={focus('indexes', i)}>
              <td><input className={IN} aria-label={`Index ${i + 1} name`} value={x.name} title={x.name} disabled={x.gone} onChange={(e) => setIdx(i, { name: e.target.value })} /></td>
              <td><input className={IN} aria-label={`Index ${i + 1} columns`} placeholder="a, b" value={x.cols} title={x.cols} disabled={x.gone} onChange={(e) => setIdx(i, { cols: e.target.value })} /></td>
              <td><input type="checkbox" aria-label={`Index ${i + 1} is unique`} checked={x.unique} disabled={x.gone} onChange={(e) => setIdx(i, { unique: e.target.checked })} /></td>
              <td><input className={`${IN} text-ink-2`} aria-label={`Index ${i + 1} algorithm`} placeholder="btree" value={x.algorithm} title={x.algorithm} disabled={x.gone} onChange={(e) => setIdx(i, { algorithm: e.target.value })} /></td>
              <td><input className={IN} aria-label={`Index ${i + 1} condition`} placeholder="WHERE …" value={x.condition} title={x.condition} disabled={x.gone} onChange={(e) => setIdx(i, { condition: e.target.value })} /></td>
              <td><Del g={x.gone} what={`index ${x.name}`} onClick={() => setD({ ...d, idx: drop(d.idx, i) })} /></td>
            </tr>))}
        </tbody></table></div>}
        <button className={ADD} onClick={addIdx}><Icon n="plus" />Add index</button>
      </>}
      {caps.ForeignKeys && <>
        <h4 id="sec-fks" className={H}>Foreign keys</h4>
        {d.fks.length === 0 ? <p className={NONE}>{loaded && !fkQ.isError ? 'This table has no foreign keys.' : '…'}</p> : <div className={FRAME}><table className={EDIT}><thead><tr><th>Name</th><th>Columns</th><th>References</th><th>Ref. columns</th><th>On update</th><th>On delete</th><th aria-label="Actions" /></tr></thead><tbody>
          {d.fks.map((x, i) => (
            <tr key={i} className={struck(x.gone)} onFocusCapture={focus('fks', i)}>
              <td><input className={IN_FK} aria-label={`Foreign key ${i + 1} name`} value={x.name} title={x.name} disabled={x.gone} onChange={(e) => setFk(i, { name: e.target.value })} /></td>
              <td><input className={IN_FK} aria-label={`Foreign key ${i + 1} columns`} placeholder="a, b" value={x.cols} title={x.cols} disabled={x.gone} onChange={(e) => setFk(i, { cols: e.target.value })} /></td>
              <td><input className={IN_FK} aria-label={`Foreign key ${i + 1} referenced table`} list={`tables-${sid}`} value={x.refTable} title={x.refTable} disabled={x.gone} onChange={(e) => setFk(i, { refTable: e.target.value })} /></td>
              <td><input className={IN_FK} aria-label={`Foreign key ${i + 1} referenced columns`} placeholder="id" value={x.refCols} title={x.refCols} disabled={x.gone} onChange={(e) => setFk(i, { refCols: e.target.value })} /></td>
              <td><Select className={PICK_FK} aria-label={`Foreign key ${i + 1} on update`} value={x.onUpdate || 'NO ACTION'} onChange={(v) => setFk(i, { onUpdate: v })} options={FK_ACTIONS} /></td>
              <td><Select className={PICK_FK} aria-label={`Foreign key ${i + 1} on delete`} value={x.onDelete || 'NO ACTION'} onChange={(v) => setFk(i, { onDelete: v })} options={FK_ACTIONS} /></td>
              <td><Del g={x.gone} what={`foreign key ${x.name || x.refTable}`} onClick={() => setD({ ...d, fks: drop(d.fks, i) })} /></td>
            </tr>))}
        </tbody></table></div>}
        <button className={ADD} onClick={addFk}><Icon n="plus" />Add foreign key</button>
      </>}
      {copyAs && <CopyAsDialog onPick={copyRows} onClose={() => setCopyAs(false)} />}
      {menu && <TabMenu x={menu.x} y={menu.y} label="Structure" onClose={() => setMenu(null)} items={items.map((it: MenuItem): [string, () => void, string?] => [it.label, () => act(it.action), whyNot(it)])} />}
      {!creating && caps.Triggers && <Triggers sid={sid} obj={obj} list={trgQ.data} notify={notify} onSql={onSql} />}
      </div>
    </div>
  )
}
