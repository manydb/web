// Query variables: values for the parameters of a query before it runs.
import { useRef, useState } from 'react'
import { Dialog } from '../shell/Dialogs'
import { Select } from '../shell/Select'
import { Sql } from '../shell/Sql'
import { ACTIONS, ROW, msg } from '../shell/ui'
import { FIELD, HINT, LABEL } from '../tools/form'

// what the server says of the parameters of a run: every name, and by statement when they are positional and several statements run
// and in full each statement that has some (a single one always), with the names they have in the run
export type Params = { params: string[]; byStatement?: { statement: string; params: string[] }[]; statements?: { statement: string; params: string[] }[] }

export const PARAM_FORMATS: [string, string][] = [['colon', ':name'], ['dollar', '$name'], ['at', '@name'], ['brace', '${name}'], ['mustache', '{{name}}'], ['question', '? (by position)']]

// format picker: overrides [editor] param_format for this run; changing it asks the server which parameters the text has in that spelling.
export function VariablesDialog({ sid, asked, verb, init, format: first_fmt, onFormat, onRun, onClose }: { sid: string; asked: Params; verb: 'Run' | 'Explain'; init: Record<string, string>; format: string; onFormat: (f: string) => Promise<Params>; onRun: (v: Record<string, string>, format: string, asked: Params) => void; onClose: () => void }) {
  const [of, setOf] = useState(asked), [format, setFormat] = useState(first_fmt), [err, setErr] = useState('')
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(asked.params.map((n) => [n, init[n] ?? ''])))
  const want = useRef(first_fmt) // the newest format asked for: a slower answer for an older pick is dropped
  const pick = async (f: string) => {
    setFormat(f); setErr(''); want.current = f
    try { const p = await onFormat(f); if (want.current !== f) return; setOf(p); setVals((v) => Object.fromEntries(p.params.map((x) => [x, v[x] ?? init[x] ?? '']))) } catch (e) { if (want.current === f) setErr(msg(e)) }
  }
  const names = of.params
  const field = (n: string) => <div key={n} className={ROW}><label className={`${LABEL} font-mono text-small truncate`} title={n}>{n}</label><input autoFocus={n === names[0]} className={FIELD} aria-label={n} value={vals[n] ?? ''} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} /></div>
  return (
    <Dialog title="Query parameters" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onRun(vals, format, of) }}>
        <div className={ROW}><label className={LABEL}>Format</label><Select className={FIELD} look="choice" aria-label="Parameter format" value={format} onChange={pick} options={PARAM_FORMATS.map(([value, label]) => ({ value, label }))} /></div>
        {names.length === 0 && <div className="text-ink-2 text-body">The text has no parameters in this format.</div>}
        {of.byStatement ? of.byStatement.map((s) => ( // each statement has its own ones
          <div key={s.params[0]} role="group" aria-label={s.statement}><div className="mt-4 mb-1 font-mono text-small text-ink-2 truncate" title={s.statement}><Sql sid={sid} text={s.statement} /></div>{s.params.map(field)}</div>
        )) : names.map(field)}
        <div className={HINT}>NULL and plain numbers (42, 3.5) are used as they are. Anything else is text, exactly as typed.</div>
        {err && <div className="text-del mt-1">{err}</div>}
        <div className={ACTIONS}><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={names.length === 0}>{verb}</button></div>
      </form>
    </Dialog>
  )
}
