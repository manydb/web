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
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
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
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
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
