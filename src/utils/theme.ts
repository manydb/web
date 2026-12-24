import type { Meta } from './api'

// config [theme.colors] keys and the CSS variables they set; the syntax keys reach the SQL editor through cmtheme.ts.
const VARS: Record<string, string[]> = { accent: ['--accent'], accent_text: ['--accent-ink'], error: ['--del'], ok: ['--new'], warn: ['--edit'], dim: ['--ink-2'], border: ['--rule-2'], selection: ['--raised'], keyword: ['--syn-keyword'], string: ['--syn-string'], number: ['--syn-number'], comment: ['--syn-comment'],
  // the surfaces TablePlus themes; each falls back to the palette when unset (styles.css reads var(--x, fallback))
  // a Ghostty theme also sets the text and the page surfaces (the server adds canvas, panel, rule and faint for it)
  fg: ['--ink'], canvas: ['--canvas'], panel: ['--panel'], rule: ['--rule'], faint: ['--ink-3'], syn_fn: ['--syn-fn'], syn_type: ['--syn-type'],
  editor_bg: ['--editor-bg'], window_bg: ['--window-bg'], sidebar_bg: ['--sidebar-bg'], tabs_bg: ['--tabs-bg'], tab_active_bg: ['--tab-active-bg'], notification_bg: ['--notification-bg'], grid_line: ['--grid-line'], cell_selection: ['--cell-selection'] }

// PRESETS are the colours offered for a connection, a tag or a sidebar item (config.ColorPresets), stored as these
// codes. A stored preset follows the theme: themed() draws it with the theme's colour of that name (--c-<name>).
export const PRESETS: [string, string][] = [['red', '#f7768e'], ['orange', '#ff9e64'], ['amber', '#e0af68'], ['green', '#9ece6a'], ['teal', '#73daca'],
  ['cyan', '#7dcfff'], ['blue', '#7aa2f7'], ['purple', '#bb9af7'], ['pink', '#f5a3c7'], ['grey', '#a9b1d6']]
const ALIAS: Record<string, string> = { '#4fc4a0': 'teal', '#ff9a5c': 'orange', gray: 'grey', yellow: 'amber', magenta: 'purple', violet: 'purple' }
export function presetName(c?: string): string | undefined {
  const v = c?.trim().toLowerCase(); if (!v) return undefined
  return ALIAS[v] ?? PRESETS.find(([n, hex]) => v === n || v === hex)?.[0]
}
/** themed is c as CSS: a preset becomes the theme's colour of that name (falling back to the preset's code). */
export function themed(c?: string): string | undefined {
  const n = presetName(c)
  return n ? `var(--c-${n}, ${PRESETS.find((p) => p[0] === n)![1]})` : c || undefined
}
/** themedHex is themed() as the code the page draws now, for working out a readable text colour on it. */
export function themedHex(c?: string): string | undefined {
  const n = presetName(c)
  return (n && getComputedStyle(document.documentElement).getPropertyValue(`--c-${n}`).trim()) || c || undefined
}

/** luminance is the WCAG relative luminance (0 to 1) of #rrggbb, undefined for anything else. */
function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return undefined
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** onAccent is the text colour that reads best on the colour hex (#rrggbb): near-black or near-white, whichever has the higher WCAG contrast. */
export function onAccent(hex: string) {
  const l = luminance(hex)
  return l === undefined ? undefined : l > 0.187 ? '#16161e' : '#f6f5f1' // 0.187: both read equally well
}

const long = (v = '') => v.trim().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3') // a theme may write #rgb
/** readable is own where that has 4.5:1 on ground, else black or white, one of which always has; unknown when ground is not a colour code. */
function readable(ground: string, own: string | undefined, unknown: string) {
  const bg = luminance(long(ground)), fg = luminance(long(own))
  if (bg === undefined) return own || unknown
  if (fg !== undefined && (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5) return own
  return bg > 0.179 ? '#000000' : '#ffffff' // 0.179: both have 4.58:1
}

/** onNotice is the text colour on a theme's notification_bg: the theme's own text where that can be read on it. Undefined when
 *  the theme sets no notification_bg: the message is then drawn on the text colour. */
export const onNotice = (c: Record<string, string> | null | undefined) => (c?.notification_bg ? readable(c.notification_bg, c.fg, 'var(--ink)') : undefined)
/** onCell is the text colour on a theme's cell_selection: its sel_cell_fg where that can be read on it, as in the terminal. Undefined
 *  when the theme sets no cell_selection. */
export const onCell = (c: Record<string, string> | null | undefined) => (c?.cell_selection ? readable(c.cell_selection, c.sel_cell_fg, 'var(--ink)') : undefined)

// applyTheme sets data-theme from theme.name (the server resolves named palettes to dark | light | auto; auto follows
// prefers-color-scheme), the colour overrides, and the [web] font size and line height on the root.
let applied = '' // what the page wears now: a change of it repaints at once, with every colour transition off for that frame
export function applyTheme(t: Meta['theme'] | undefined, web?: Meta['web']) {
  const root = document.documentElement
  const sig = JSON.stringify([t?.Name, t?.Colors])
  if (applied && applied !== sig) {
    root.setAttribute('data-theme-switch', '')
    requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-switch')))
  }
  applied = sig
  if (t?.Name === 'light' || t?.Name === 'dark') root.dataset.theme = t.Name
  else delete root.dataset.theme
  for (const [k, vars] of Object.entries(VARS)) {
    const v = t?.Colors?.[k]
    for (const name of vars) v ? root.style.setProperty(name, v) : root.style.removeProperty(name)
  }
  for (const [n] of PRESETS) { const v = t?.Colors?.['color.' + n]; v ? root.style.setProperty('--c-' + n, v) : root.style.removeProperty('--c-' + n) }
  // grid_line and cell_selection are applied by an attribute, so the stylesheet only overrides the grid when the theme sets them
  // the cursor's cell is painted cell_selection, often the bright accent: its text takes the colour readable on it
  const selFg = onCell(t?.Colors)
  selFg ? root.style.setProperty('--cell-selection-fg', selFg) : root.style.removeProperty('--cell-selection-fg')
  const noticeFg = onNotice(t?.Colors)
  noticeFg ? root.style.setProperty('--notification-fg', noticeFg) : root.style.removeProperty('--notification-fg')
  for (const [k, attr] of [['grid_line', 'data-grid-line'], ['cell_selection', 'data-cell-selection']] as const) t?.Colors?.[k] ? root.setAttribute(attr, '') : root.removeAttribute(attr)
  root.classList.toggle('scrollbars-auto', !!web?.autoHideScrollbars)
  web?.fontSize ? root.style.setProperty('--fs', web.fontSize + 'px') : root.style.removeProperty('--fs')
  web?.lineHeight ? root.style.setProperty('--lh', web.lineHeight) : root.style.removeProperty('--lh')
  try { const look = lookOf(root); if (look !== localStorage.getItem(LOOK)) localStorage.setItem(LOOK, look) } catch { /* storage blocked: the next visit starts in the system's light or dark */ }
}

// The theme comes with /api/meta, after the first paint. What is worn now is kept for the script in index.html, which puts it on
// before that paint, so a reload does not show the other theme first. That script reads the key and the shape written here.
const LOOK = 'manydb-look'
const LOOK_VARS = [...Object.values(VARS).flat(), ...PRESETS.map(([n]) => '--c-' + n), '--cell-selection-fg', '--notification-fg', '--fs', '--lh']
// data-theme and the variables applyTheme sets, not the pane sizes that are on the root too
function lookOf(el: HTMLElement) {
  const vars: Record<string, string> = {}
  for (const n of LOOK_VARS) { const v = el.style.getPropertyValue(n); if (v) vars[n] = v }
  return JSON.stringify({ theme: el.dataset.theme, vars })
}

const OWN = new Set(['--editor-bg', '--window-bg', '--sidebar-bg', '--tabs-bg', '--tab-active-bg', '--notification-bg', '--grid-line', '--cell-selection'])
/** themeStyle is a theme's colours as CSS variables, for drawing a part of the page in another theme (the theme
 *  browser's preview); put it on an element with data-theme set to the theme's dark | light. */
export function themeStyle(t: Meta['theme'] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  // a colour the theme leaves unset is the stylesheet's for that data-theme; the surfaces the stylesheet has no value
  // for are reset (initial), so they do not inherit the page's own theme
  for (const [k, vars] of Object.entries(VARS)) { const v = t?.Colors?.[k]; for (const n of vars) if (v || OWN.has(n)) out[n] = v || 'initial' }
  // a preset colour the theme leaves unset is the stylesheet's for that data-theme too (every theme block has all of them)
  for (const [n] of PRESETS) { const v = t?.Colors?.['color.' + n]; if (v) out['--c-' + n] = v }
  return out
}

// Desktop notification when a backup / import finishes; the permission is asked at the start (a user gesture).
export const notifyCfg = { on: false }
export function askNotify() { if (notifyCfg.on && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {}) }
export function desktopNotify(title: string, body = '') {
  if (notifyCfg.on && typeof Notification !== 'undefined' && Notification.permission === 'granted') { try { new Notification(title, { body }) } catch { /* not allowed here */ } }
}
