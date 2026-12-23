// warm loads a part of the app before it is asked for: once what is on the page has been painted and the browser has nothing better to do.
// Nobody waits for it, so a load that fails says nothing; the real one asks again (see once).
export type WarmEnv = { frame: (f: () => void) => void; idle: (f: () => void) => void; saveData: boolean }
const LATEST = 2000 // ms: a page that never comes to rest (a long list, a slow machine) still gets it

export const browserEnv = (w: Window & typeof globalThis = window): WarmEnv => ({
  frame: (f) => { w.requestAnimationFrame(f) },
  idle: (f) => { if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(f, { timeout: LATEST }); else w.setTimeout(f, 200) }, // Safari had no requestIdleCallback for long
  saveData: !!(w.navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData, // the user asked for less traffic: only what is used is loaded
})

export function warm(load: () => Promise<unknown>, env: WarmEnv = browserEnv()) {
  if (env.saveData) return
  // the second frame begins after the first is on the screen, with what was just drawn in it
  env.frame(() => env.frame(() => env.idle(() => { load().catch(() => {}) })))
}
