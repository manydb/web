import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Layer is the one place a floating menu renders: a portal to <body>, so it sits above every dialog, drawer and
// sticky header whatever its opener's stacking context, with a backdrop that swallows the outside click
// (the way the OS menus do, so nothing underneath is pressed by accident). It closes on that click, on a
// right-click outside, on Escape wherever the focus is, when the window loses focus or changes size, and on a page scroll.
let open = 0
export const layersOpen = () => open > 0 // a dialog under an open menu leaves Escape to the menu

export function Layer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const close = useRef(onClose); close.current = onClose
  useEffect(() => {
    open++
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current() } }
    const off = () => close.current()
    // a fixed menu would float away from its opener when the page scrolls; a scroll inside a menu is fine
    const scroll = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('.popover'))) close.current() }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', off)
    window.addEventListener('resize', off)
    // from the next frame on: the click that opened the menu may have scrolled its half hidden button into view, and that event is still to come
    const later = requestAnimationFrame(() => window.addEventListener('scroll', scroll, true))
    return () => { open--; cancelAnimationFrame(later); window.removeEventListener('keydown', key); window.removeEventListener('blur', off); window.removeEventListener('resize', off); window.removeEventListener('scroll', scroll, true) }
  }, [])
  // at() and atPoint() clamp with the width they were given; a CSS-sized menu that came out wider is pulled back inside here
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    box.current?.querySelectorAll<HTMLElement>('.popover').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.right > window.innerWidth - 4) el.style.left = `${Math.max(4, window.innerWidth - r.width - 4)}px`
    })
  })
  return createPortal(
    <div ref={box} className="contents">
      <div className="fixed inset-0 z-[70]" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }} aria-hidden />
      {children}
    </div>,
    document.body,
  )
}

// useReturnFocus puts the focus back where it was when the dialog or bar that uses it goes away. The element is read
// on the first render: in an effect, a field with autoFocus has taken the focus already. A dialog that replaces another
// one (Tab in the cell editor) goes back to where the first was opened from.
// A button that was disabled while its dialog was prepared ("Planning…") has lost the focus by then: lastFocus still knows it.
let lastFocus: Element | null = null
if (typeof document !== 'undefined') document.addEventListener('focusin', (e) => { lastFocus = e.target as Element }, true)
const focused = () => (document.activeElement && document.activeElement !== document.body ? document.activeElement : lastFocus)
type Return = { el: Element | null; up?: Return }
const returns: Return[] = []
export function useReturnFocus() {
  const [me] = useState<Return>(() => ({ el: focused(), up: returns[returns.length - 1] }))
  useEffect(() => {
    returns.push(me)
    return () => {
      returns.splice(returns.indexOf(me), 1)
      if (document.activeElement && document.activeElement !== document.body) return // something else has the focus by now
      let r: Return | undefined = me
      while (r && !r.el?.isConnected) r = r.up
      if (r?.el instanceof HTMLElement) r.el.focus()
    }
  }, [me])
}

// useKeepFocus: a form whose focused control is removed or disabled (Delete, Discard, a move to the top) gives the focus to
// the nearest one that is left, not to the page. Put the ref on the form; quiet = leave it alone for now (a request runs).
const CONTROLS = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])'
export function useKeepFocus<T extends HTMLElement>(quiet: boolean) {
  const box = useRef<T>(null), at = useRef<{ el: Element; all: HTMLElement[] } | null>(null)
  useEffect(() => {
    const el = box.current
    const on = (e: FocusEvent) => { at.current = { el: e.target as Element, all: [...el!.querySelectorAll<HTMLElement>(CONTROLS)] } }
    el?.addEventListener('focusin', on)
    return () => el?.removeEventListener('focusin', on)
  }, [])
  useEffect(() => {
    const was = at.current, now = document.activeElement
    if (quiet || !was || !box.current || lastFocus !== was.el || (now && now !== document.body && now !== was.el) || (was.el.isConnected && !was.el.matches(':disabled'))) return
    // outwards from where it was, over the neighbours of that time that are still there
    const l = was.all, i = l.indexOf(was.el as HTMLElement), ok = (x?: HTMLElement) => !!x?.isConnected && !x.matches(':disabled') && x.getClientRects().length > 0
    for (let d = 1; d < l.length; d++) for (const x of [l[i + d], l[i - d]]) if (ok(x)) return x.focus()
  })
  return box
}

// menuKeys: the arrow, Home and End keys of a menu panel move between its items (put it on the role=menu element).
export function menuKeys(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
  const l = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]:not(:disabled)')], i = l.indexOf(document.activeElement as HTMLElement)
  if (!l.length) return
  l[e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : e.key === 'ArrowDown' ? (i + 1) % l.length : (i - 1 + l.length) % l.length].focus()
  e.preventDefault(); e.stopPropagation()
}

// MENU is the panel of a menu inside a Layer: fixed to the viewport, above the backdrop.
// Its labels are interface text; an item that names a database object adds font-mono itself.
export const MENU = 'popover motion-safe:animate-pop fixed z-[71] overflow-auto p-1 text-body'

// at places a menu under an anchor (its opener's rectangle), flipping above it when the bottom of the window is near,
// and keeps it inside the window sideways. The menu grows from the corner that touches its opener.
export function at(r: { left: number; right: number; top: number; bottom: number }, opts: { width?: number; height?: number; alignRight?: boolean } = {}): CSSProperties {
  const w = opts.width ?? 240, h = opts.height ?? 260, gap = 4
  const left = Math.max(4, Math.min(opts.alignRight ? r.right - w : r.left, window.innerWidth - w - 4))
  const below = window.innerHeight - r.bottom
  const side = opts.alignRight ? 'right' : 'left'
  if (below < h && r.top > below) return { left, bottom: window.innerHeight - r.top + gap, maxHeight: r.top - gap - 4, transformOrigin: `bottom ${side}` }
  return { left, top: r.bottom + gap, maxHeight: below - gap - 4, transformOrigin: `top ${side}` }
}

// atPoint places a context menu at the pointer, kept inside the window. It is opened all day, so it does not animate in.
export function atPoint(x: number, y: number, opts: { width?: number; height?: number } = {}): CSSProperties {
  const w = opts.width ?? 240, h = Math.min(opts.height ?? 260, window.innerHeight * 0.8)
  return { left: Math.max(4, Math.min(x, window.innerWidth - w - 4)), top: Math.max(4, Math.min(y, window.innerHeight - h - 4)), maxHeight: 'calc(100vh - 8px)', animation: 'none' }
}
