// A component that throws while it is drawn is taken off the page with everything above it, up to the nearest boundary. So each part of the
// workspace (a tab, its grid, the dialogs, a side panel) has one: what failed says so in its own place, and the rest stays, with its changes.
import { Component, createRef, useEffect, useRef, type ReactNode } from 'react'
import { Dialog, focusInto } from './Dialogs'
import { ACTIONS } from './ui'

type FailedProps = { name: string; note?: string; error: unknown; again: () => void; onClose?: () => void; dialog?: boolean; className?: string; onFail?: () => void }

// Failed is what stands in the place of the part. onFail runs once, after the part's own cleanup.
export function Failed({ name, note, error, again, onClose, dialog, className = 'flex-1 px-8 py-14 text-title leading-normal', onFail }: FailedProps) {
  const told = useRef(false)
  useEffect(() => { if (!told.current) { told.current = true; onFail?.() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const said = <><p className="m-0 text-ink" role="alert">{name} could not be shown.{note && ` ${note}`}</p>
    <p className="mt-2 mb-0 font-mono text-small text-ink-2 whitespace-pre-wrap wrap-anywhere">{(error instanceof Error ? error.message : String(error)).slice(0, 1000)}</p></>
  if (dialog) return <Dialog title="Something went wrong" onClose={onClose ?? again}>{said}<div className={ACTIONS}><button onClick={again}>Try again</button><button className="btn-primary" onClick={onClose ?? again}>Close</button></div></Dialog>
  return <div className={`min-w-0 min-h-0 overflow-auto ${className}`}><div className="max-w-[56ch]">{said}<p className="mt-4 mb-0 flex flex-wrap gap-2">{onClose && <button onClick={onClose}>Close</button>}<button data-again onClick={again}>Try again</button></p></div></div>
}

// name: the part, as the message calls it ("The grid"). note: what became of the work in it. dialog: it opens over the page, so its message does too.
// onClose: takes the part away for good (closes the tab, forgets the open dialog). of: what the part shows; when that changes the part is tried again.
export class Boundary extends Component<Omit<FailedProps, 'error' | 'again'> & { of?: unknown; children: ReactNode }, { error?: { is: unknown }; tried?: boolean }> {
  state: { error?: { is: unknown }; tried?: boolean } = {}
  box = createRef<HTMLDivElement>() // around the part once it was tried again: Try again goes away with the focus it had, and what takes its place gets it
  held = false
  static getDerivedStateFromError(e: unknown) { return { error: { is: e } } } // in an object: anything can be thrown, undefined too
  again = () => this.setState({ error: undefined })
  retry = () => { this.held = !this.props.dialog; this.setState({ error: undefined, tried: !this.props.dialog }) } // a dialog takes the focus itself
  // the part came back, took the focus and failed later (the answer to its request was wrong again)
  getSnapshotBeforeUpdate(_: unknown, was: { error?: unknown }) { return !!this.state.error && !was.error && !!this.box.current?.contains(document.activeElement) }
  componentDidUpdate(was: { of?: unknown }, _: unknown, lost: boolean) {
    if (this.state.error && was.of !== this.props.of) return this.again()
    if (!this.held && !lost) return
    this.held = false
    const still = this.box.current?.querySelector<HTMLElement>('[data-again]') // it failed again: not Close, which stands before it
    still ? still.focus() : focusInto(this.box.current)
  }
  render() {
    const { children, onClose, of: _, ...p } = this.props, { error, tried } = this.state
    const now = error ? <Failed {...p} error={error.is} again={this.retry} onClose={onClose && (() => { onClose(); this.again() })} /> : children
    return tried ? <div ref={this.box} className="contents">{now}</div> : now
  }
}
