import { useEffect, useMemo, useRef, useState } from 'react'
import { type Val, saveBlob } from '../../utils/api'
import { Dialog, ask } from '../shell/Dialogs'
import { LongText } from '../parts'
import { Tree } from './Tree'
import { colour } from './JsonView'
import { base64Of, openInWindow, sniff } from '../../utils/binary'
import { reformat } from '../../utils/jsonText'
import { keepBreaks } from '../../utils/lineBreaks'
import { draw, geomOf, wkt } from '../../utils/wkb'
import { manyLines } from '../../utils/failure'
import { ACTIONS } from '../shell/ui'

export type CellTarget = { row: string; col: string; readOnly?: boolean }

const pretty = (t: string) => {
  const s = t.trim()
  return (s.length > 1 && (s[0] === '{' || s[0] === '[') ? reformat(s, 2) : null) ?? t
}

// Binary cells arrive as \x<hex> (db.FormatValue); everything else is text.
const isBin = (v: string | null) => v !== null && /^\\x([0-9a-f]{2})*$/i.test(v)
const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ')
const utf8 = (b: Uint8Array) => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b) } catch { return null } } // null = not text
const bytesOf = (hex: string) => { const h = hex.replace(/\s+/g, ''); return /^([0-9a-f]{2})*$/i.test(h) ? Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16)) : null }

// CellEditor is the popover for one cell: long text and JSON documents do not fit in a grid cell.
// Ctrl/Cmd+Enter saves, Esc cancels. JSON opens pretty-printed; saving unchanged text is a no-op.
// Text / Hex switches the view (hex is editable); binary bytes show as UTF-8 text, read-only.
// move: the Tab key saved the cell and wants the editor on the next (1) or previous (-1) cell
export function CellEditor({ col, value, readOnly, onDone, imagePreview = true, decodeSpatial = true }: { col: string; value: string | null; readOnly?: boolean; onDone: (v: Val | undefined, move?: 1 | -1) => void; imagePreview?: boolean; decodeSpatial?: boolean }) {
  const [imgBad, setImgBad] = useState(false) // the bytes look like an image (magic number) but the browser cannot decode them
  const [forceBin, setForceBin] = useState(false) // a binary file was loaded into a cell that held text
  const origBin = useMemo(() => isBin(value), [value]), bin = origBin || forceBin
  const orig = useMemo(() => (value === null ? new Uint8Array() : origBin ? bytesOf(value.slice(2))! : new TextEncoder().encode(value)), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  const origHex = useMemo(() => hexOf(orig), [orig]) // once: a 1 MB value would cost it again on every key
  const start = useMemo(() => (value === null || origBin ? '' : pretty(value)), [value, origBin])
  const [text, setText] = useState(start)
  const [base, setBase] = useState(start) // what the text box started from (the value, a loaded file, edited hex): it knows the line breaks
  const typed = keepBreaks(base, text)
  const [jsonLike] = useState(() => /^\s*[{[]/.test(start)) // decided on open, so the colours stay while a bracket is half typed
  const layer = useRef<HTMLDivElement>(null)
  const media = useMemo(() => (origBin && imagePreview ? sniff(orig) : null), [value, imagePreview]) // eslint-disable-line react-hooks/exhaustive-deps
  const geo = useMemo(() => (decodeSpatial ? geomOf(value) : null), [value, decodeSpatial])
  const drawing = useMemo(() => (geo ? draw(geo.geom) : null), [geo])
  const [mode, setMode] = useState<'text' | 'hex' | 'tree' | 'base64' | 'image' | 'wkt' | 'map'>(media?.kind === 'image' ? 'image' : drawing ? 'map' : 'text')
  const [imgUrl, setImgUrl] = useState('')
  useEffect(() => { // the image is a blob URL made from the cell's bytes, revoked when the dialog goes
    if (media?.kind !== 'image') return
    const u = URL.createObjectURL(new Blob([orig as BlobPart], { type: media.mime })); setImgUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [media]) // eslint-disable-line react-hooks/exhaustive-deps
  const openPdf = () => { const u = URL.createObjectURL(new Blob([orig as BlobPart], { type: 'application/pdf' })); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60_000) }
  const isJson = !bin && jsonLike // the toolbar is decided on open too: its buttons must not come and go under the pointer while JSON is typed
  const [hex, setHex] = useState(origHex)
  const hexBytes = useMemo(() => bytesOf(hex), [hex])
  const badHex = mode !== 'hex' ? '' : !hexBytes ? 'Hex needs pairs of 0-9 a-f.' : !bin && utf8(hexBytes) === null ? 'These bytes are not UTF-8 text, and this cell holds text.' : ''
  const hexDirty = hex !== origHex || forceBin
  const decoded = (b: Uint8Array) => new TextDecoder().decode(b) // invalid sequences become U+FFFD
  const minify = (t: string) => reformat(t, 0) ?? t
  // a text cell has one value behind both views: what was typed in one is there in the other
  const view = (to: typeof mode) => {
    if (badHex) return
    if (!bin && to === 'hex' && mode !== 'hex') setHex(typed === start ? origHex : hexOf(new TextEncoder().encode(typed)))
    if (!bin && mode === 'hex' && to !== 'hex') { const t = hexDirty ? utf8(hexBytes!)! : start; if (t !== typed) { setText(t); setBase(t) } }
    setMode(to)
  }
  const save = (move?: 1 | -1) => {
    if (mode === 'hex' || bin) { // bytes are edited as hex; the other views of them only show
      if (badHex || !hexBytes) return
      if (!hexDirty) return onDone(undefined, move)
      return onDone(bin ? '\\x' + Array.from(hexBytes, (x) => x.toString(16).padStart(2, '0')).join('') : utf8(hexBytes)!, move)
    }
    onDone(typed === start ? undefined : typed, move)
  }
  const preview = bin // a decoded view of bytes: read-only
  const shown = mode === 'hex' ? hex : mode === 'base64' ? base64Of(hexBytes ?? orig) : mode === 'wkt' ? (geo ? wkt(geo) : '') : preview ? decoded(hexBytes ?? orig) : text
  const coloured = mode === 'text' && jsonLike && shown.length < 200000 // JSON is drawn in colour behind the text box, which keeps the typing
  const readOnlyView = !!readOnly || mode === 'base64' || mode === 'wkt' || (mode === 'text' && preview)
  const long = useMemo(() => mode === 'text' && manyLines(preview ? shown : base), [mode, preview, preview ? shown : base]) // decided by what was opened, so the box does not change while it is typed in
  const [tall] = useState(() => start.length > 700 || start.split('\n').length > 10) // decided on open too: a short value gets a low box, a document a high one
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !readOnly && !badHex) { e.preventDefault(); save() }
    // shortcut: Tab always moves to the neighbouring cell, so a literal tab is typed by pasting it
    else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !readOnlyView && !badHex) { e.preventDefault(); save(e.shiftKey ? -1 : 1) }
  }
  const toHex = (b: Uint8Array) => hexOf(b)
  const load = async (f?: File) => { // "Load from file": text replaces the text, anything else becomes bytes
    if (!f) return
    const b = new Uint8Array(await f.arrayBuffer())
    const t = utf8(b)
    if (t !== null && !origBin) { setText(t); setBase(t); setMode('text'); setForceBin(false) } else {
      if (b.length > 8 << 20) return
      setForceBin(true); setHex(toHex(b)); setMode('hex')
    }
  }
  const saveFile = async () => {
    const bytes = mode === 'hex' || bin ? hexBytes : new TextEncoder().encode(typed)
    if (!bytes) return
    const n = await ask('Save as', bin || mode === 'hex' ? 'cell.bin' : isJson ? 'cell.json' : 'cell.txt')
    if (n) saveBlob(new Blob([bytes as BlobPart]), n)
  }
  return (
    <Dialog wide="mid" title={readOnly ? col : `Edit ${col}`} onClose={() => onDone(undefined)}>
      {value === null && <p className="m-0 mb-2 text-ink-2">This cell is NULL.</p>}
      <div className="flex items-center gap-2 mb-2.5 flex-wrap">
        <div role="group" aria-label="View" className="seg">
          <button disabled={!!badHex} aria-pressed={mode === 'text'} onClick={() => view('text')}>{isJson ? 'Raw' : 'Text'}</button>
          {isJson && <button disabled={!!badHex} aria-pressed={mode === 'tree'} onClick={() => view('tree')}>Tree</button>}
          <button aria-pressed={mode === 'hex'} onClick={() => view('hex')}>Hex</button>
          {bin && <button disabled={!!badHex} aria-pressed={mode === 'base64'} onClick={() => view('base64')}>Base64</button>}
          {media?.kind === 'image' && <button disabled={!!badHex} aria-pressed={mode === 'image'} onClick={() => view('image')}>Image</button>}
          {geo && <button disabled={!!badHex} aria-pressed={mode === 'wkt'} onClick={() => view('wkt')}>WKT</button>}
          {drawing && <button disabled={!!badHex} aria-pressed={mode === 'map'} onClick={() => view('map')}>Map</button>}
        </div>
        {media?.kind === 'pdf' && <button onClick={openPdf}>Open in viewer</button>}
        {mode === 'text' && isJson && !readOnly && <div role="group" aria-label="JSON" className="flex gap-1.5">
          <button onClick={() => setText(pretty(text))}>Pretty</button><button onClick={() => setText(minify(text))}>Minify</button></div>}
      </div>
      {mode === 'tree'
        ? <div className="min-h-[40vh] max-h-[60vh] overflow-auto overscroll-contain bg-canvas border border-rule rounded-lg px-3 py-2.5 text-body"><Tree docs={[text]} /></div>
        : mode === 'image' && imgUrl
          ? <div className="min-h-[40vh] max-h-[60vh] overflow-auto overscroll-contain bg-canvas border border-rule rounded-lg p-3 grid place-items-center">{imgBad ? <p className="m-0 text-ink-2">This value is not an image the browser can show.</p> : <img src={imgUrl} alt={`${col} (${media?.mime})`} className="max-w-full max-h-[56vh] object-contain" onError={() => setImgBad(true)} />}</div>
          : mode === 'map' && drawing
            ? <div className="min-h-[40vh] max-h-[60vh] bg-canvas border border-rule rounded-lg p-3 grid place-items-center">
              <svg role="img" aria-label={`Map of ${col}`} viewBox={drawing.viewBox} className="w-full h-[52vh]" preserveAspectRatio="xMidYMid meet">
                {drawing.polys.map((d, i) => <path key={'p' + i} d={d} fillRule="evenodd" fill="color-mix(in srgb, var(--accent) 25%, transparent)" stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
                {drawing.lines.map((d, i) => <path key={'l' + i} d={d} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                {drawing.points.map(([x, y], i) => <circle key={'c' + i} cx={x} cy={y} r={drawing.r} fill="var(--accent)" />)}
              </svg></div>
            : long ? <div className="bg-canvas min-h-[50vh] rounded-lg" onKeyDownCapture={keys}><LongText label={`Value of ${col}`} value={shown} readOnly={readOnlyView} onChange={setText} /></div>
            : <div className="relative bg-canvas rounded-lg">
              {coloured && <div ref={layer} aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none font-mono text-body leading-[1.6] px-3 pt-2.5 pb-[26px] border border-transparent whitespace-pre" dangerouslySetInnerHTML={{ __html: colour(shown, null) + '\n' }} />}
              <textarea className={`block font-mono w-full rounded-lg ${tall ? 'min-h-[40vh]' : 'min-h-[min(250px,40vh)]'} max-h-[60vh] resize-y text-body leading-[1.6] px-3 py-2.5 bg-canvas${coloured ? ' relative !bg-transparent text-transparent caret-ink whitespace-pre overflow-auto' : ''}`} aria-label={`Value of ${col}`} value={shown} readOnly={readOnlyView} autoFocus spellCheck={false} wrap={coloured ? 'off' : undefined} onScroll={(e) => { const l = layer.current; if (l) { l.scrollTop = e.currentTarget.scrollTop; l.scrollLeft = e.currentTarget.scrollLeft } }}
              onChange={(e) => (mode === 'hex' ? setHex(e.target.value) : setText(e.target.value))}
              onKeyDown={keys} />
            </div>}
      {badHex && <div role="alert" className="mt-2 text-del">{badHex}</div>}
      <div className="flex items-center gap-1.5 flex-wrap mt-3">
        <button className="btn-ghost" onClick={saveFile}>Save to file…</button>
        <button className="btn-ghost" onClick={() => openInWindow(col, mode === 'tree' ? text : shown)} title="Show this value in a window of its own">Open in window</button>
        {!readOnly && <label className="inline-flex"><input type="file" className="sr-only peer" aria-label="Load from file" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} /><span className="btn-ghost border border-transparent rounded-md font-medium leading-5 cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-accent">Load from file…</span></label>}
        {!readOnly && <span className="ml-auto whitespace-nowrap text-ink-2 font-mono text-small">{mode === 'hex' || bin ? `${hexBytes?.length ?? 0} bytes` : `${shown.length} characters`}</span>}
      </div>
      <div className={ACTIONS}>
        {!readOnly && <>
          <button onClick={() => onDone({ $: 'null' })}>Set NULL</button>
          <button onClick={() => onDone({ $: 'default' })}>Set DEFAULT</button>
          <button onClick={() => onDone({ $: 'empty' })}>Set empty</button>
        </>}
        <span className="flex-1" />
        <button onClick={() => onDone(undefined)}>{readOnly ? 'Close' : 'Cancel'}</button>
        {!readOnly && <button className="btn-primary" disabled={!!badHex} onClick={() => save()} title="Ctrl+Enter, Tab saves and moves to the next cell">Save</button>}
      </div>
    </Dialog>
  )
}
