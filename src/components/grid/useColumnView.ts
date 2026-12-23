import { useLayoutEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { moved, type View } from '../../utils/columns'

// useColumnView is the part of the grid's width that is in view. It changes only when other columns have to be drawn, not with every
// scrolled pixel, and before the browser paints (flushSync), or the scroll would show an empty strip first.
export function useColumnView(scroller: RefObject<HTMLDivElement | null>): View {
  const [view, setView] = useState<View>({ left: 0, width: 0 })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    let last: View = { left: 0, width: 0 }
    const read = () => {
      const now = { left: el.scrollLeft, width: el.clientWidth }
      if (!now.width || !moved(last, now)) return false // no width: the tab is hidden, and keeps what it drew
      last = now
      return true
    }
    const look = () => { if (read()) flushSync(() => setView(last)) }
    if (read()) setView(last)
    el.addEventListener('scroll', look, { passive: true })
    const size = new ResizeObserver(look); size.observe(el)
    return () => { el.removeEventListener('scroll', look); size.disconnect() }
  }, [scroller])
  return view
}
