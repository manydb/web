import { expect, test } from '@playwright/test'

// The workspace frame: the sidebar holds the connection and the status line while it is on screen, and one bar above the
// tabs holds them when it is not. There is one of each at any time, and what a narrow tab row hides stays within reach.

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

test('the sidebar holds the connection and the status line; hidden, a bar above the tabs holds them', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  const side = page.locator('[data-ctx=sidebar]'), tree = page.getByRole('tree', { name: 'Objects' })
  const switcher = page.getByTitle(/: switch connection$/), status = page.getByRole('contentinfo', { name: 'Status' })
  await expect(tree).toBeVisible()
  // in the sidebar, once
  await expect(side.getByTitle(/: switch connection$/)).toBeVisible()
  await expect(side.getByRole('contentinfo', { name: 'Status' })).toBeVisible()
  await expect(side.getByRole('button', { name: 'Disconnect', exact: true })).toBeVisible()
  await expect(switcher).toHaveCount(1)
  await expect(status).toHaveCount(1)
  // the connection's menu opens from there
  await switcher.click()
  await expect(page.getByRole('menuitem', { name: 'All connections' })).toBeVisible()
  await page.keyboard.press('Escape')

  // the sidebar hidden: the same controls, once, in a bar above the tabs and a line under the page
  await page.keyboard.press('Control+d'); await page.keyboard.press('0')
  await expect(tree).toBeHidden()
  await expect(switcher).toBeVisible()
  await expect(switcher).toHaveCount(1)
  await expect(status).toBeVisible()
  await expect(status).toHaveCount(1)
  expect((await switcher.boundingBox())!.y).toBeLessThan(40)
  await expect(page.getByRole('button', { name: 'Disconnect', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open anything', exact: true }).first()).toBeVisible() // first: an empty workspace offers it in its page too
  await expect(status.getByTitle(/^Reconnect: closes/)).toBeVisible()

  // and back
  await page.keyboard.press('Control+d'); await page.keyboard.press('0')
  await expect(tree).toBeVisible()
  await expect(side.getByTitle(/: switch connection$/)).toBeVisible()
  await expect(switcher).toHaveCount(1)
  await expect(status).toHaveCount(1)
})

test('beside the tabs, Open anything gives way by the room the row has and keeps its name; the open tab stays in view', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('tree', { name: 'Objects' })).toBeVisible()
  const find = page.getByRole('button', { name: 'Open anything', exact: true }).first(), add = page.getByRole('button', { name: 'New query tab' }) // first: an empty workspace offers it in its page too
  await expect(find).toBeVisible()
  expect((await find.boundingBox())!.width).toBeGreaterThan(150) // a field to look at, with its words and its key
  await expect(find).toContainText('Open anything')
  for (let i = 0; i < 6; i++) await add.click() // more tabs than the row will hold beside a side panel
  const open = page.locator('[data-tabbar] [role=tab][aria-selected=true]')
  await expect(open).toBeInViewport({ ratio: 1 })
  // a side panel takes room from the row: only the icon is left, still a button of the same name
  await page.getByRole('button', { name: 'History', exact: true }).first().click()
  await expect(page.getByPlaceholder('Search history')).toBeVisible()
  await expect(find).toBeVisible()
  expect((await find.boundingBox())!.width).toBeLessThan(60)
  await expect(open).toBeInViewport({ ratio: 1 }) // brought back into view under the narrower row
  await find.click()
  await expect(page.getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).first()).toBeFocused()
  await page.keyboard.press('Escape')
  // the panel closed: the field is back
  await page.getByRole('button', { name: 'History', exact: true }).first().click()
  await expect(page.getByPlaceholder('Search history')).toHaveCount(0)
  expect((await find.boundingBox())!.width).toBeGreaterThan(150)
})

test('in a page zoomed to 200% the rows of a result and of a table can be reached', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop, the last by name
  const orders = page.getByRole('treeitem', { name: 'orders', exact: true }).last()
  await expect(orders).toBeVisible()
  await page.locator('body').press('Control+d')
  await page.keyboard.press('e')
  const editor = page.locator('.cm-content:visible')
  await editor.click()
  await page.keyboard.insertText('with recursive n(i) as (select 1 union all select i + 1 from n where i < 50) select i from n')
  await page.keyboard.press('ControlOrMeta+Enter')
  const result = page.getByRole('grid', { name: 'Query result' })
  await expect(result.getByRole('gridcell', { name: '1', exact: true })).toBeVisible()
  const height = async (l: typeof result) => (await l.boundingBox())!.height
  expect(Math.round(await height(page.locator('.cm-editor:visible')))).toBe(150) // room enough: the editor has the height it was given
  await page.setViewportSize({ width: 640, height: 400 }) // a window of 1280 x 800 at 200%
  expect(await height(result)).toBeGreaterThanOrEqual(120)
  await result.hover() // brings it into view
  await page.mouse.wheel(0, 5000)
  await expect(result.getByRole('gridcell', { name: '50', exact: true })).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1280, height: 800 })
  await orders.click()
  const table = page.getByRole('grid', { name: 'Table data' }), foot = page.getByLabel('Rows per page')
  await table.getByRole('gridcell', { name: '10.5' }).click()
  await page.getByRole('button', { name: 'Filters' }).click()
  await page.getByRole('button', { name: 'Delete row' }).click()
  await page.setViewportSize({ width: 640, height: 400 })
  expect(await height(table)).toBeGreaterThanOrEqual(120)
  await table.getByRole('gridcell', { name: '10.5' }).scrollIntoViewIfNeeded()
  await expect(table.getByRole('gridcell', { name: '10.5' })).toBeInViewport({ ratio: 1 })
  await foot.scrollIntoViewIfNeeded()
  await expect(foot).toBeInViewport({ ratio: 1 })
  await foot.click({ trial: true }) // nothing lies over it
})

test('a table opened by a double click comes into view in a tab bar that scrolls', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  const item = (n: string) => page.getByRole('treeitem', { name: n, exact: true }).last(), add = page.getByRole('button', { name: 'New query tab' })
  await expect(item('customers')).toBeVisible()
  await item('customers').click()
  for (let i = 0; i < 9; i++) await add.click()
  await page.locator('[data-tabbar] [role=tab]').filter({ hasText: 'customers' }).click() // a table tab is showing: the first click of the double click takes its place
  const open = page.locator('[data-tabbar] [role=tab][aria-selected=true]'), left = async () => (await add.boundingBox())!.x - (await open.boundingBox())!.x - (await open.boundingBox())!.width
  await expect(open).toContainText('customers')
  await item('orders').dblclick()
  await expect(open).toContainText('orders')
  await expect(open).toBeInViewport({ ratio: 1 })
  await expect.poll(left).toBeGreaterThanOrEqual(-1) // not under the + either
})
