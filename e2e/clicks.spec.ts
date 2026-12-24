import { expect, test, type Locator, type Page } from '@playwright/test'

// #367
test('a double click opens a saved query and a history entry once, and runs once', async ({ page }) => {
  await page.route(/\/api\/queries$/, (r) => r.fulfill({ json: [{ Path: 'top.sql', Name: 'top', Folder: '', SQL: 'select 41 + 1' }] }))
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Saved queries', exact: true }).first().click()
  const tabs = page.getByRole('tab', { name: /top/ })
  await page.getByText('select 41 + 1').first().dblclick()
  await expect(tabs).toHaveCount(1)
  await page.waitForTimeout(300)
  await expect(tabs).toHaveCount(1)
  await page.getByRole('button', { name: 'Open', exact: true }).first().dblclick()
  await page.waitForTimeout(300)
  await expect(tabs).toHaveCount(2)
  const ran: string[] = []
  page.on('request', (r) => { if (/\/exec(\/stream)?$/.test(r.url())) ran.push(r.postData() ?? '') })
  await page.getByRole('button', { name: 'Run', exact: true }).last().dblclick()
  await expect(page.getByRole('gridcell', { name: '42' }).first()).toBeVisible()
  await page.waitForTimeout(300)
  expect(ran).toHaveLength(1)

  await page.getByRole('button', { name: 'History', exact: true }).first().click()
  const all = page.getByRole('tab').filter({ hasNotText: 'select 41 + 1' }), before = await all.count()
  expect(before).toBeGreaterThan(1)
  await page.locator('pre', { hasText: 'select 41 + 1' }).first().dblclick()
  await expect(all).toHaveCount(before + 1) // the tabs of the results are not counted: only the active query shows its own
  await page.waitForTimeout(300)
  await expect(all).toHaveCount(before + 1)
})

// #456. A double click at a hand's pace, with the list's answer coming while the button is down for the second time
const twice = async (page: Page, l: Locator, x = 12) => {
  const b = (await l.boundingBox())!, at = [b.x + x, b.y + b.height / 2] as const
  await page.mouse.move(...at)
  await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up()
  await page.waitForTimeout(80)
  await page.mouse.down({ clickCount: 2 }); await page.waitForTimeout(80); await page.mouse.move(at[0] + 1, at[1]); await page.mouse.up({ clickCount: 2 })
  await page.waitForTimeout(400) // what the second click would have done has happened by now
  return at
}
const marked = (page: Page) => page.evaluate(() => getSelection()!.toString())
const tabNames = (page: Page) => page.locator('[data-tabbar] [role=tab] > span:first-child')
const connect = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: 'Connect to shop' }).click(); await expect(rowsOf(page, 'customers').last()).toBeVisible() }
const rowsOf = (page: Page, name: string) => page.getByRole('tree', { name: 'Objects' }).locator('[data-sb-item]').filter({ has: page.locator(`[title="${name} (table)"], [title="${name} (view)"]`) })

test('a double click in the sidebar selects no text, and Recent waits until the pointer has left the list', async ({ page }) => {
  await page.route(/\/state\/touch/, async (r) => { await new Promise((f) => setTimeout(f, 140)); await r.continue() })
  await connect(page)
  const listed = page.getByRole('tree', { name: 'Objects' }).locator('[data-sb-item] [title$=")"]'), out = () => page.mouse.move(700, 500)
  const first = (...l: string[]) => expect.poll(async () => (await listed.allTextContents()).slice(0, 3)).toEqual(l)
  for (const n of ['orders', 'customers', 'big_orders']) { await rowsOf(page, n).last().click(); await out() }
  await first('big_orders', 'customers', 'orders')
  // opened by key, with the pointer resting on the list: shown at once
  await rowsOf(page, 'customers').last().click()
  await rowsOf(page, 'orders').last().focus(); await page.keyboard.press('Enter')
  await first('orders', 'customers', 'big_orders')
  await rowsOf(page, 'big_orders').last().click(); await out()
  await first('big_orders', 'orders', 'customers')
  const tabs = await tabNames(page).allTextContents(), before = await listed.allTextContents()
  const at = await twice(page, rowsOf(page, 'customers').first(), 50) // on the name, under Recent
  expect(await marked(page)).toBe('')
  await expect(tabNames(page)).toHaveText([...tabs, 'customers'])
  expect(await listed.allTextContents()).toEqual(before)
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest('[data-sb-item]')!.textContent, at)).toContain('customers')
  // the next one, still in the list: the row under the pointer is the one that was there
  await twice(page, rowsOf(page, 'orders').first(), 50)
  expect(await marked(page)).toBe('')
  expect(await listed.allTextContents()).toEqual(before)
  await expect(tabNames(page)).toHaveText([...tabs, 'customers', 'orders'])
  await out()
  await first('orders', 'customers', 'big_orders')
  // under Tables
  await twice(page, rowsOf(page, 'customers').last(), 50)
  expect(await marked(page)).toBe('')
})

test('a double click that opens from another list selects no text and presses nothing of what comes up', async ({ page }) => {
  await page.route(/\/api\/queries$/, (r) => r.fulfill({ json: [{ Path: 'top.sql', Name: 'top', Folder: '', SQL: 'select 41 + 1', Shared: true }] }))
  await page.goto('/')
  await twice(page, page.getByRole('listitem', { name: /^shop,/ }).getByText('SQLite'), 200) // the start page
  await expect(rowsOf(page, 'customers').last()).toBeVisible()
  expect(await marked(page)).toBe('')
  // Open anything: the empty part of the table that comes up takes a double click for a new row
  await page.getByRole('button', { name: /anything/i }).first().click()
  await page.getByRole('combobox', { name: 'Search' }).fill('orders')
  await twice(page, page.getByRole('option').first(), 80)
  await expect(page.getByRole('grid', { name: 'Table data' })).toBeVisible()
  expect(await marked(page)).toBe('')
  await expect(page.getByText('staged change')).toHaveCount(0)
  await expect(tabNames(page).filter({ hasText: /^orders$/ })).toHaveCount(1)
  // the tabs
  await twice(page, tabNames(page).first(), 30)
  expect(await marked(page)).toBe('')
  // saved queries, a drop-down over them, and the history
  await page.getByRole('button', { name: 'Saved queries', exact: true }).first().click()
  await page.getByRole('button', { name: 'Sort queries' }).click()
  await twice(page, page.getByRole('menuitemradio').last(), 30)
  expect(await marked(page)).toBe('')
  await expect(tabNames(page).filter({ hasText: 'top' })).toHaveCount(0)
  const sql = page.locator('pre', { hasText: 'select 41 + 1' }).first()
  await twice(page, sql)
  expect(await marked(page)).toBe('')
  await expect(tabNames(page).filter({ hasText: 'top' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Run', exact: true }).last().click()
  await expect(page.getByRole('gridcell', { name: '42' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'History', exact: true }).first().click()
  await expect(sql).toBeVisible()
  const n = await page.locator('[data-tabbar] [role=tab]').count()
  await twice(page, sql)
  expect(await marked(page)).toBe('')
  await expect(page.locator('[data-tabbar] [role=tab]')).toHaveCount(n + 1)
  // a drag still selects its text
  const b = (await sql.boundingBox())!
  await page.mouse.move(b.x + 2, b.y + 8); await page.mouse.down(); await page.mouse.move(b.x + 60, b.y + 8, { steps: 4 })
  expect(await marked(page)).toMatch(/^select/)
  await page.mouse.up()
})
