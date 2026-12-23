// once keeps a part of the app that is loaded when it is first needed: one request however many ask, and the loaded part
// at once from then on. A load that failed is not kept, so the next one asks again.
export type Once<T> = { now: () => T | undefined; get: () => Promise<T> }
export function once<T>(load: () => Promise<T>): Once<T> {
  let ready: T | undefined, coming: Promise<T> | undefined
  return {
    now: () => ready,
    get: () => (coming ??= load().then((x) => (ready = x), (e) => { coming = undefined; throw e })),
  }
}
