// The one form pattern of the dialogs, beside ROW and ACTIONS in shell/ui.ts: a label in a fixed left column, the field
// beside it, and what has no label of its own (a check box, a hint) in line with the fields. On a phone the label goes above
// its field, as in the connection form and the settings: beside it, half the screen is left for the value.
import { ROW } from '../shell/ui'

export const STACK = 'max-[760px]:w-full max-[760px]:-mb-[7px]' // a label on a line of its own, 3px above its field
export const LABEL = `w-32 flex-none text-ink-2 ${STACK}`
export const FIELD = 'flex-1 min-w-0'
const INDENT = 'pl-[138px] max-[760px]:pl-0' // the label's 128px and ROW's 10px gap
export const CHECK = `${ROW} ${INDENT}`
export const HINT = `${INDENT} text-small text-ink-2 wrap-anywhere`
export const INTRO = 'mt-0 mb-3 text-ink-2 text-pretty' // what the dialog does, above its fields
export const GROUP = 'm-0 mt-4 mb-1 text-body font-semibold' // the heading over a group of fields
// a list or table inside a dialog: a hairline frame that scrolls on its own. The heads are interface text, the rows are data
export const FRAME = 'overflow-auto overscroll-contain border border-rule rounded-lg'
export const TABLE = 'w-full border-collapse text-small [&_tbody]:font-mono [&_tbody_tr:last-child>td]:border-b-0'
export const PICKS = `${FRAME} p-1.5 font-mono text-small` // a checklist of names from the database
