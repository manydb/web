import { expect, test, type Locator, type Page } from '@playwright/test'

// The object list of the sidebar over schemas of many sizes. The engine is the real one; only what the list is made of
// (objects, columns, pins, recents, settings) is answered here, so a schema of 20,000 tables needs no database.
type Obj = { Schema: string; Name: string; Kind: string; Detail: string }
type Given = { objects: Obj[]; pinned?: string[]; recent?: string[]; sidebar?: Record<string, unknown>; caps?: Record<string, unknown> }

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

const table = (Name: string): Obj => ({ Schema: '', Name, Kind: 'table', Detail: '' })
const name = (i: number) => 't_' + String(i).padStart(5, '0')
const tables = (n: number) => Array.from({ length: n }, (_, i) => table(name(i)))
const tree = (page: Page) => page.getByRole('tree', { name: 'Objects' })
const item = (page: Page, n: string) => tree(page).locator('[data-sb-item]').filter({ hasText: n })
const filter = (page: Page) => page.getByPlaceholder('Filter objects')
const scrollTo = (page: Page, top: number) => tree(page).evaluate((el, y) => { el.scrollTop = y }, top)
const scrolled = (page: Page) => tree(page).evaluate((el) => el.scrollTop)
const inView = async (page: Page, l: Locator) => { const a = (await tree(page).boundingBox())!, b = (await l.boundingBox())!; return b.y >= a.y - 1 && b.y + b.height <= a.y + a.height + 1 }

async function open(page: Page, given: Given) {
  await page.route('**/api/meta', async (r) => { const a = await r.fetch(), m = await a.json(); Object.assign(m.config.sidebar, given.sidebar); await r.fulfill({ response: a, json: m }) })
  if (given.caps) await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) Object.assign(s.caps, given.caps); await r.fulfill({ response: a, json: s }) })
  await page.route(/\/api\/sessions\/[^/]+\/objects(\?|$)/, (r) => r.fulfill({ json: given.objects }))
  await page.route(/\/object\/columns\?/, (r) => r.fulfill({ json: Array.from({ length: 10 }, (_, i) => ({ Name: `col_${i}`, Type: 'text', PK: i === 0 })) }))
  await page.route(/\/api\/state\/shortcuts/, (r) => r.fulfill({ json: { pinned: given.pinned ?? [], recent: given.recent ?? [] } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  if (given.objects.length) await expect(tree(page).locator('[data-sb-item]').first()).toBeVisible()
}

test('a schema of 20,000 tables: only the rows in view are in the page, and each says where it stands', async ({ page }) => {
  await open(page, { objects: [...tables(20_000), { Schema: '', Name: 'last_view', Kind: 'view', Detail: '' }] })
  const rows = tree(page).getByRole('treeitem')
  expect(await rows.count()).toBeLessThan(80)
  await expect(item(page, name(0))).toHaveAttribute('aria-posinset', '1')
  await expect(item(page, name(0))).toHaveAttribute('aria-setsize', '20001')
  await scrollTo(page, 26 * 10_000)
  await expect(item(page, name(10_000))).toBeVisible()
  await expect(item(page, name(10_000))).toHaveAttribute('aria-posinset', '10001')
  await expect(item(page, name(10_000))).toHaveAttribute('aria-level', '1')
  await scrollTo(page, 1e9)
  await expect(item(page, 'last_view')).toHaveAttribute('aria-posinset', '20001')
  expect(await inView(page, item(page, 'last_view'))).toBe(true)
  expect(await rows.count()).toBeLessThan(80)
})

test('a schema with no tables says so, and lists what a refresh brings', async ({ page }) => {
  const given: Given = { objects: [] }
  await open(page, given)
  await expect(tree(page)).toContainText('Nothing here yet.')
  await expect(tree(page).getByRole('treeitem')).toHaveCount(0)
  given.objects = tables(3)
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await expect(tree(page).getByRole('treeitem')).toHaveCount(3)
  await expect(tree(page)).not.toContainText('Nothing here yet.')
})

test('the arrow keys walk the whole list, also to rows that are not in the page', async ({ page }) => {
  await open(page, { objects: tables(2000) })
  await item(page, name(0)).focus()
  await page.keyboard.press('ArrowUp') // the first one: nowhere to go
  await expect(item(page, name(0))).toBeFocused()
  for (let i = 0; i < 90; i++) await page.keyboard.press('ArrowDown')
  await expect(item(page, name(90))).toBeFocused()
  expect(await inView(page, item(page, name(90)))).toBe(true)
  // the focused row stays in the page when the list is scrolled away from it, and the keys go on from it
  await scrollTo(page, 26 * 1500)
  await expect(item(page, name(1500))).toBeVisible()
  await expect(item(page, name(90))).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item(page, name(91))).toBeFocused()
  expect(await inView(page, item(page, name(91)))).toBe(true)
  await scrollTo(page, 1e9)
  await item(page, name(1999)).focus()
  await page.keyboard.press('ArrowDown')
  await expect(item(page, name(1999))).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(item(page, name(1998))).toBeFocused()
})

test('Tab enters the list at its first item, and goes from a row to its buttons and the next row', async ({ page }) => {
  await open(page, { objects: tables(2000) })
  await scrollTo(page, 26 * 1000)
  await expect(item(page, name(1000))).toBeVisible()
  await tree(page).getByRole('button', { name: /^Tables/ }).focus()
  await page.keyboard.press('Tab')
  await expect(item(page, name(0))).toBeFocused()
  await expect(item(page, name(1))).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: `Pin ${name(0)}` })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(item(page, name(1))).toBeFocused()
})

test('typing into the filter shows the matches from the top, and clearing it the whole list', async ({ page }) => {
  await open(page, { objects: tables(2000) })
  await scrollTo(page, 26 * 1500)
  await expect(item(page, name(1500))).toBeVisible()
  await filter(page).pressSequentially('^t_019')
  await expect(tree(page).getByRole('button', { name: /^Tables/ })).toHaveText('Tables100')
  await expect.poll(() => scrolled(page)).toBe(0)
  await expect(item(page, name(1900))).toBeVisible()
  await expect(item(page, name(1900))).toHaveAttribute('aria-setsize', '100')
  await expect(item(page, name(1500))).toHaveCount(0)
  await filter(page).fill('no such table')
  await expect(tree(page)).toContainText('Nothing matches')
  await expect(tree(page).getByRole('treeitem')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(item(page, name(0))).toHaveAttribute('aria-setsize', '2000')
  expect(await scrolled(page)).toBe(0)
})

test('a table far down the list shows and hides its columns, in place', async ({ page }) => {
  await open(page, { objects: tables(2000), sidebar: { ShowColumns: true } })
  await scrollTo(page, 26 * 1500)
  const row = item(page, name(1505)), next = item(page, name(1506)), y = (await row.boundingBox())!.y
  await expect(row).toHaveAttribute('aria-expanded', 'false')
  await row.getByRole('button', { name: 'Show columns' }).click()
  const cols = tree(page).locator('[role=treeitem][aria-level="2"]')
  await expect(cols).toHaveCount(10)
  await expect(cols.first()).toContainText('◆ col_0')
  await expect(cols.last()).toHaveAttribute('aria-posinset', '10')
  await expect(cols.last()).toHaveAttribute('aria-setsize', '10')
  await expect(row).toHaveAttribute('aria-expanded', 'true')
  expect((await row.boundingBox())!.y).toBeCloseTo(y, 0)
  expect((await next.boundingBox())!.y).toBeCloseTo(y + 26 + 10 * 20, 0)
  await expect(next).toHaveAttribute('aria-posinset', '1507') // the columns are a set of their own
  await row.focus()
  await page.keyboard.press('ArrowDown') // from table to table, as before
  await expect(next).toBeFocused()
  await scrollTo(page, 0)
  await expect(cols).toHaveCount(0)
  await scrollTo(page, 26 * 1500)
  await expect(cols).toHaveCount(10)
  await row.getByRole('button', { name: 'Hide columns' }).click()
  await expect(cols).toHaveCount(0)
  expect((await next.boundingBox())!.y).toBeCloseTo(y + 26, 0)
})

test('the menu of an object far down the list opens on it and gives the focus back', async ({ page }) => {
  await open(page, { objects: tables(2000) })
  await scrollTo(page, 26 * 1200)
  await item(page, name(1205)).click({ button: 'right' })
  await expect(page.getByRole('menu', { name: name(1205) })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await item(page, name(1206)).focus()
  await page.keyboard.press('Shift+F10')
  await expect(page.getByRole('menu', { name: name(1206) })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(item(page, name(1206))).toBeFocused()
  // a mark opens a bar above the rows: they stay where they are
  const y = (await item(page, name(1206)).boundingBox())!.y
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menu', { name: name(1206) }).getByText('Organize').click()
  await page.getByRole('menuitem', { name: 'Mark / unmark' }).click()
  await expect(item(page, name(1206))).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('toolbar', { name: 'Marked items' })).toBeAttached()
  await expect.poll(async () => Math.round((await item(page, name(1206)).boundingBox())!.y - y)).toBe(0)
})

test('Pinned and Recent stand above the tables, fold, and the view stays when they change', async ({ page }) => {
  const given: Given = { objects: tables(2000), pinned: ['.' + name(1700)], recent: ['.' + name(3), '.' + name(1800)] }
  await open(page, given)
  await expect(item(page, name(1700))).toHaveCount(1) // the one under Pinned; its own row is far below
  await expect(item(page, name(1700))).toHaveAttribute('aria-setsize', '2003')
  await expect(item(page, name(3))).toHaveCount(2)
  const recent = tree(page).getByRole('button', { name: /^Recent/ })
  await recent.click()
  await expect(recent).toHaveAttribute('aria-expanded', 'false')
  await expect(item(page, name(1800))).toHaveCount(0)
  await recent.click()
  await expect(item(page, name(1800))).toHaveCount(1)
  // at the top the list stays at the top
  given.recent = ['.' + name(5), ...given.recent!]
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await expect(recent).toContainText('3')
  expect(await scrolled(page)).toBe(0)
  // further down, rows that come above do not move what is in view
  await scrollTo(page, 26 * 1000)
  const row = item(page, name(1010)), y = (await row.boundingBox())!.y
  given.recent = ['.' + name(7), '.' + name(8), ...given.recent!]
  given.objects = [table('t_0'), ...given.objects]
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await expect(row).toHaveAttribute('aria-setsize', '2007')
  await expect.poll(async () => Math.round((await row.boundingBox())!.y - y)).toBe(0)
})

test('the open table is reached from the grid when the list is scrolled away from it, and hiding the sidebar keeps its place', async ({ page }) => {
  await open(page, { objects: [table('customers'), ...tables(2000)] })
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' })
  await expect(grid).toHaveAttribute('aria-rowcount', '4')
  await scrollTo(page, 26 * 1500)
  await expect(item(page, name(1500))).toBeVisible()
  await grid.focus()
  for (let i = 0; i < 2; i++) { await page.keyboard.press('Control+d'); await page.keyboard.press('0'); await expect(tree(page)).toBeVisible({ visible: i === 1 }) }
  await expect(item(page, name(1500))).toBeVisible()
  expect(await inView(page, item(page, name(1500)))).toBe(true)
  await page.keyboard.press('Control+h')
  await expect(item(page, 'customers')).toBeFocused()
  await expect.poll(() => inView(page, item(page, 'customers'))).toBe(true)
})

test('folders of Redis keys: each level counts its own rows', async ({ page }) => {
  const objects = ['a:1', 'a:2', 'b', ...Array.from({ length: 500 }, (_, i) => `c:${String(i).padStart(3, '0')}`)].map(table)
  await open(page, { objects, caps: { Editor: 'redis' } })
  const rows = tree(page).getByRole('treeitem')
  await expect(rows).toHaveCount(3)
  await rows.first().focus()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'true')
  await expect(rows.nth(1)).toHaveAttribute('aria-level', '2')
  await expect(rows.nth(1)).toHaveAttribute('aria-setsize', '2')
  await expect(rows.nth(3)).toHaveAttribute('aria-posinset', '2')
  await expect(rows.nth(3)).toHaveAttribute('aria-setsize', '3')
  await rows.last().click()
  await scrollTo(page, 26 * 400)
  await expect(item(page, '400')).toHaveAttribute('aria-posinset', '401')
  await expect(item(page, '400')).toHaveAttribute('aria-setsize', '500')
  expect(await rows.count()).toBeLessThan(80)
})

// place is what stands still when the list goes away and comes back: its scroll position and the first row in view.
const place = (page: Page) => tree(page).evaluate((el) => {
  const top = el.getBoundingClientRect().top
  return { top: el.scrollTop, first: [...el.querySelectorAll('[data-sb-item]')].find((r) => r.getBoundingClientRect().bottom > top + 1)?.textContent }
})
const settle = (page: Page) => page.evaluate(() => new Promise((r) => setTimeout(r, 200))) // sizes are reported after the next frame

for (const [where, top] of [['far down', 26 * 1500], ['near the top', 300]] as const) {
  test(`hiding and showing the sidebar ${where} leaves the list where it was`, async ({ page }) => {
    await open(page, { objects: tables(3000), pinned: ['.' + name(9)], recent: ['.' + name(3)] }) // three headings above the rows
    await scrollTo(page, top); await settle(page)
    const was = await place(page)
    expect(was.top).toBe(top)
    for (let i = 0; i < 3; i++) {
      for (const shown of [false, true]) {
        await page.keyboard.press('Control+d'); await page.keyboard.press('0')
        await expect(tree(page)).toBeVisible({ visible: shown }); await settle(page)
      }
      expect(await place(page)).toEqual(was)
    }
  })
}

test('the sidebar hidden right after a scroll of its list, and shown later: the list still draws the rows it stands at', async ({ page }) => {
  await open(page, { objects: [table('customers'), ...tables(2000)] })
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' })
  await expect(grid).toHaveAttribute('aria-rowcount', '4')
  await grid.focus()
  for (const at of [1500, 300]) {
    await scrollTo(page, 26 * at)
    await page.keyboard.press('Control+d'); await page.keyboard.press('0') // within the 150 ms in which the list looks at its position once more
    await expect(tree(page)).toBeHidden()
    await page.waitForTimeout(400) // that look has happened, at a list that reads 0 while it is hidden
    await page.keyboard.press('Control+d'); await page.keyboard.press('0')
    await expect(item(page, name(at))).toBeVisible()
    expect(await inView(page, item(page, name(at)))).toBe(true)
    expect(await scrolled(page)).toBe(26 * at)
  }
})

test('the list keeps its place through a narrow window, the phone overlay and another browser tab', async ({ page, context }) => {
  await open(page, { objects: tables(3000), pinned: ['.' + name(9)] })
  await scrollTo(page, 26 * 1500); await settle(page)
  const was = await place(page)
  for (const width of [700, 320, 1280]) { await page.setViewportSize({ width, height: 800 }); await settle(page); expect(await place(page)).toEqual(was) }
  await page.setViewportSize({ width: 375, height: 800 })
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Control+d'); await page.keyboard.press('0'); await settle(page); expect(await place(page)).toEqual(was) } // slides in and out
  await page.setViewportSize({ width: 1280, height: 800 }); await settle(page)
  const other = await context.newPage()
  await other.goto('about:blank'); await other.bringToFront(); await settle(other)
  await page.bringToFront(); await settle(page); await other.close()
  expect(await place(page)).toEqual(was)
})

test('on Oracle the New schema key says that a schema is a user', async ({ page }) => {
  await open(page, { objects: [{ Schema: 'QA', Name: 'items', Kind: 'table', Detail: '' }], caps: { Dialect: 'oracle', Schemas: true, NoSchemaDDL: true } })
  await item(page, 'items').focus()
  await page.keyboard.press('Control+d')
  await page.keyboard.press('Alt+n')
  await expect(page.getByText('an Oracle schema is a user: use CREATE USER / DROP USER in the SQL editor')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
