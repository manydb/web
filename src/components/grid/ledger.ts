// Class names the parts of this folder share: the picker that stands among fields, and the tables of the structure view.

// a Select among fields is a well like them, in the data face: it holds a column, an operator or another name of the database's
export const PICK = 'bg-canvas border-rule-2 font-mono text-small font-normal hover:bg-canvas hover:border-ink-3'

// a section of the structure view, and its table drawn like the grid: a frame, the header on the panel colour, hairlines to the edge
export const H = 'mt-[26px] mb-2 text-body font-semibold'
export const FRAME = 'w-fit min-w-[min(860px,100%)] max-w-full mb-2.5 overflow-x-auto rounded-lg border border-rule bg-canvas'
export const TABLE = 'w-full border-separate border-spacing-0 font-mono text-small [&_:is(th,td)]:h-[26px] [&_:is(th,td)]:px-[9px] [&_:is(th,td)]:py-0 [&_:is(th,td)]:text-left [&_:is(th,td)]:whitespace-nowrap [&_:is(th,td)]:border-r [&_:is(th,td)]:border-b [&_:is(th,td)]:border-hair [&_:is(th,td):last-child]:border-r-0 [&_tbody_tr:last-child_td]:border-b-0 [&_th]:h-[30px] [&_th]:bg-panel [&_th]:border-b-rule [&_th]:font-sans [&_th]:font-medium [&_th]:text-ink-2'
export const CENTER = 'text-center!'
export const NONE = 'm-0 mb-2.5 text-ink-2' // "This table has no indexes."
// the facts above the tables: a label and its value, side by side
export const FACTS = 'm-0 flex flex-wrap items-center gap-x-7 gap-y-2'
export const FACT = 'flex items-baseline gap-2.5 text-ink-2 [&_dd]:m-0 [&_dd]:text-ink [&_dd]:font-medium'
