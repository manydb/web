import { expect, test, type Page } from '@playwright/test'

// How the page starts: what it paints before its script is there, and what it loads before it is asked to.

const WORKSPACE = /\/assets\/Workspace-[\w-]{8}\.js$/, EDITOR = /\/assets\/cmtheme-[\w-]{8}\.js$/

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const headers = { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
    for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers }).catch(() => {})
  }).catch(() => {})
})
const asked = (page: Page, what: RegExp) => { const l: string[] = []; page.on('request', (r) => { if (what.test(r.url())) l.push(r.url()) }); return l }

test('the start page fetches the workspace before Connect is pressed, but not before its list is there', async ({ page }) => {
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route('**/api/connections', async (r) => { await held; await r.continue() })
  const code = asked(page, WORKSPACE), editor = asked(page, EDITOR)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(2500) // longer than the warm-up waits for an idle moment
  expect(code).toEqual([])
  const came = page.waitForResponse(WORKSPACE)
  go()
  await expect(page.getByText('4 connections')).toBeVisible()
  await (await came).finished()
  expect(code).toHaveLength(1)
  expect(editor).toHaveLength(1) // the workspace imports it
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  expect(code).toHaveLength(1) // Connect used what was there
})

test('with the data saver on, the workspace is fetched when it is opened', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }))
  const code = asked(page, WORKSPACE)
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  await page.waitForTimeout(2500) // longer than the warm-up waits for an idle moment
  expect(code).toEqual([])
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
})

test('a warm-up that fails says nothing, and Connect loads the workspace again', async ({ page }) => {
  const thrown: string[] = []
  page.on('pageerror', (e) => thrown.push(String(e)))
  await page.route(WORKSPACE, (r) => r.abort())
  const failed = page.waitForEvent('requestfailed', (r) => WORKSPACE.test(r.url()))
  await page.goto('/')
  await failed
  await page.waitForTimeout(300)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(thrown).toEqual([])
  await page.unroute(WORKSPACE)
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
})

const DARK = 'rgb(22, 22, 30)', LIGHT = 'rgb(236, 239, 248)' // --canvas of styles.css
// grounds is every background the window had since the page began, frame by frame
const watchGround = (page: Page) => page.addInitScript(() => {
  const seen: string[] = (window as unknown as { grounds: string[] }).grounds = []
  const look = () => {
    if (document.body) { // the body's own colour covers the window; until the stylesheet is there it is the page's
      const [html, body] = [document.documentElement, document.body].map((e) => getComputedStyle(e).backgroundColor), now = body === 'rgba(0, 0, 0, 0)' ? html : body
      if (seen.at(-1) !== now) seen.push(now)
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})
const grounds = (page: Page) => page.evaluate(() => (window as unknown as { grounds: string[] }).grounds)

for (const [system, theme, Colors, first, then] of [
  ['dark', 'light', {}, DARK, LIGHT],
  ['light', 'dark', {}, LIGHT, DARK],
  ['light', 'dark', { window_bg: '#003344' }, LIGHT, 'rgb(0, 51, 68)'],
] as const) test(`a reload starts in the theme the page had: ${theme}${'window_bg' in Colors ? ' with its own background' : ''} on a ${system} system`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: system })
  await page.route('**/api/meta', async (r) => { const res = await r.fetch(), json = await res.json(); await new Promise((ok) => setTimeout(ok, 200)); await r.fulfill({ response: res, json: { ...json, theme: { ...json.theme, Name: theme, Colors } } }) })
  await watchGround(page)
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  expect(await grounds(page)).toEqual([first, then]) // a first visit knows no more than the system's setting
  await page.reload()
  await expect(page.getByText('4 connections')).toBeVisible()
  expect(await grounds(page)).toEqual([then])
})

test('the background is painted before the stylesheet is there, and nothing is drawn without it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route(/\/assets\/index-[\w-]{8}\.css$/, async (r) => { await held; await r.continue() })
  await page.goto('/', { waitUntil: 'commit' })
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('first-paint').length)).toBe(1)
  await page.waitForTimeout(500) // the script is long here
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, document.getElementById('root')!.childNodes.length])).toEqual([DARK, 0])
  go()
  await expect(page.getByText('4 connections')).toBeVisible()
  expect(await page.evaluate(() => [...document.body.children].filter((e) => !['link', 'script'].includes(e.localName)).map((e) => e.id))).toEqual(['root'])
})

test('the two preloaded fonts are the ones the page uses, each fetched once', async ({ page }) => {
  const fonts = asked(page, /\.woff2$/), warnings: string[] = []
  page.on('console', (m) => { if (/preload/.test(m.text())) warnings.push(m.text()) })
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  const hrefs = await page.evaluate(async () => { await document.fonts.ready; return [...document.querySelectorAll<HTMLLinkElement>('link[rel=preload][as=font]')].map((l) => l.href) })
  expect(hrefs).toHaveLength(2)
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')).sort())).toEqual(['Bricolage Grotesque Variable', 'Martian Mono Variable'])
  await page.waitForTimeout(3500) // the browser says after a few seconds that a preloaded file was not used
  expect([...fonts].sort()).toEqual([...hrefs].sort())
  expect(warnings).toEqual([])
})
