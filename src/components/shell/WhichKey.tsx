import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { display, panelKeys, type Binding } from '../../utils/keys'

const ROW = 'flex gap-2 items-center whitespace-nowrap min-w-0' // min-w-0 lets a long description truncate instead of overflowing the column
const HEAD = 'col-span-full text-caption font-semibold text-ink-3'

// WhichKey is the panel shown while the prefix is pending. The next key press closes it, so it cannot be scrolled by keyboard:
// it takes the room it needs, and keys that still do not fit are counted in its last line, as in the terminal.
export function WhichKey({ prefix, ctx, keys, help, supported }: { prefix: string; ctx: string; keys: Binding[]; help?: string; supported: (action: string) => boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(Infinity) // how many keys are drawn: all of them first, then what the box has room for
  useLayoutEffect(() => {
    const el = box.current!
    if (el.scrollHeight <= el.clientHeight) return
    const l = [...el.querySelectorAll<HTMLElement>('[data-key]')], end = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom) - l[0].offsetHeight - 4 // the last line goes there
    setFit(l.filter((x) => x.offsetTop + x.offsetHeight <= end).length)
  }, [])
  const { pane, global } = panelKeys(keys), usable = (l: typeof pane) => [...l].sort((a, b) => Number(supported(b.action)) - Number(supported(a.action)))
  const more = pane.length + global.length - fit
  const groups = [{ title: ctx[0].toUpperCase() + ctx.slice(1), list: usable(pane).slice(0, fit) }, { title: 'Global', list: usable(global).slice(0, Math.max(0, fit - pane.length)) }]
  return (
    <div ref={box} className="popover fixed right-3 bottom-3 z-[45] w-[min(1240px,calc(100vw-24px))] grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-[18px] gap-y-[3px] px-3.5 py-3 max-h-[calc(100vh-24px)] overflow-hidden text-small" role="status" aria-label="Keys after the prefix">
      <div className={HEAD}><kbd>{display(prefix)}</kbd> then</div>
      {groups.map((g) => g.list.length > 0 && (
        <Fragment key={g.title}>
          <div className={`${HEAD} mt-1`}>{g.title}</div>
          {g.list.map((k) => (
            <div key={k.key} data-key className={`${ROW} ${supported(k.action) ? '' : 'text-ink-3'}`} title={k.desc}><kbd className={`shrink-0 ${supported(k.action) ? '' : 'text-ink-3'}`}>{k.key}</kbd><span className="truncate">{k.desc}</span></div>
          ))}
        </Fragment>
      ))}
      {more > 0 && <div className="col-span-full text-ink-2">… {more} more{help && <>: <kbd>{display(prefix)}</kbd> <kbd>{display(help)}</kbd> lists them all</>}</div>}
    </div>
  )
}
