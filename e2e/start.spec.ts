import { gzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

// How the page starts: what it paints before its script is there, and what it loads before it is asked to.

const WORKSPACE = /\/assets\/Workspace-[\w-]{8}\.js$/, EDITOR = /\/assets\/(cmtheme|bidi)-[\w-]{8}\.js$/ // CodeMirror: the build names its file after one of the modules in it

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
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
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
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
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
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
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

test('the heading and the buttons beside it do not overlap at any width', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  const heading = page.getByRole('heading', { level: 1 }), first = page.getByRole('button', { name: 'Open file…' })
  const text = () => heading.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return { right: r.getBoundingClientRect().right, bottom: r.getBoundingClientRect().bottom } })
  for (const width of [375, 480, 540, 600, 680, 700, 760, 800, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const h = await text(), b = (await first.boundingBox())!
    expect(b.x >= h.right || b.y >= h.bottom, `${width} px: the heading ends at ${h.right}, ${h.bottom}, the button starts at ${b.x}, ${b.y}`).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px: sideways scroll`).toBeLessThanOrEqual(0)
  }
})

// a double click on a row: count is what the browser makes of the second press, 2 for a quick one and 1 for a slow one
for (const [what, wait, count] of [['quick', 90, 2], ['slow', 350, 1]] as const) test(`a ${what} double click on a connection opens that one, once, and moves nothing`, async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/sessions', async (r) => {
    if (r.request().method() !== 'POST') return r.continue()
    asked.push(r.request().postDataJSON().Name)
    await new Promise((ok) => setTimeout(ok, 900)) // a server that takes its time
    await r.continue()
  })
  for (const name of ['shop', 'masked', 'locked', 'frozen']) {
    await page.goto('/')
    const row = page.locator('[tabindex="0"]').filter({ has: page.getByRole('button', { name: `More actions for ${name}` }) })
    const button = row.getByRole('button').last()
    const at = (await row.boundingBox())!, was = (await button.boundingBox())!
    const press = async (n: number) => { await page.mouse.move(at.x + 200, at.y + 6); await page.mouse.down({ clickCount: n }); await page.mouse.up({ clickCount: n }) } // the upper edge: a list that moves down puts the row above there
    await press(1)
    await page.waitForTimeout(wait)
    await expect(button).toHaveText('Connecting…')
    expect(await row.boundingBox()).toEqual(at)
    expect(await button.boundingBox()).toEqual(was)
    await press(count)
    await expect(page).toHaveURL(/\/s\//)
    await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
    await page.waitForTimeout(300)
    expect(asked.splice(0)).toEqual([name])
  }
})

test('the second press of a double click does not reach the row that a quick failure moved under the pointer', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/sessions', async (r) => { asked.push(r.request().postDataJSON().Name); await r.fulfill({ status: 502, json: { error: 'connection refused' } }) })
  await page.goto('/')
  const at = (await page.getByRole('button', { name: /^Connect to / }).nth(3).boundingBox())!, x = at.x + 20, y = at.y + 10
  await page.mouse.click(x, y)
  await expect(page.getByRole('alert')).toContainText('Could not connect to shop')
  await page.mouse.move(x, y); await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 })
  await page.waitForTimeout(300)
  expect(asked).toEqual(['shop'])
  await expect(page.getByRole('alert')).toContainText('Could not connect to shop')
})

test('a number of config.toml that the server had to change is said until it is dismissed', async ({ page }) => {
  const said = '/home/me/.config/manydb/config.toml: line 2: web.font_size = 5 is out of range (6 to 72, 0 = the default): using 6'
  await page.route('**/api/meta', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), configWarnings: [said] } }) })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  const toast = page.getByRole('status').filter({ hasText: 'web.font_size = 5 is out of range' })
  await expect(toast).toBeVisible()
  await page.waitForTimeout(4000) // a short toast goes after 3.5 s
  await toast.getByRole('button', { name: 'Details' }).click()
  await expect(page.getByRole('dialog').getByText(said, { exact: false })).toBeVisible()
  await page.keyboard.press('Escape')
  await toast.getByRole('button', { name: 'Dismiss' }).click()
  await expect(toast).toBeHidden()
})

test('a connection that does not open says what to check, and shows the error itself when there is no such sentence', async ({ page }) => {
  let json: Record<string, string> = { error: 'connect shop: WRONGPASS invalid username-password pair', advice: 'The user name or password was not accepted.' }
  await page.route(/\/api\/(sessions|connections\/test)$/, (r) => r.fulfill({ status: 400, json }))
  await page.goto('/')
  const connect = page.getByRole('button', { name: /^Connect to / }).first(), box = page.getByRole('alert')
  await connect.click()
  await expect(box.getByText('The user name or password was not accepted.')).toBeVisible()
  await expect(box.getByText(/WRONGPASS/)).toBeHidden()
  await box.getByText('Technical details').click()
  await expect(box.getByText(/WRONGPASS/)).toBeVisible()
  await box.getByRole('button', { name: 'Edit connection…' }).click()
  const form = page.getByRole('dialog')
  await form.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(form.getByText('The user name or password was not accepted.')).toBeVisible()
  await expect(form.getByText(/WRONGPASS/)).toBeVisible()
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  json = { error: 'connect shop: something odd' }
  await connect.click()
  await expect(box.getByText('connect shop: something odd')).toBeVisible()
  await expect(box.getByText('Technical details')).toHaveCount(0)
})

test('every row and button of the list says which connection it is for', async ({ page }) => {
  await page.goto('/')
  const list = page.getByRole('list', { name: 'Connections' })
  await expect(list.getByRole('listitem')).toHaveCount(4)
  await expect(list.getByRole('listitem', { name: 'shop, SQLite', exact: true })).toMatchAriaSnapshot(`
    - listitem "shop, SQLite":
      - button "More actions for shop"
      - button "Connect to shop"
  `)
  await list.getByRole('listitem', { name: 'shop, SQLite' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByTitle(/: switch connection$/).first().click()
  await page.getByRole('menuitem', { name: 'All connections' }).click()
  await expect(list.getByRole('listitem', { name: 'shop, SQLite, open', exact: true }).getByRole('button', { name: 'Resume shop', exact: true })).toBeVisible()
  await expect(list.getByRole('button', { name: 'Connect to masked', exact: true })).toBeVisible()
})

// Drops a file the way the browser does; says whether the page took it (else the browser opens it in a tab of its own).
const dropOn = (page: Page, selector: string, name: string, text: string) => page.evaluate(([selector, name, text]) => {
  const dt = new DataTransfer(); dt.items.add(new File([text], name))
  const at = document.querySelector(selector)!, ev = (t: string) => { const e = new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }); at.dispatchEvent(e); return e.defaultPrevented }
  return [ev('dragover'), ev('drop')]
}, [selector, name, text])

test('the hints of the URL field are not cut off', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.getByText('Or the path of a SQLite or DuckDB file.')).toBeVisible()
  const [has, needs] = await page.getByRole('textbox', { name: 'Connection URL' }).evaluate((el: HTMLInputElement) => {
    const c = document.createElement('canvas').getContext('2d')!; c.font = getComputedStyle(el).font
    return [el.clientWidth, c.measureText(el.placeholder).width]
  })
  expect(needs).toBeLessThanOrEqual(has)
})

test('the path of a database file opens the form for it, and one that is not there says so and keeps the text', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Connection URL' })
  await box.fill('/no/such/folder/shop.db')
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('there is no file /no/such/folder/shop.db')
  await expect(page.getByRole('alert')).toContainText('sqlite:///no/such/folder/shop.db')
  await expect(box).toHaveValue('/no/such/folder/shop.db')
  await box.fill('shop')
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('or be the path of a SQLite or DuckDB file')
  const path = await page.evaluate(async () => ((await (await fetch('/api/connections')).json()) as { Driver: string; Database: string }[]).find((c) => c.Driver === 'sqlite')!.Database)
  await box.fill(path)
  await box.press('Enter')
  const form = page.getByRole('dialog')
  await expect(form.getByLabel('File path')).toHaveValue(path)
})

test('a gzip file dropped on a table, in the sidebar or on its grid, opens the import dialog with it', async ({ page }) => {
  const gz = gzipSync('name,city\nZed,Bern\n').toString('base64')
  const drop = (selector: string, name: string) => page.locator(selector).last().evaluate((at, [name, b64]) => {
    const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name))
    for (const t of ['dragover', 'drop']) at.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, [name, gz])
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  const customers = page.getByRole('treeitem', { name: 'customers', exact: true }).last()
  await customers.click()
  await expect(page.getByRole('grid', { name: 'Table data' }).getByText('Ann', { exact: true })).toBeVisible()
  for (const at of ['[role=treeitem][aria-label="customers"], [role=treeitem]:has-text("customers")', '[role=grid]']) {
    await drop(at, 'people.csv.gz')
    const dlg = page.getByRole('dialog')
    await expect(dlg.getByText('Preview of 1 row from people.csv.gz')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    await drop(at, 'a.png')
    await expect(page.getByText(/Drop a CSV, JSON, SQL or Parquet file/).first()).toBeVisible()
  }
})

test('a file dropped where nothing takes files does not replace the page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^Connect to / }).first()).toBeVisible()
  expect(await dropOn(page, 'h1', 'shop.db', 'SQLite format 3')).toEqual([true, true])
  await expect(page.getByRole('alert')).toContainText('paste its path')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  expect(await dropOn(page, '[data-ctx="sidebar"]', 'a.sql', 'select 4711')).toEqual([true, true])
  await expect(page.getByText('select 4711').first()).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Connections' })).toBeVisible()
  expect(await dropOn(page, 'h1', 'b.sql', 'select 4712')).toEqual([true, true])
  await expect(page).toHaveURL(/\/sql$/)
  await expect(page.getByText('select 4712').first()).toBeVisible()
})
