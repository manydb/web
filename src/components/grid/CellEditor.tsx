import { useEffect, useMemo, useRef, useState } from 'react'
import { type Val, saveBlob } from '../../utils/api'
import { Dialog, ask, confirm } from '../shell/Dialogs'
import { LongText } from '../parts'
import { Tree } from './Tree'
import { colour } from './JsonView'
import { CELL_FULL, MAX_FILE, base64Of, bytesOfHex, hexOfBytes, isBinCell, isLarge, openInWindow, sniff, textOf } from '../../utils/binary'
import { LargeValue } from './LargeValue'
import { reformat } from '../../utils/jsonText'
import { keepBreaks } from '../../utils/lineBreaks'
import { draw, geomOf } from '../../utils/wkb'
import { isCutGeom } from '../../utils/geom'
import { manyLines } from '../../utils/failure'
import { hardToType, sqlParts } from '../../utils/bidi'
import { markOrder } from '../../utils/visible'
import { ACTIONS } from '../shell/ui'

export type CellTarget = { row: string; col: string; readOnly?: boolean }

const START = 64 << 10 // bytes of a large binary value that its Text view reads

const pretty = (t: string) => {
  const s = t.trim()
  return (s.length > 1 && (s[0] === '{' || s[0] === '[') ? reformat(s, 2) : null) ?? t
}

// note says why the cell cannot be edited right now
type Props = { col: string; value: string | null; readOnly?: boolean; note?: string; onDone: (v: Val | undefined, move?: 1 | -1) => void; imagePreview?: boolean; geom?: string /* the text of a geometry, as the engine writes it */ }

// CellEditor opens one cell. A large value shows its start, size and type (LargeValue), and all of it only when it is asked for.
// The value may change under it, when the rows are read again: the new one shows while nothing was typed; after that the editor stays as it is.
export function CellEditor(given: Props) {
  const touched = useRef(false), [at, setAt] = useState({ value: given.value, n: 0 })
  if (at.value !== given.value && !touched.current) setAt({ value: given.value, n: at.n + 1 })
  const p = { ...given, value: at.value }
  const [all, setAll] = useState(false)
  const [file, setFile] = useState<string | null>(null) // the value of a large file loaded into a cell with a small one
  const large = isLarge(p.value)
  if (file !== null || (large && !all)) return <LargeValue key={at.n} {...p} touched={touched} loaded={file} onAll={large && p.value!.length <= CELL_FULL ? () => setAll(true) : undefined} />
  return <Editor key={at.n} {...p} touched={touched} large={large} onLarge={setFile} />
}

// Editor is the popover for one cell: long text and JSON documents do not fit in a grid cell.
// Ctrl/Cmd+Enter saves, Esc cancels. JSON opens pretty-printed; saving unchanged text is a no-op.
// Text / Hex switches the view (hex is editable); binary bytes show as UTF-8 text, read-only.
// move: the Tab key saved the cell and wants the editor on the next (1) or previous (-1) cell
// large: a large value of which all was asked for
function Editor({ col, value, readOnly, note, onDone, imagePreview = true, geom, large, onLarge, touched }: Props & { large: boolean; touched: { current: boolean }; onLarge: (v: string) => void }) {
  const [imgBad, setImgBad] = useState(false) // the bytes look like an image (magic number) but the browser cannot decode them
  const [forceBin, setForceBin] = useState(false) // a binary file was loaded into a cell that held text
  const origBin = useMemo(() => isBinCell(value), [value]), bin = origBin || forceBin
  const orig = useMemo(() => (value === null ? new Uint8Array() : origBin ? bytesOfHex(value.slice(2))! : new TextEncoder().encode(value)), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const origHex = useMemo(() => hexOfBytes(orig), [orig]) // once: a 1 MB value would cost it again on every key
  const start = useMemo(() => (value === null || origBin ? '' : pretty(value)), [value, origBin])
  const [text, setText] = useState(start)
  const [base, setBase] = useState(start) // what the text box started from (the value, a loaded file, edited hex): it knows the line breaks
  const typed = keepBreaks(base, text)
  const [jsonLike] = useState(() => /^\s*[{[]/.test(start)) // decided on open, so the colours stay while a bracket is half typed
  const layer = useRef<HTMLDivElement>(null)
  const media = useMemo(() => (origBin && imagePreview ? sniff(orig) : null), [value, imagePreview]) // eslint-disable-line react-hooks/exhaustive-deps
  const geo = useMemo(() => (geom !== undefined ? geomOf(value) : null), [value, geom])
  const drawing = useMemo(() => (geo ? draw(geo.geom) : null), [geo])
  const [wkt, setWkt] = useState(geom ?? ''), wktEdits = geom !== undefined && !readOnly && !isCutGeom(geom), wktDirty = wktEdits && wkt !== geom // the engine turns it into bytes
  const [mode, setMode] = useState<'text' | 'hex' | 'tree' | 'base64' | 'image' | 'wkt' | 'map'>(media?.kind === 'image' ? 'image' : wktEdits ? 'wkt' : drawing ? 'map' : large && origBin ? 'hex' : 'text')
  const [imgUrl, setImgUrl] = useState('')
  useEffect(() => { // the image is a blob URL made from the cell's bytes, revoked when the dialog goes
    if (media?.kind !== 'image') return
    const u = URL.createObjectURL(new Blob([orig as BlobPart], { type: media.mime })); setImgUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [media]) // eslint-disable-line react-hooks/exhaustive-deps
  const openPdf = () => { const u = URL.createObjectURL(new Blob([orig as BlobPart], { type: 'application/pdf' })); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60_000) }
  const isJson = !bin && jsonLike // the toolbar is decided on open too: its buttons must not come and go under the pointer while JSON is typed
  const [hex, setHex] = useState(origHex)
  const hexBytes = useMemo(() => bytesOfHex(hex), [hex])
  const badHex = mode !== 'hex' ? '' : !hexBytes ? 'Hex needs pairs of 0-9 a-f.' : !bin && textOf(hexBytes) === null ? 'These bytes are not UTF-8 text, and this cell holds text.' : ''
  const hexDirty = hex !== origHex || forceBin
  touched.current = wktDirty || hexDirty || typed !== start
  // invalid sequences become U+FFFD. Of a large value only the start is read: laying out megabytes of what is no text takes minutes
  const decoded = (b: Uint8Array) => new TextDecoder().decode(large ? b.subarray(0, START) : b)
  const minify = (t: string) => reformat(t, 0) ?? t
  // a text cell has one value behind both views: what was typed in one is there in the other
  const view = (to: typeof mode) => {
    if (badHex || wktDirty) return
    if (!bin && to === 'hex' && mode !== 'hex') setHex(typed === start ? origHex : hexOfBytes(new TextEncoder().encode(typed)))
    if (!bin && mode === 'hex' && to !== 'hex') { const t = hexDirty ? textOf(hexBytes!)! : start; if (t !== typed) { setText(t); setBase(t) } }
    setMode(to)
  }
  const save = (move?: 1 | -1) => {
    if (mode === 'wkt') return onDone(wktDirty ? wkt : undefined, move)
    if (mode === 'hex' || bin) { // bytes are edited as hex; the other views of them only show
      if (badHex || !hexBytes) return
      if (!hexDirty) return onDone(undefined, move)
      return onDone(bin ? '\\x' + hexOfBytes(hexBytes, '') : textOf(hexBytes)!, move)
    }
    onDone(typed === start ? undefined : typed, move)
  }
  // Escape and Cancel say no to the edit, as in the terminal; a click beside the dialog may be a slip, so it asks before typed text goes
  const outside = async () => { if ((mode === 'wkt' ? wktDirty : mode === 'hex' || bin ? hexDirty : typed !== start) && !(await confirm('Discard the changes to this cell?', undefined, 'Discard'))) return; onDone(undefined) }
  const preview = bin // a decoded view of bytes: read-only
  const shown = mode === 'hex' ? hex : mode === 'base64' ? base64Of(hexBytes ?? orig) : mode === 'wkt' ? wkt : preview ? decoded(hexBytes ?? orig) : text
  const coloured = mode === 'text' && jsonLike && shown.length < 200000 // JSON is drawn in colour behind the text box, which keeps the typing
  const readOnlyView = !!readOnly || mode === 'base64' || (mode === 'wkt' && !wktEdits) || (mode === 'text' && preview)
  const long = useMemo(() => { const t = preview ? shown : base; return mode !== 'text' ? '' : manyLines(t) ? 'high' : hardToType(t) ? (t.length > 700 || t.split('\n').length > 10 ? 'high' : 'low') : '' }, [mode, preview, preview ? shown : base]) // decided by what was opened, so the box does not change while it is typed in
  const [tall] = useState(() => start.length > 700 || start.split('\n').length > 10) // decided on open too: a short value gets a low box, a document a high one
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !readOnly && !badHex) { e.preventDefault(); save() }
    // shortcut: Tab always moves to the neighbouring cell, so a literal tab is typed by pasting it
    else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !readOnlyView && !badHex) { e.preventDefault(); save(e.shiftKey ? -1 : 1) }
  }
  const [refused, setRefused] = useState('')
  const load = async (f?: File) => { // "Load from file": text replaces the text, anything else becomes bytes
    if (!f) return
    const b = new Uint8Array(await f.arrayBuffer())
    const t = origBin ? null : textOf(b)
    if (t === null && b.length > MAX_FILE) return setRefused('That file is larger than 8 MB')
    setRefused(''); setWkt(geom ?? '')
    const v = t ?? '\\x' + hexOfBytes(b, '')
    if (isLarge(v)) return onLarge(v)
    if (t !== null) { setText(t); setBase(t); setMode('text'); setForceBin(false) } else {
      setForceBin(true); setHex(hexOfBytes(b)); setMode('hex')
    }
  }
  const saveFile = async () => {
    const bytes = wktDirty ? new TextEncoder().encode(wkt) : mode === 'hex' || bin ? hexBytes : new TextEncoder().encode(typed)
    if (!bytes) return
    const n = await ask('Save as', wktDirty ? 'cell.txt' : bin || mode === 'hex' ? 'cell.bin' : isJson ? 'cell.json' : 'cell.txt')
    if (n) saveBlob(new Blob([bytes as BlobPart]), n)
  }
  return (
    <Dialog wide="mid" title={readOnly ? col : `Edit ${col}`} onClose={() => onDone(undefined)} onOutside={outside}>
      {note && <p className="m-0 mb-2 text-ink-2" role="status">{note}</p>}
      {value === null && <p className="m-0 mb-2 text-ink-2">This cell is NULL.</p>}
      <div className="flex items-center gap-2 mb-2.5 flex-wrap">
        <div role="group" aria-label="View" className="seg" title={wktDirty ? 'Save the change first: the other views show the stored value' : undefined}>
          <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'text'} onClick={() => view('text')}>{isJson ? 'Raw' : 'Text'}</button>
          {isJson && <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'tree'} onClick={() => view('tree')}>Tree</button>}
          <button disabled={wktDirty} aria-pressed={mode === 'hex'} onClick={() => view('hex')}>Hex</button>
          {bin && <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'base64'} onClick={() => view('base64')}>Base64</button>}
          {media?.kind === 'image' && <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'image'} onClick={() => view('image')}>Image</button>}
          {geom !== undefined && <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'wkt'} onClick={() => view('wkt')}>WKT</button>}
          {drawing && <button disabled={!!badHex || wktDirty} aria-pressed={mode === 'map'} onClick={() => view('map')}>Map</button>}
        </div>
        {media?.kind === 'pdf' && <button onClick={openPdf}>Open in viewer</button>}
        {mode === 'text' && isJson && !readOnly && <div role="group" aria-label="JSON" className="flex gap-1.5">
          <button onClick={() => setText(pretty(text))}>Pretty</button><button onClick={() => setText(minify(text))}>Minify</button></div>}
      </div>
      {mode === 'tree'
        ? <div className="min-h-[40vh] max-h-[60vh] overflow-auto overscroll-contain bg-canvas border border-rule rounded-lg px-3 py-2.5 text-body"><Tree docs={[text]} /></div>
        : mode === 'image'
          ? <div className="min-h-[40vh] max-h-[60vh] overflow-auto overscroll-contain bg-canvas border border-rule rounded-lg p-3 grid place-items-center">{imgBad ? <p className="m-0 text-ink-2">This value is not an image the browser can show.</p> : imgUrl && <img src={imgUrl} alt={`${col} (${media?.mime})`} className="max-w-full max-h-[56vh] object-contain" onError={() => setImgBad(true)} />}</div>
          : mode === 'map' && drawing
            ? <div className="min-h-[40vh] max-h-[60vh] bg-canvas border border-rule rounded-lg p-3 grid place-items-center">
              <svg role="img" aria-label={`Map of ${col}`} viewBox={drawing.viewBox} className="w-full h-[52vh]" preserveAspectRatio="xMidYMid meet">
                {drawing.polys.map((d, i) => <path key={'p' + i} d={d} fillRule="evenodd" fill="color-mix(in srgb, var(--accent) 25%, transparent)" stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
                {drawing.lines.map((d, i) => <path key={'l' + i} d={d} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                {drawing.points.map(([x, y], i) => <circle key={'c' + i} cx={x} cy={y} r={drawing.r} fill="var(--accent)" />)}
              </svg></div>
            : long ? <div className={`bg-canvas rounded-lg ${long === 'high' ? 'min-h-[50vh]' : ''}`} onKeyDownCapture={keys}><LongText low={long === 'low'} json={jsonLike} label={`Value of ${col}`} value={shown} readOnly={readOnlyView} onChange={setText} /></div>
            : <div className="relative bg-canvas rounded-lg">
              {/* the colours lie under the text field, which cannot set a word apart: the colours must not either */}
              {coloured && <div ref={layer} aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none [&_bdi]:[unicode-bidi:normal] font-mono text-body leading-[1.6] px-3 pt-2.5 pb-[26px] border border-transparent whitespace-pre" dangerouslySetInnerHTML={{ __html: colour(shown, null) + '\n' }} />}
              <textarea className={`block font-mono w-full rounded-lg ${tall ? 'min-h-[40vh]' : 'min-h-[min(250px,40vh)]'} max-h-[60vh] resize-y text-body leading-[1.6] px-3 py-2.5 bg-canvas${coloured ? ' relative !bg-transparent text-transparent caret-ink whitespace-pre overflow-auto' : ''}`} aria-label={`Value of ${col}`} dir={coloured ? undefined : 'auto'} value={shown} readOnly={readOnlyView} autoFocus spellCheck={false} wrap={coloured ? 'off' : undefined} onScroll={(e) => { const l = layer.current; if (l) { l.scrollTop = e.currentTarget.scrollTop; l.scrollLeft = e.currentTarget.scrollLeft } }}
              onChange={(e) => (mode === 'hex' ? setHex : mode === 'wkt' ? setWkt : setText)(e.target.value)}
              onKeyDown={keys} />
            </div>}
      {(badHex || refused) && <div role="alert" className="mt-2 text-del">{badHex || refused}</div>}
      <div className="flex items-center gap-1.5 flex-wrap mt-3">
        <button className="btn-ghost" onClick={saveFile}>Save to file…</button>
        <button className="btn-ghost" onClick={() => openInWindow(col, jsonLike && (mode === 'tree' || mode === 'text') ? sqlParts(markOrder(text), 'mongo') : markOrder(shown))} title="Show this value in a window of its own">Open in window</button>
        {!readOnly && <label className="inline-flex"><input type="file" className="sr-only peer" aria-label="Load from file" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} /><span className="btn-ghost border border-transparent rounded-md font-medium leading-5 cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-accent">Load from file…</span></label>}
        {!readOnly && <span className="ml-auto whitespace-nowrap text-ink-2 font-mono text-small">{mode !== 'wkt' && (mode === 'hex' || bin) ? `${hexBytes?.length ?? 0} bytes` : `${shown.length} characters`}</span>}
      </div>
      <div className={ACTIONS}>
        {!readOnly && <>
          <button onClick={() => onDone({ $: 'null' })}>Set NULL</button>
          <button onClick={() => onDone({ $: 'default' })}>Set DEFAULT</button>
          <button onClick={() => onDone({ $: 'empty' })}>Set empty</button>
        </>}
        <span className="flex-1" />
        <button onClick={() => onDone(undefined)} title="Esc">{readOnly ? 'Close' : 'Cancel'}</button>
        {!readOnly && <button className="btn-primary" disabled={!!badHex} onClick={() => save()} title="Ctrl+Enter, Tab saves and moves to the next cell">Save</button>}
      </div>
    </Dialog>
  )
}
