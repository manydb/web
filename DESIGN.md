# Web UI design notes

Styling is Tailwind v4 utility classes in the components. `src/styles.css` is the entry point: it holds the palette
tokens (surface, ink, marks, accent and the `--syn-*` syntax colours the SQL editor reads through
`components/query/cmtheme.ts`), the scales built on them, element defaults, the CodeMirror hooks and a handful of shared
utilities (`btn-primary`, `btn-ghost`, `btn-danger`, `btn-on`, `btn-icon`, `btn-still`, `seg`, `popover`, `menu-item`,
`chip`, `toolbar`, `tool-group`). Don't add new semantic classes there; put utilities on the element.

Concept: a ledger under a desk lamp. Dense, exact and calm, and the connection's colour says where you are.

## Two voices

- **The interface speaks in the sans face** (Bricolage Grotesque): buttons, labels, menus, tabs of queries, dialog
  copy, hints, headings. It is the default; write nothing to get it.
- **The database speaks in mono** (`font-mono`: Martian Mono on its narrow axis, tabular digits): table, column and
  schema names, cell values, SQL, connection strings, file paths, key names, counts of rows. A field (`input`,
  `textarea`) is mono by default, because what is typed there goes to the database; a search box that only filters the
  interface adds `font-sans`.
- The same name is set the same way wherever it appears: a column name is mono in the grid header, the sidebar, the
  row details and the structure editor.

## Six sizes

Every size is a multiple of the `[web] font_size` setting (`--fs`, 13px unless set), so the setting reaches everything.
Never write a pixel font size; use the role:

| Class | At 13px | For |
| --- | --- | --- |
| `text-caption` | 11 | section labels, chips, key hints, column types, counts beside a label |
| `text-small` | 12 | data (grid cells, tree items, SQL results), secondary lines, table headers, status lines |
| `text-body` | 13 | the default: buttons, menu items, form labels, dialog copy |
| `text-title` | 15 | a dialog's title, a connection's name, the lead line of an empty state |
| `text-heading` | 18 | a section heading on a page |
| `text-display` | 28 | the start page heading, the sign-in heading |

Weight does the rest: 400 for text, 500 for controls and labels, 600 for titles and the one filled button.
Sentence case throughout, no all-caps labels, no middle-dot joins.

## Surfaces and lines

- **Two surfaces.** `bg-canvas` is where the data is (the grid, the editor, a field: wells are the canvas colour).
  `bg-panel` is the frame around it (sidebar, tab row, toolbars that belong to the frame, bars under the data,
  dialogs, menus). Dark is the default; light mode is cool slate, not cream.
- **Steps in between are mixed from the theme**, so every engine theme has them: `bg-hover` (a row or quiet control
  under the pointer), `bg-soft` (a button at rest), `bg-soft-2` (the same hovered, pressed or on), `bg-tint` (the
  selected row or item), `bg-tint-2` (the focused cell), `border-hair` (lines inside a grid or list).
- **Lines:** `border-rule` divides regions, `border-hair` divides rows and cells, `border-rule-2` outlines a field,
  a chip or a floating panel. Group with space first; a line only where space cannot carry it.
- **Depth:** shadows only under what floats (`popover`: menus, dialogs, toasts). Nothing inside the page has one.
- **Corners:** 4px small things (`rounded-sm`: chips, menu items, the focus cell is 2px), 6px controls (`rounded-md`:
  buttons, fields), 8px floating panels and list panels (`rounded-lg`), 12px dialogs (`rounded-xl`). A panel that
  holds padded items has the items' radius plus the padding.

## Controls

- **Buttons are a soft fill with no outline** (the `button` default: 28px tall). `btn-ghost` has no fill until hovered
  (24px, for bars and rows). `btn-on` is a toggle that is on. `btn-danger` colours the label of a destructive action.
- **One filled button a view** (`btn-primary`, in the connection's colour): Run in a query, Send changes when changes
  are staged, Apply in the filter bar, Save in a dialog, Add connection on the start page. Never two side by side.
- **A choice between a few views** (Text or Hex, bar, line or pie) is a `seg`: the buttons share a tray and the one
  that is on lifts out of it.
- **Toolbars hold groups:** wrap related buttons in `tool-group`. A group moves to the next line as one (at phone
  width groups dissolve), and the space between groups is wider than inside them. A toolbar wraps, it never hides an
  action behind a sideways scroll. Less frequent actions go behind a `more` button rather than widening a toolbar.
- **Fields** are wells with a hairline; the focus ring of a field is ink, not the accent, so a red connection never
  reads as a validation error. Labels sit left of their fields in a fixed column; a long form is cut into groups
  under `text-body font-semibold` headings, and nothing is hidden behind a disclosure. The classes of that one form
  pattern (label column, field, check box and hint in line with the fields, a framed list) are in
  `components/tools/form.ts`. On a phone the label goes above its field.
- **A picker says what it picks** (`Select`'s `look`): `data`, the default, is a mono well for a value of the
  database (a column, a table, a driver); `choice` is the same well in the sans face for a choice of the interface (a
  format, an order, a safe mode); `bar` is a soft button for a toolbar.
- **Icons** come from `components/shell/Icon.tsx`: one set on a 16 unit grid with a 1.5 stroke, in the colour of the
  text beside them. No icon library. A button keeps its word; an icon-only button is for the universal few (close,
  more, add, refresh) and always has an `aria-label`.
- **Keys are spelled out:** `Cmd`, `Ctrl`, `Shift`, not glyphs. `kbd` draws them.

## The connection's colour runs the room

Once connected, the connection's own colour (config `color`) is the only accent in the workspace: the 2px rail across
the top, the connection's tile in the sidebar, the line over the active tab, the selected row, the focused cell, the
primary-key marker and the one filled button. A red production database makes the whole app read as red.
Connections without a colour fall back to the terminal UI's blue (`#7aa2f7`), so both front ends read as one.
Menus and prompts are drawn at the end of the page, outside the workspace's element, so the page's body wears the
colour too while a workspace is open.

The ten colours a connection can be given are stored as the dark theme's codes. Each theme block of the stylesheet
says how it draws them (`--c-<name>`): the light theme has darker counterparts that hold 4.5:1 on its grounds and
under white text. Draw a stored colour through `themed()`, never as the code itself.

## The workspace frame

- **The sidebar runs the full height and owns the connection.** At its top: the connection (a tile in its colour with
  the engine's mark, its name, the server version), then its safe mode and Disconnect. Then the filter and the object
  list. At its bottom: History and Saved queries, then the status line (the database, details, Jobs, the key list).
- **The main column** has one top row (the tabs, then Open anything and New query), the tab's own toolbar, the data
  and one footer that belongs to the tab (the pages of a table, the count and time of a query).
- With the sidebar hidden, or at phone width where it is a drawer, the connection moves into a row of its own above
  the tabs, and the sidebar's actions go behind a `more` button there.
- **Rows of tabs with actions:** the tabs scroll in their own box and the actions sit beside it, never inside the
  scroller. An action that can scroll out of sight looks like a missing feature. What sits beside the tabs gives way
  by the room the row has (a container query on the row), not by the window's width: in a split or beside an open
  side panel Open anything is its icon only, and the open tab is brought back into view.
- **A tab** is as wide as its title (132 to 240px), with an icon for its kind; a table's name is mono. The open tab
  takes the canvas colour under a 2px line in the connection's colour. Unsent changes show as a dot where the close
  button is; the tab's menu button waits for the pointer or the keyboard (a right click opens the same menu).

## The grid is a ledger

Hairline rules that run to the edge of the pane, sticky row numbers, the header one step lighter (`bg-panel`). Rows are
26px, the header 30px. Columns start at the width of their name and first rows (a saved width wins). Numbers sit flush
right: by the column's type, and by its values when it has no type (a `count(*)`). NULL is dim italic. The selected
row is `bg-tint` with its number in the accent; the focused cell is `bg-tint-2` with a 1.5px ring and carries
`data-selected`.

**Marking rows.** A box stands before each row's number: it shows under the pointer, stays while its row is marked, and
all of them show once one row is marked (always on a touch screen). The box in the header marks the page; a shift-click
marks every row from the last one marked; `x` marks the cursor's row and Escape clears the marks. Marked rows wear the
tint of a selected row. While rows are marked the row actions are about them (how many, Set value, Duplicate, Delete)
and work on any set of rows, not only a run. Boxes are drawn only where rows can be changed.

**Marks** never change hue: an edited cell is amber with an underline, a deleted row is struck through in coral, a new
row carries a green number. The changes bar lists every mark as old value struck through next to the new one, and
nothing is sent until "Send changes".

## Start page

Two columns. On the left the saved connections, large, each beside its colour and engine mark (simple-icons, drawn in
ink, never brand colour), with the driver and address in mono underneath. On the right one panel for a new connection:
the paste-a-URL prompt and every engine. The heading carries a blinking block cursor.

## Menus and dialogs

- **Menus:** one popover style everywhere (`popover` + `menu-item`): the connection switcher, Select, the tab, row and
  more menus. Every floating menu renders through `Layer` (`components/shell/Layer.tsx`): a portal to `<body>` above
  dialogs and sticky headers, a backdrop that swallows the outside click (so nothing underneath is pressed by
  accident), and the same close rules everywhere: outside click, right-click outside, Escape, window blur or resize.
  Never hand-roll a `fixed inset-0` backdrop in a component.
- **Dialogs:** the title bar never scrolls; the body does. A dialog's button row uses `ACTIONS` (`shell/ui.ts`), which
  sticks to the bottom of the body under a hairline that runs across the dialog, so a form taller than the window
  keeps Save and Cancel in reach and what scrolls goes under a clear edge. Don't draw a second line or margin above
  it. A dialog with many settings has its sections listed on the left and one scrolling page on the right.
  Three widths: 680px, 800px (`wide="mid"`, a form with its sections beside it) and 960px (`wide`, tables and
  side-by-side panes). The frame sets the interface's face itself: a dialog stays inside the component that opens
  it, and must not come out in mono because its opener is.

## Motion

Felt, not watched. One curve, `cubic-bezier(.22, 1, .36, 1)`; only `scale` and `opacity` move.

- A button gives by 3% when pressed (the `button` default; `btn-still` and rows that are buttons stay still).
- A dropdown grows from its opener in 150ms (`animate-pop`; `at()` sets the origin). A dialog comes from 0.98 in 200ms
  (`animate-rise`). Both leave at once.
- What is opened all day does not animate in: context menus (`atPoint()`), Open anything, anything a key opens.
  Tabs, selection and typing are instant.
- A change of theme repaints at once. `motion-safe:` keeps motion off when the user asked for less.

## Nothing waits

- **Act on the first click.** A table opens the moment its row is clicked; nothing waits to learn whether a second
  click follows. A double click still gives the table a tab of its own: the tab the first click replaced is kept
  alive out of sight for 600ms and comes back as it was. The second click belongs to the row the first one opened,
  wherever the list has moved to under the pointer.
- **Fetch before it is asked for.** Code that the next step needs (the workspace, after the start page has its list)
  is fetched while the browser is idle, never in the way of the first paint (`utils/warm.ts`).
- **The first frame is the window in its theme.** `index.html` paints the background in the theme this browser
  showed last, before the stylesheet and the script arrive; a reload does not flash the other theme. Nothing more
  is drawn there: the address does not say yet whether a sign-in, the passcode or the page comes next.
- **No spinner where a frame will do:** a view that is loading keeps its frame and shows the 2px progress line.

## Words and floor

- **Plain words first:** a failure says what to check in one sentence ("Nothing answered at that address…") and keeps
  the driver's text behind "Technical details". Anything that loses work asks first (closing or disconnecting with
  unsent changes).
- **Empty lists say so:** a table with no indexes, a panel with no saved queries: one sentence, and the way to add one.
- **Dim text is still text:** `--ink-2` and `--ink-3` carry NULL markers, row numbers, hints and SQL comments, so both
  hold about 4.5:1 against the canvas and the panel in either theme. Do not go dimmer for "quiet" text; use size or
  position instead.
- **Quality floor:** visible keyboard focus, reduced motion respected, hover styles only where a pointer can hover,
  scroll contained inside overlays (`overscroll-contain`), usable at phone width (the object list becomes a drawer,
  connection rows stack).
