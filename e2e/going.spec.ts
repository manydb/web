import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// Where the page ends when a connection takes its time: at the place the user chose last. A server that is slow is played by
// holding the answer to POST /api/sessions for one connection back until the test lets it go.

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const row = (page: Page, name: string) => page.locator('[draggable]').filter({ has: page.getByRole('button', { name: `More actions for ${name}` }) })
const switcher = (page: Page) => page.getByTitle(/switch connection/).first()
const shows = async (page: Page, name: string) => { await expect(switcher(page)).toContainText(name); await expect(item(page, 'customers')).toBeVisible() }
const pick = async (page: Page, name: string | RegExp) => { await switcher(page).click(); await page.getByRole('menuitem', { name }).first().click() }
const connect = (page: Page, name: string) => row(page, name).getByRole('button', { name: /^Connect to / }).click()

async function slow(page: Page, name: string) {
  let go = () => {}, seen = () => {}
  const held = new Promise<void>((ok) => { go = ok }), asked = new Promise<void>((ok) => { seen = ok })
  await page.route('**/api/sessions', async (r) => {
    if (r.request().method() !== 'POST' || r.request().postDataJSON().Name !== name) return r.fallback()
    seen(); await held; await r.continue()
  })
  return { asked, answer: async () => { const come = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/sessions')); go(); await (await come).finished(); await page.waitForTimeout(600) } } // long enough for the page to go where it should not
}
// again is a new browser tab after `name` was the last workspace: the start page reopens it
async function again(page: Page, context: BrowserContext, name: string) {
  await page.goto('/')
  await connect(page, name)
  await shows(page, name)
  const second = await context.newPage(), late = await slow(second, name)
  await second.goto(new URL('/', page.url()).href)
  await late.asked
  await expect(row(second, name).getByRole('button', { name: /^Reopening / })).toBeVisible()
  return { second, late }
}

test.afterEach(async ({ context }) => { // the server holds a limited number of sessions
  for (const page of context.pages()) {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
  }
})

test('a workspace that is reopened slowly does not take the page from the connection opened meanwhile', async ({ page, context }) => {
  const { second, late } = await again(page, context, 'shop')
  await connect(second, 'masked')
  await shows(second, 'masked')
  const url = second.url()
  await late.answer()
  expect(second.url()).toBe(url)
  await shows(second, 'masked')
  await pick(second, 'All connections') // it came back as an open connection
  await expect(row(second, 'shop').getByRole('button', { name: 'Resume' })).toBeVisible()
})

for (const click of [false, true]) test(click ? 'a click on the row that is being reopened waits for it and opens no second session' : 'with nothing else chosen the start page goes to the reopened workspace', async ({ page, context }) => {
  const { second, late } = await again(page, context, 'shop')
  let more = 0
  second.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/sessions')) more++ })
  if (click) await row(second, 'shop').getByRole('button', { name: /^Reopening / }).click()
  await late.answer()
  await shows(second, 'shop')
  expect(more).toBe(0) // the one asked for at the start was enough
})

test('a workspace that comes back while a form is open leaves the form alone', async ({ page, context }) => {
  const { second, late } = await again(page, context, 'shop')
  await second.getByRole('button', { name: 'Add connection' }).click()
  await second.getByRole('textbox', { name: 'Name', exact: true }).fill('half written')
  await late.answer()
  await expect(second.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('half written')
  await expect(second).toHaveURL(/\/$/)
})

test('in the connection switcher the last choice wins, whichever answers last', async ({ page }) => {
  await page.goto('/')
  await connect(page, 'shop')
  await shows(page, 'shop')
  const late = await slow(page, 'masked')
  await pick(page, 'masked')
  await late.asked
  await pick(page, 'locked')
  await shows(page, 'locked')
  const url = page.url(), closed = page.waitForRequest((r) => r.method() === 'DELETE' && /\/api\/sessions\//.test(r.url()))
  await late.answer()
  expect(page.url()).toBe(url)
  await closed // the session that nobody waits for is not left open
})

test('a slow connection does not bring the page back from the start page, nor from the workspace that Back went to', async ({ page }) => {
  await page.goto('/')
  await connect(page, 'shop')
  await shows(page, 'shop')
  const shop = page.url()
  const late = await slow(page, 'masked')
  await pick(page, 'masked')
  await late.asked
  await pick(page, 'All connections')
  await expect(page.getByRole('heading', { level: 1, name: 'Connections' })).toBeVisible()
  await late.answer()
  await expect(page).toHaveURL(/\/$/)
  const later = await slow(page, 'masked')
  await connect(page, 'masked')
  await later.asked
  await page.goBack() // the workspace of shop, by the browser's own button
  await expect(page).toHaveURL(shop)
  await later.answer()
  await expect(page).toHaveURL(shop)
  await shows(page, 'shop')
})

test('tabs that are restored late stay behind the table that a link opened', async ({ page }) => {
  await page.route('**/api/meta', async (r) => { const res = await r.fetch(), json = await res.json(); json.config.editor.AutoSaveTabs = 'all'; await r.fulfill({ response: res, json }) })
  await page.goto('/')
  await connect(page, 'shop')
  await shows(page, 'shop')
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route('**/api/state/tabs*', async (r) => { if (r.request().method() !== 'GET') return r.fulfill({ json: {} }); await held; await r.fulfill({ json: [{ kind: 'sql', text: 'select 1' }, { kind: 'table', name: 'orders' }] }) })
  // in the next page: this one writes its tabs once more when it is left
  await page.addInitScript(() => { for (const k of Object.keys(sessionStorage)) if (k.startsWith('manydb-tabs-')) sessionStorage.removeItem(k) })
  await page.goto(`${page.url()}/t/-/customers`)
  await expect(page.getByRole('tab', { name: 'customers' })).toHaveAttribute('aria-selected', 'true')
  go()
  await expect(page.getByRole('tab', { name: 'orders' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'customers' })).toHaveAttribute('aria-selected', 'true')
})

test('coming back to a link by the browser\'s Back shows the tab it opened, and opens no other', async ({ page }) => {
  await page.goto('/')
  await connect(page, 'locked') // its tables do not change
  await shows(page, 'locked')
  const workspace = page.url(), tab = (name: string) => page.getByRole('tab', { name: new RegExp('^' + name) })
  const filter = encodeURIComponent(JSON.stringify({ Filters: [{ Column: 'name', Op: '=', Value: 'Bob' }] }))
  await item(page, 'orders').click()
  await expect(tab('orders')).toHaveCount(1)
  for (const link of ['customers', `customers?filter=${filter}`]) {
    const n = await page.getByRole('tab', { name: 'customers' }).count()
    await page.goto(`${workspace}/t/-/${link}`)
    await expect(page.getByRole('tab', { name: 'customers' })).toHaveCount(n + 1)
    await expect(tab('orders')).toHaveCount(1) // the table that was in front stays
    for (let i = 0; i < 2; i++) {
      await tab('orders').click()
      await expect(page.getByRole('gridcell', { name: '10.5', exact: true })).toBeVisible()
      await page.goto('/api/meta') // any other page
      await page.goBack()
      await expect(page.getByRole('tab', { name: 'customers' }).last()).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
      await expect(page.getByRole('gridcell', { name: 'Ann', exact: true })).toHaveCount(link === 'customers' ? 1 : 0)
      await expect(page.getByRole('tab', { name: 'customers' })).toHaveCount(n + 1)
    }
  }
  await page.goto(`${workspace}/t/-/customers`) // the same link once more
  await expect(page.getByRole('tab', { name: 'customers' }).first()).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'customers' })).toHaveCount(2)
})

test('a tab that was opened with a filter comes back with the filter it was left with', async ({ page }) => {
  await page.goto('/')
  await connect(page, 'locked')
  await shows(page, 'locked')
  const workspace = page.url(), people = page.getByRole('tab', { name: 'customers' }), grid = page.getByRole('grid', { name: 'Table data' }), cell = (name: string) => grid.getByRole('gridcell', { name, exact: true })
  // follow a foreign key: customer 3
  await item(page, 'orders').click()
  await grid.getByRole('row').filter({ has: page.getByRole('gridcell', { name: '2026-02-01', exact: true }) }).getByRole('gridcell').nth(1).click()
  await page.keyboard.press('Control+d'); await page.keyboard.press('o')
  await expect(people).toHaveAttribute('aria-selected', 'true')
  await expect(cell('Cy')).toBeVisible()
  await expect(cell('Ann')).toHaveCount(0)
  await page.reload() // as it was opened
  await expect(cell('Cy')).toBeVisible()
  await expect(cell('Ann')).toHaveCount(0)

  await page.getByRole('button', { name: 'Clear all', exact: true }).click()
  await expect(cell('Ann')).toBeVisible()
  await page.reload()
  await expect(people).toHaveAttribute('aria-selected', 'true')
  await expect(cell('Ann')).toBeVisible()
  await page.goto('/api/meta'); await page.goBack() // away and back
  await expect(cell('Ann')).toBeVisible()
  await page.goBack(); await expect(page.getByRole('button', { name: /^Connect to / }).first()).toBeVisible() // the start page, without loading the page anew
  await page.goForward()
  await expect(cell('Ann')).toBeVisible()

  // a link's filter is where its tab starts; Back to it shows the tab as it was left, and the link followed anew asks for its rows
  const link = `${workspace}/t/-/customers?filter=${encodeURIComponent(JSON.stringify({ Filters: [{ Column: 'name', Op: '=', Value: 'Bob' }] }))}`
  await page.goto(link)
  await expect(people).toHaveCount(2)
  await expect(cell('Bob')).toBeVisible()
  await expect(cell('Ann')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear all', exact: true }).click()
  await expect(cell('Ann')).toBeVisible()
  await page.goto('/api/meta'); await page.goBack()
  await expect(cell('Ann')).toBeVisible()
  await expect(people).toHaveCount(2)
  await page.goto('/api/meta'); await page.goto(link)
  await expect(people).toHaveCount(3)
  await expect(cell('Bob')).toBeVisible()
  await expect(cell('Ann')).toHaveCount(0)
})
