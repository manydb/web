// The cell editor for a value of more than CELL_MAX: its type, its size and its start. All of it is worked through only by what is pressed
// (an image, Save to file, Show all). To change it a file takes its place, or NULL, the default or an empty value.
import { useEffect, useMemo, useState } from 'react'
import { type Val, saveBlob } from '../../utils/api'
import { CELL_FULL, MAX_FILE, bytesOfHex, hexOfBytes, isBinCell, sizeText, sniff, startOf, textOf } from '../../utils/binary'
import { Dialog, ask, confirm } from '../shell/Dialogs'
import { ACTIONS } from '../shell/ui'

const TEXT = 20_000, BYTES = 4096 // what is shown of the start

type Props = { col: string; value: string | null; loaded: string | null; readOnly?: boolean; note?: string; imagePreview?: boolean; onDone: (v: Val | undefined) => void; onAll?: () => void; touched: { current: boolean } }

export function LargeValue({ col, value, loaded, readOnly, note, imagePreview = true, onDone, onAll, touched }: Props) {
  const [file, setFile] = useState(loaded) // the value of the file that was loaded; null = none
  touched.current = file !== null
  const v = file ?? value ?? ''
  const bin = useMemo(() => isBinCell(v), [v]), n = bin ? (v.length - 2) / 2 : v.length
  const head = useMemo(() => (bin ? bytesOfHex(v.slice(2, 2 + 2 * BYTES))! : new Uint8Array()), [v, bin])
  const media = bin ? sniff(head) : null, picture = media?.kind === 'image' && imagePreview
  const kind = media ? (media.kind === 'pdf' ? 'PDF' : `${media.mime.slice(6).toUpperCase()} image`) : bin ? 'Binary' : /^\s*[{[]/.test(v) ? 'JSON' : 'Text'
  const [picked, setPicked] = useState<'' | 'text' | 'hex' | 'image'>('')
  const mode = !bin ? 'text' : (picked === 'image' && !picture ? '' : picked) || (picture && n <= CELL_FULL ? 'image' : 'hex')
  const [err, setErr] = useState('')
  const blob = (type?: string) => new Blob([bin ? (bytesOfHex(v.slice(2)) as BlobPart) : v], { type })
  const [img, setImg] = useState(''), [imgBad, setImgBad] = useState(false)
  useEffect(() => { // revoked when another value or view takes its place
    if (mode !== 'image') return
    const u = URL.createObjectURL(blob(media!.mime)); setImg(u); setImgBad(false)
    return () => { URL.revokeObjectURL(u); setImg('') }
  }, [mode, v]) // eslint-disable-line react-hooks/exhaustive-deps
  const openPdf = () => { const u = URL.createObjectURL(blob(media!.mime)); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60_000) }
  const load = async (f?: File) => {
    if (!f) return
    const b = new Uint8Array(await f.arrayBuffer()), t = isBinCell(value) ? null : textOf(b)
    if (t === null && b.length > MAX_FILE) return setErr('That file is larger than 8 MB')
    setErr(''); setPicked(''); setFile(t ?? '\\x' + hexOfBytes(b, ''))
  }
  const saveFile = async () => {
    const name = await ask('Save as', 'cell.' + (media ? media.mime.split('/')[1].replace('jpeg', 'jpg') : bin ? 'bin' : kind === 'JSON' ? 'json' : 'txt'))
    if (name) saveBlob(blob(), name)
  }
  const save = () => onDone(file ?? undefined)
  const outside = async () => { if (file === null || (await confirm('Discard the changes to this cell?', undefined, 'Discard'))) onDone(undefined) }
  const shown = mode === 'hex' ? hexOfBytes(head) : bin ? new TextDecoder().decode(head) : startOf(v, TEXT)
  const all = bin ? n <= BYTES : v.length <= TEXT // a small file took the place of the value
  return (
    <Dialog wide="mid" title={readOnly ? col : `Edit ${col}`} onClose={() => onDone(undefined)} onOutside={outside}>
      {note && <p className="m-0 mb-2 text-ink-2" role="status">{note}</p>}
      <div className="flex items-center gap-2 mb-2.5 flex-wrap">
        {bin && <div role="group" aria-label="View" className="seg">
          {(['text', 'hex', ...(picture ? ['image' as const] : [])] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => setPicked(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}
        </div>}
        {media?.kind === 'pdf' && <button onClick={openPdf}>Open in viewer</button>}
        <span role="status">{file !== null && 'From the file: '}{kind}, <span className="font-mono text-small">{bin ? sizeText(n) : `${n.toLocaleString()} characters`}</span></span>
      </div>
      {mode === 'image'
        ? <div className="min-h-[40vh] max-h-[60vh] overflow-auto overscroll-contain bg-canvas border border-rule rounded-lg p-3 grid place-items-center">{imgBad ? <p className="m-0 text-ink-2">This value is not an image the browser can show.</p> : img && <img src={img} alt={`${col} (${media?.mime})`} className="max-w-full max-h-[56vh] object-contain" onError={() => setImgBad(true)} />}</div>
        : <textarea className="block font-mono w-full rounded-lg min-h-[40vh] max-h-[60vh] resize-y text-body leading-[1.6] px-3 py-2.5 bg-canvas" aria-label={all ? `Value of ${col}` : `Start of ${col}`} value={shown} readOnly autoFocus spellCheck={false}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !readOnly && file !== null) { e.preventDefault(); save() } }} />}
      {mode !== 'image' && !all && <p className="mt-2 mb-0 text-ink-2">Only the first {bin ? sizeText(BYTES) : `${TEXT.toLocaleString()} characters`} are shown. {onAll && file === null ? 'Show all takes a moment and can make the page slow.' : 'Save to file writes all of it.'}{!readOnly && file === null && ' To change it, load a file.'}</p>}
      {err && <div role="alert" className="mt-2 text-del">{err}</div>}
      <div className="flex items-center gap-1.5 flex-wrap mt-3">
        <button className="btn-ghost" onClick={saveFile}>Save to file…</button>
        {!readOnly && <label className="inline-flex"><input type="file" className="sr-only peer" aria-label="Load from file" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} /><span className="btn-ghost border border-transparent rounded-md font-medium leading-5 cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-accent">Load from file…</span></label>}
        {onAll && file === null && <button className="btn-ghost" onClick={onAll}>{readOnly ? 'Show all' : 'Show all and edit'}</button>}
      </div>
      <div className={ACTIONS}>
        {!readOnly && <>
          <button onClick={() => onDone({ $: 'null' })}>Set NULL</button>
          <button onClick={() => onDone({ $: 'default' })}>Set DEFAULT</button>
          <button onClick={() => onDone({ $: 'empty' })}>Set empty</button>
        </>}
        <span className="flex-1" />
        <button onClick={() => onDone(undefined)} title="Esc">{readOnly ? 'Close' : 'Cancel'}</button>
        {!readOnly && <button className="btn-primary" disabled={file === null} onClick={save} title="Ctrl+Enter">Save</button>}
      </div>
    </Dialog>
  )
}
