// The query builder tab: tables, columns, filters and sorting picked without writing SQL, with the SQL they make beside
// them. The engine writes the SQL (internal/querybuild), so it is the terminal's; the rows come through the query tab
// this sits in, so read only, masking, safe mode and the row limit apply as they do to typed SQL.
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import CodeMirror from '@uiw/react-codemirror'
import { StandardSQL, sql as sqlLang } from '@codemirror/lang-sql'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cmTheme } from './cmtheme'
import { sqlBidi } from './bidi'
import { QUIET, QueryTab } from './QueryTab'
import { api, qs, type Column as DbColumn, type DbObject, type Meta, type ObjRef, type SessionInfo } from '../../utils/api'
import { addFilter, at, emptyQuery, move, noValue, onText, removeFilter, removeTable, renameTable, setFilter, toggleColumn, valueHint, without, type On, type Query } from '../../utils/querybuild'
import { copyText } from '../../utils/copy'
import { msg } from '../shell/ui'
import { Icon } from '../shell/Icon'
import { removes } from '../shell/Layer'
import { Palette } from '../shell/Palette'
import { Select } from '../shell/Select'

type Info = { query: Query; columns: Record<string, DbColumn[]>; joins: Record<string, On[][]>; kinds: string[]; aggregates: string[]; operators: string[] }
type Written = { sql: string; warnings: string[]; error: string }

const ROW = 'flex items-center gap-1.5 max-[760px]:flex-wrap'
// a picker of a column, a function or an operator stands in a row with fields and looks like one: a well, in mono
const WELL = 'bg-canvas border-rule-2 hover:border-ink-3 font-mono text-small font-normal'
const ENDS = 'flex flex-none items-center gap-1.5 ml-auto' // the move and remove buttons of a row: they wrap as one, never one of them alone
const HAND = '\x00hand'
const id = (table: string, name: string) => `${table}\x00${name}`
const SQL_VIEW = [sqlLang({ dialect: StandardSQL }), sqlBidi, EditorState.readOnly.of(true), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': 'SQL of the query', tabindex: '0' })]

export function BuilderTab({ sid, info, meta, tabKey, first, initial, onQuery, shown, notify, onSql, onCancel, onDirty, onTx, onClose }: { sid: string; info: SessionInfo; meta: Meta; tabKey: string; first?: ObjRef; initial?: Query; onQuery: (q: Query) => void; shown?: boolean; notify: (m: string) => void; onSql: (text: string) => void; onCancel?: () => void; onDirty?: (dirty: boolean, lost?: number) => void; onTx?: (open: boolean) => void; onClose?: () => void }) {
  const [q, setQ] = useState<Query>(initial ?? emptyQuery)
  const now = useRef(q); now.current = q
  const [settled, setSettled] = useState(q) // the query the shown SQL is written for: a moment behind the typing
  useEffect(() => { onQuery(q); const t = setTimeout(() => setSettled(q), 150); return () => clearTimeout(t) }, [q])
  const [adding, setAdding] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const tables = useQuery({
    queryKey: ['builder-tables', sid, q.tables], enabled: q.tables.length > 0, placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api<Info>('POST', `/sessions/${sid}/builder/tables`, { query: { ...emptyQuery(), tables: q.tables } }, signal),
  })
  const writeSql = (query: Query) => api<Written>('POST', `/sessions/${sid}/builder/sql`, { query })
  const written = useQuery({ queryKey: ['builder-sql', sid, settled], enabled: settled.tables.length > 0, placeholderData: keepPreviousData, queryFn: () => writeSql(settled) })
  const out = q.tables.length ? written.data : undefined
  // what Run and Open in editor use: the SQL of the query as it is now, not the one still on screen
  const write = async () => {
    const r = await writeSql(now.current)
    if (r.error) throw new Error(r.error)
    return r.sql
  }
  const add = async (ref: ObjRef) => {
    try {
      for (;;) { // the answer is the whole list: when a table was added or removed meanwhile it is asked for again
        const was = now.current.tables
        const r = await api<Info>('POST', `/sessions/${sid}/builder/tables`, { query: { ...emptyQuery(), tables: was }, add: ref })
        if (now.current.tables !== was) continue
        now.current = { ...now.current, tables: r.query.tables }
        return setQ((c) => ({ ...c, tables: r.query.tables }))
      }
    } catch (e) { notify(msg(e)) }
  }
  const begun = useRef(false)
  useEffect(() => {
    if (initial || begun.current) return // a reload of the page
    begun.current = true
    if (first) void add(first)
    setTimeout(() => root.current?.querySelector<HTMLElement>('[data-part=tables] [data-add]')?.focus()) // after the menu it was opened from has given the focus back
  }, [])

  const cols = (alias: string) => tables.data?.columns[alias] ?? []
  const many = q.tables.length > 1
  const optsOf = (aliases: string[]) => aliases.flatMap((a) => cols(a).map((c) => ({ value: id(a, c.Name), label: many ? `${a}.${c.Name}` : c.Name })))
  const all = optsOf(q.tables.map((t) => t.alias))
  const rowsOf = q.tables[0]?.alias ?? ''
  // a new row takes the focus; a removed one gives it to the button that adds the next
  const focusRow = (section: string) => setTimeout(() => { const l = root.current?.querySelectorAll<HTMLElement>(`[data-part=${section}] [data-row]`); l?.[l.length - 1]?.querySelector<HTMLElement>('button, input')?.focus() })
  const removed = (e: MouseEvent, next: Query) => {
    const part = e.currentTarget.closest('[data-part]')
    setQ(next)
    setTimeout(() => part?.querySelector<HTMLElement>('[data-add]')?.focus())
  }
  const openInEditor = () => write().then((t) => { onSql(t); notify('What you change here does not go back to the builder') }, (e) => notify(msg(e)))

  // the function and the column of a row of Columns, Filters or Sorting; the column can also be the rows, to count them
  type Of = { table: string; name: string; agg: string }
  const pickers = (what: string, v: Of, set: (p: Of) => void) => <>
    <Select className={WELL} aria-label={`${what}: function`} title="Function" value={v.agg} onChange={(agg) => set({ table: v.table, name: v.name, agg })}
      options={v.name === '*' ? ['count'] : [{ value: '', label: 'No function' }, ...(tables.data?.aggregates ?? [])]} />
    <Select className={`${WELL} min-w-0 max-w-[32ch]`} aria-label={`${what}: column`} value={v.name ? id(v.table, v.name) : ''}
      onChange={(x) => { const [table, name] = x.split('\x00'); set({ table, name, agg: name === '*' ? 'count' : v.name === '*' ? '' : v.agg }) }}
      options={[...(v.name ? [] : [{ value: '', label: 'Choose a column' }]), ...all, { value: id(v.name === '*' ? v.table : rowsOf, '*'), label: 'rows' }]} />
  </>
  const x = (label: string, next: () => Query) => <button className="btn-ghost btn-icon flex-none text-ink-3 hover:text-del" aria-label={label} title={label} onClick={removes((e) => removed(e, next()))}><Icon n="x" /></button>
  const arrows = (what: string, i: number, n: number, go: (d: number) => Query) => <>
    <button className="btn-ghost btn-icon flex-none text-ink-3" aria-label={`Move ${what} up`} title="Move up" disabled={i === 0} onClick={() => setQ(go(-1))}><Icon n="caret" className="rotate-180" /></button>
    <button className="btn-ghost btn-icon flex-none text-ink-3" aria-label={`Move ${what} down`} title="Move down" disabled={i === n - 1} onClick={() => setQ(go(1))}><Icon n="caret" /></button>
  </>

  const joinOf = (i: number) => {
    const t = q.tables[i], keys = tables.data?.joins[t.alias] ?? []
    const known = keys.findIndex((on) => JSON.stringify(on) === JSON.stringify(t.on))
    const setOn = (on: On[]) => setQ({ ...q, tables: at(q.tables, i, { on }) })
    const mine = optsOf([t.alias]), above = optsOf(q.tables.slice(0, i).map((a) => a.alias))
    const choose = { value: '', label: 'Choose a column' }, blank: On = { column: '', ref: '', refColumn: '' }
    return <>
      <div className={ROW}>
        <span className="text-ink-2">on</span>
        <Select className={`${WELL} min-w-0`} aria-label={`Join ${t.alias} on`} value={!t.on.length ? '' : known >= 0 ? String(known) : HAND}
          onChange={(v) => setOn(v === '' ? [] : v === HAND ? [...t.on, blank] : keys[Number(v)])}
          options={[...keys.map((on, k) => ({ value: String(k), label: onText(on) })), { value: HAND, label: 'Choose columns' }, { value: '', label: 'Not joined (cross join)' }]} />
      </div>
      {t.on.length > 0 && known < 0 && <>
        {t.on.map((o, k) => (
          <div className={`${ROW} pl-5`} key={k}>
            <Select className={`${WELL} min-w-0`} aria-label={`Join pair ${k + 1}: column of ${t.alias}`} value={o.column ? id(t.alias, o.column) : ''} onChange={(v) => setOn(at(t.on, k, { column: v.split('\x00')[1] }))} options={[...(o.column ? [] : [choose]), ...mine]} />
            <span className="font-mono text-ink-2">=</span>
            <Select className={`${WELL} min-w-0`} aria-label={`Join pair ${k + 1}: column of another table`} value={o.ref ? id(o.ref, o.refColumn) : ''} onChange={(v) => { const [ref, refColumn] = v.split('\x00'); setOn(at(t.on, k, { ref, refColumn })) }} options={[...(o.ref ? [] : [choose]), ...above]} />
            {x(`Remove join pair ${k + 1}`, () => ({ ...q, tables: at(q.tables, i, { on: without(t.on, k) }) }))}
          </div>
        ))}
        <div className="pl-5"><button className="btn-ghost" onClick={() => setOn([...t.on, blank])}>Add a pair of columns</button></div>
      </>}
    </>
  }

  const steps = (
    <div className="flex-1 min-h-0 min-w-0 overflow-auto text-body">
      <Part name="Tables" part="tables">
        {q.tables.map((t, i) => (
          <div key={t.alias} role="group" aria-label={`Table ${t.alias}`} data-row className="flex flex-col gap-1.5 pb-2.5 mb-1 border-b border-hair">
            <div className={ROW}>
              {i > 0 && <Select className={WELL} aria-label={`How ${t.alias} is joined`} value={t.join || 'inner'} onChange={(join) => setQ({ ...q, tables: at(q.tables, i, { join }) })} options={(tables.data?.kinds ?? ['inner']).map((k) => ({ value: k, label: `${k} join` }))} />}
              <span className="min-w-0 truncate font-mono text-small font-medium" title={t.schema ? `${t.schema}.${t.name}` : t.name}>{t.name}</span><span className="text-ink-2">as</span>
              <Alias value={t.alias} onSet={(v) => { try { setQ(renameTable(q, i, v)); return true } catch (e) { notify(msg(e)); return false } }} />
              <span className="flex-1" />
              {x(`Remove ${t.alias} from the query`, () => removeTable(q, i))}
            </div>
            {i > 0 && joinOf(i)}
            <Ticks alias={t.alias} loading={tables.isFetching} columns={cols(t.alias)} on={new Set(q.columns.filter((c) => !c.agg && c.table === t.alias).map((c) => c.name))} onToggle={(name) => setQ(toggleColumn(q, t.alias, name))} />
          </div>
        ))}
        {!q.tables.length && <p className="m-0 text-ink-2">Add a table to start. The next ones are joined by their foreign keys.</p>}
        <div><button data-add onClick={() => setAdding(true)}>Add a table</button></div>
        {tables.error && <p role="alert" className="m-0 text-del">{msg(tables.error)}</p>}
      </Part>
      {q.tables.length > 0 && <>
        <Part name="Columns" part="columns" note={q.columns.length ? undefined : 'Every column. Tick columns above to show only those.'}>
          {q.columns.map((c, i) => (
            <div key={i} data-row className={ROW}>
              {pickers(`Column ${i + 1}`, c, (p) => setQ({ ...q, columns: at(q.columns, i, p) }))}
              <span className="text-ink-2">as</span>
              <input className="w-[18ch] min-w-0" aria-label={`Column ${i + 1}: alias`} placeholder="alias" value={c.as} onChange={(e) => setQ({ ...q, columns: at(q.columns, i, { as: e.target.value }) })} />
              <span className={ENDS}>
                {arrows(`column ${i + 1}`, i, q.columns.length, (d) => ({ ...q, columns: move(q.columns, i, d) }))}
                {x(`Remove column ${i + 1}`, () => ({ ...q, columns: without(q.columns, i) }))}
              </span>
            </div>
          ))}
          <div><button data-add onClick={() => { setQ({ ...q, columns: [...q.columns, { table: rowsOf, name: '*', agg: 'count', as: '' }] }); focusRow('columns') }}>Add a function</button></div>
        </Part>
        <Part name="Filters" part="filters">
          {q.groups.map((g, gi) => (
            <div key={gi} className="flex flex-col gap-1.5">
              {gi > 0 && <div><AndOr label="Between the groups" or={q.or} onSet={(or) => setQ({ ...q, or })} /></div>}
              <div role="group" aria-label={`Filter group ${gi + 1}`} className={`flex flex-col gap-1.5 ${q.groups.length > 1 ? 'border-l border-rule pl-2.5' : ''}`}>
                {g.filters.map((f, fi) => (
                  <div key={fi} data-row className={ROW}>
                    {fi > 0 && <AndOr label={`Inside group ${gi + 1}`} or={g.or} onSet={(or) => setQ({ ...q, groups: at(q.groups, gi, { or }) })} />}
                    {pickers('Filter', f, (p) => setQ(setFilter(q, gi, fi, p)))}
                    <Select className={WELL} aria-label="Operator" value={f.op} onChange={(op) => setQ(setFilter(q, gi, fi, { op }))} options={tables.data?.operators ?? [f.op]} />
                    {noValue(f.op) ? <span className="flex-1 min-w-0" /> : <input className="flex-1 min-w-[8ch]" aria-label="Filter value" placeholder={valueHint(f.op)} value={f.value} onChange={(e) => setQ(setFilter(q, gi, fi, { value: e.target.value }))} />}
                    {x('Remove this filter', () => removeFilter(q, gi, fi))}
                  </div>
                ))}
                {q.groups.length > 1 && gi < q.groups.length - 1 && <div><button className="btn-ghost" onClick={() => setQ(addFilter(q, gi))}>Add a filter to this group</button></div>}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            <button data-add onClick={() => { setQ(addFilter(q, Math.max(0, q.groups.length - 1))); focusRow('filters') }}>Add a filter</button>
            {q.groups.length > 0 && <button className="btn-ghost" onClick={() => { setQ(addFilter(q, q.groups.length)); focusRow('filters') }}>Add a group</button>}
          </div>
        </Part>
        <Part name="Sorting" part="sorting">
          {q.sort.map((s, i) => (
            <div key={i} data-row className={ROW}>
              {pickers(`Sorting ${i + 1}`, s, (p) => setQ({ ...q, sort: at(q.sort, i, p) }))}
              <Select look="choice" aria-label={`Sorting ${i + 1}: direction`} value={s.desc ? 'desc' : 'asc'} onChange={(v) => setQ({ ...q, sort: at(q.sort, i, { desc: v === 'desc' }) })} options={[{ value: 'asc', label: 'ascending' }, { value: 'desc', label: 'descending' }]} />
              <span className={ENDS}>
                {arrows(`sorting ${i + 1}`, i, q.sort.length, (d) => ({ ...q, sort: move(q.sort, i, d) }))}
                {x(`Remove sorting ${i + 1}`, () => ({ ...q, sort: without(q.sort, i) }))}
              </span>
            </div>
          ))}
          <div><button data-add onClick={() => { setQ({ ...q, sort: [...q.sort, { table: '', name: '', agg: '', desc: false }] }); focusRow('sorting') }}>Add a sorting</button></div>
        </Part>
        <Part name="Rows" part="rows">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={q.distinct} onChange={(e) => setQ({ ...q, distinct: e.target.checked })} />Distinct</label>
            <label className="flex items-center gap-1.5">Limit<input className="w-[10ch]" inputMode="numeric" placeholder="none" value={q.limit || ''} onChange={(e) => setQ({ ...q, limit: Number(e.target.value.replace(/\D/g, '').slice(0, 9)) })} /></label>
          </div>
        </Part>
      </>}
    </div>
  )
  const sqlPane = (
    <section aria-label="SQL" className="flex flex-col min-h-0 min-w-0 max-h-[45%] @min-[860px]:max-h-none @min-[860px]:w-[42%] flex-none border-t @min-[860px]:border-t-0 @min-[860px]:border-l border-rule bg-canvas">
      <div className="flex-1 min-h-0 overflow-auto text-body [&_.cm-line]:px-3!">
        {out?.sql ? <CodeMirror value={out.sql} theme={cmTheme} extensions={SQL_VIEW} editable={false} basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }} />
          : <p role="status" className="m-0 px-3 py-2.5 text-body text-ink-2">{out?.error ? `Not ready yet: ${out.error}.` : 'The SQL shows here as you build it.'}</p>}
        {out?.warnings.map((w) => <p key={w} role="status" className="m-0 px-3 py-1.5 text-body text-edit">{w}</p>)}
        {written.error && <p role="alert" className="m-0 px-3 py-1.5 text-del">{msg(written.error)}</p>}
      </div>
      <p className="flex-none m-0 px-3 py-1.5 border-t border-rule text-small text-ink-2">Open it in the editor to change it by hand. What you change there does not go back to the builder.</p>
    </section>
  )
  return <>
    <QueryTab sid={sid} info={info} meta={meta} tabKey={tabKey} initial="" shown={shown} notify={notify} onSql={onSql} onCancel={onCancel} onDirty={onDirty} onTx={onTx} onClose={onClose}
      built={{
        sql: out?.sql ?? '', write,
        above: <div ref={root} className="h-full @container"><div className="h-full flex flex-col @min-[860px]:flex-row">{steps}{sqlPane}</div></div>,
        tools: <div className="tool-group"><button disabled={!out?.sql} onClick={openInEditor} title="Put the SQL in a query tab, where it can be changed">Open in editor</button><button className={QUIET} disabled={!out?.sql} onClick={() => write().then((t) => copyText(t)).then(() => notify('Copied'), (e) => notify(msg(e)))}>Copy SQL</button></div>,
      }} />
    {adding && <AddTable sid={sid} info={info} onPick={add} onClose={() => setAdding(false)} />}
  </>
}

function Part({ name, part, note, children }: { name: string; part: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={name} data-part={part} className="flex flex-col gap-1.5 px-3 pt-3 pb-3.5 border-b border-rule">
      <h3 className="m-0 mb-0.5 text-body font-semibold">{name}{note && <span className="ml-2.5 text-small font-normal text-ink-2">{note}</span>}</h3>
      {children}
    </section>
  )
}

function AndOr({ label, or, onSet }: { label: string; or: boolean; onSet: (or: boolean) => void }) {
  return <Select className={WELL} aria-label={label} value={or ? 'or' : 'and'} onChange={(v) => onSet(v === 'or')} options={['and', 'or']} />
}

// Alias is taken on Enter or when the field is left, so a name that is taken for one letter on the way does not count.
function Alias({ value, onSet }: { value: string; onSet: (v: string) => boolean }) {
  const [text, setText] = useState(value)
  const set = () => { if (text !== value && !onSet(text)) setText(value) }
  return <input className="w-[18ch] min-w-0" aria-label={`Alias of ${value}`} value={text} onChange={(e) => setText(e.target.value)} onBlur={set} onKeyDown={(e) => { if (e.key === 'Enter') set(); else if (e.key === 'Escape') setText(value) }} />
}

// Ticks are the columns of one table; a wide table gets a box to filter them and scrolls on its own.
function Ticks({ alias, columns, on, loading, onToggle }: { alias: string; columns: DbColumn[]; on: Set<string>; loading: boolean; onToggle: (name: string) => void }) {
  const [find, setFind] = useState('')
  const shown = columns.filter((c) => c.Name.toLowerCase().includes(find.trim().toLowerCase()))
  if (!columns.length) return <p className="m-0 text-ink-2">{loading ? 'Reading its columns…' : 'Its columns could not be read.'}</p>
  return <>
    {columns.length > 20 && <label className="flex items-center gap-1.5 h-7 px-2 w-[24ch] max-w-full rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" aria-label={`Find a column of ${alias}`} placeholder={`Find in ${columns.length} columns`} value={find} onChange={(e) => setFind(e.target.value)} /></label>}
    <div role="group" aria-label={`Columns of ${alias}`} className="flex flex-wrap gap-x-4 gap-y-1 max-h-[156px] overflow-auto overscroll-contain font-mono text-small">
      {shown.map((c) => <label key={c.Name} className="flex items-center gap-1.5 whitespace-nowrap" title={`${c.Type}${c.PK ? ', primary key' : ''}`}><input type="checkbox" checked={on.has(c.Name)} onChange={() => onToggle(c.Name)} />{c.Name}</label>)}
      {!shown.length && <span className="font-sans text-body text-ink-2">No column matches.</span>}
    </div>
  </>
}

// AddTable searches the tables and views of the schema the session shows: a list of matches, so thousands stay quick.
function AddTable({ sid, info, onPick, onClose }: { sid: string; info: SessionInfo; onPick: (o: ObjRef) => void; onClose: () => void }) {
  const objs = useQuery({ queryKey: ['palette-objs', sid, info.database, info.schema], queryFn: () => api<DbObject[]>('GET', `/sessions/${sid}/objects` + qs({ schema: info.schema })), gcTime: 0 })
  return <Palette title="Add a table" placeholder="Tables and views" onClose={onClose} empty={objs.isLoading ? 'Reading the tables…' : objs.error ? msg(objs.error) : undefined}
    items={(objs.data ?? []).filter((o) => ['table', 'view', 'matview'].includes(o.Kind)).map((o) => ({ group: o.Kind, label: o.Name, detail: o.Schema, run: () => onPick({ Schema: o.Schema, Name: o.Name, Kind: o.Kind }) }))} />
}
