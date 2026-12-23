// Icon: the small stroke icons of the chrome, drawn as SVG so they stay crisp and the same weight at any size
// (the text glyphs they replace changed size and weight with the font). They take the colour of the text around them.
// One set, one grid: 16 units, a 1.5 stroke with round ends. play and key are solid shapes.
const PATHS = {
  x: 'M4 4l8 8M12 4l-8 8',
  caret: 'M4 6l4 4 4-4',
  left: 'M9.5 4l-4 4 4 4',
  right: 'M6.5 4l4 4-4 4',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  plus: 'M8 3.5v9M3.5 8h9',
  refresh: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3',
  star: 'M8 2.2l1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.5 4.3 13.5l.8-4.1-3-2.9 4.1-.5z',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM13.5 13.5l-3.3-3.3',
  check: 'M3.5 8.5l3 3 6-7',
  pencil: 'M10.6 3.3l2.1 2.1L6.2 11.9l-2.7.6.6-2.7z',
  table: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M6.5 6.5v6',
  view: 'M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4zM8 9.7a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z',
  query: 'M2.5 3.5h11v9h-11zM5 6.8l1.8 1.5L5 9.8M8.5 9.8H11',
  routine: 'M6 2.5c-1.5 0-2 .7-2 2v1.7c0 .9-.5 1.5-1.5 1.8 1 .3 1.5.9 1.5 1.8v1.7c0 1.3.5 2 2 2M10 2.5c1.5 0 2 .7 2 2v1.7c0 .9.5 1.5 1.5 1.8-1 .3-1.5.9-1.5 1.8v1.7c0 1.3-.5 2-2 2',
  db: 'M3 4.5c0-1.1 2.2-2 5-2s5 .9 5 2-2.2 2-5 2-5-.9-5-2zM3 4.5v7c0 1.1 2.2 2 5 2s5-.9 5-2v-7M3 8c0 1.1 2.2 2 5 2s5-.9 5-2',
  history: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.8V8l2.2 1.4',
  saved: 'M4.5 2.5h7v11L8 10.8 4.5 13.5z',
  panel: 'M2.5 3.5h11v9h-11zM6 3.5v9',
  play: 'M5.2 3.4v9.2L12.6 8z',
  key: 'M8 2.5L13.5 8 8 13.5 2.5 8z',
} as const
const SOLID: ReadonlySet<string> = new Set(['play', 'key'])

export type IconName = keyof typeof PATHS

export function Icon({ n, size = 14, className }: { n: IconName; size?: number; className?: string }) {
  const solid = SOLID.has(n)
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill={solid ? 'currentColor' : 'none'} stroke={solid ? 'none' : 'currentColor'} strokeWidth={n === 'more' ? 2.2 : 1.5} strokeLinecap="round" strokeLinejoin="round" className={`block flex-none pointer-events-none ${className ?? ''}`} aria-hidden>
      <path d={PATHS[n]} />
    </svg>
  )
}
