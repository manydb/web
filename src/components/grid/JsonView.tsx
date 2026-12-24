// JsonView: documents pretty-printed and coloured (keys, strings, numbers, true/false/null), one block per document.
// Each document is one escaped HTML string. The text of all of them is in the page, so the browser's own search, a selection and a copy
// reach everything, but only the documents near the visible part are laid out and coloured: the colours are an element for each key
// and value, 400,000 on a page of 300 documents of 8 KB.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { reformat } from '../../utils/jsonText'
import { hasRtl } from '../../utils/bidi'

const TOKEN = /("[^"\\]*(?:\\.[^"\\]*)*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

const PLAIN = 4 << 20 // a longer document is not coloured: TOKEN throws when one string holds some millions of escapes

const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Same colours as the Tree view: keys dim, strings green, numbers / true / false / null amber.
// indent: pretty-print with that many spaces; null keeps the text as it is (grid cells).
export function colour(doc: string, indent: number | null = 2): string {
  const text = indent === null ? doc : reformat(doc, indent) ?? doc // not JSON: shown as it is
  if (text.length > PLAIN) return escaped(text)
  return escaped(text).replace(TOKEN, (m, str, colon) =>
    str ? (hasRtl(str) ? `<bdi class="${colon ? 'text-ink-2' : 'text-new'}">${str}</bdi>${colon ?? ''}` // a right-to-left key and its value must not change places
      : colon ? `<span class="text-ink-2">${str}</span>${colon}` : `<span class="text-new">${str}</span>`)
      : `<span class="text-edit">${m}</span>`)
}

// isJsonDoc: an object or array that parses (a plain string or number is not coloured). Long values are left plain.
export function isJsonDoc(v: string | null | undefined): v is string {
  if (!v || v.length > 20000) return false
  const t = v.trimStart()
  if (t[0] !== '{' && t[0] !== '[') return false
  try { JSON.parse(v); return true } catch { return false }
}

const FIRST = 150 // lines that are coloured at once, before the page knows what is visible: more than a screen shows

export function JsonView({ docs }: { docs: string[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  const list = useMemo(() => {
    let above = 0
    return docs.map((d) => { const text = reformat(d, 2) ?? d, lines = text.split('\n').length, first = above < FIRST; above += lines; return { text, lines, first } })
  }, [docs])
  return (
    <div ref={scroller} className="flex-1 min-h-30 overflow-auto px-5 py-[18px] text-small font-mono" data-ctx="json">
      {list.map((d, i) => <Doc key={i} {...d} scroller={scroller} />)}
    </div>
  )
}

function Doc({ text, lines, first, scroller }: { text: string; lines: number; first: boolean; scroller: RefObject<HTMLDivElement | null> }) {
  const [near, setNear] = useState(first)
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const el = box.current!
    const o = new IntersectionObserver((seen) => {
      const s = getSelection() // new contents would move an end of a selection that is in this document
      if (s && !s.isCollapsed && (el.contains(s.anchorNode) || el.contains(s.focusNode))) return
      setNear(seen[seen.length - 1].isIntersecting)
    }, { root: scroller.current, rootMargin: '600px 0px' })
    o.observe(el)
    return () => o.disconnect()
  }, [scroller])
  const html = useMemo(() => (near ? colour(text, null) : escaped(text)), [near, text])
  return <pre ref={box} className="m-0 max-w-[110ch] whitespace-pre-wrap [overflow-wrap:anywhere] pb-3 mb-3 border-b border-hair last:border-0 last:mb-0 last:pb-0 [content-visibility:auto]" style={{ containIntrinsicHeight: `auto ${lines}lh` }} dangerouslySetInnerHTML={{ __html: html }} />
}
