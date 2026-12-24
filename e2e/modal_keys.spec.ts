import { expect, test, type Page } from '@playwright/test'

// Nothing behind an open dialog, palette or menu reacts to a shortcut, as in the terminal.

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const press = async (page: Page, k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Tabs' }).getByRole('tab')

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

test('no shortcut acts behind a dialog', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click() // locked: its tables do not change
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), dialog = page.getByRole('dialog')
  for (const [was, now] of [['Cy', 'Cyd'], ['Ann', 'Anna']]) { // two rows: Discard asks
    await grid.getByRole('gridcell', { name: was, exact: true }).dblclick()
    await dialog.getByRole('textbox', { name: 'Value of name' }).fill(now)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(grid.getByRole('gridcell', { name: now, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('region', { name: 'Staged changes' })).toBeVisible()
  const count = await tabs(page).count(), sent: string[] = []
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname) })

  // what each key does with nothing in front of the table: send, a tab closed or opened, a page, the sidebar, undo, another dialog
  const KEYS = ['s', 'w', 'e', 'd', 'm', '0', 'z', 'Backspace', '?', ':', 'r', 'n', '1', '"', 'Shift+S', 'Shift+K', ',']
  const surfaces: [string, () => Promise<void>][] = [
    ['a confirmation', () => press(page, 'Backspace')],
    ['the settings', () => press(page, ',')],
    ['the help', () => press(page, '?')],
    ['the palette', () => page.getByRole('button', { name: 'Open anything', exact: true }).first().click()],
    ['the plan', () => page.getByRole('button', { name: 'Send changes' }).first().click()],
    ['a cell editor', () => grid.getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()],
  ]
  for (const [name, open] of surfaces) await test.step(name, async () => {
    await open()
    await expect(dialog).toHaveCount(1)
    const title = await dialog.getAttribute('aria-label') ?? await dialog.getByRole('heading').first().textContent()
    await page.waitForTimeout(200) // what the dialog itself asks for on opening
    sent.length = 0
    for (const k of KEYS) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()) // not typed into a field, nor a press of the button that has the focus
      await press(page, k)
    }
    await page.waitForTimeout(200)
    expect(sent).toEqual([])
    await expect(dialog).toHaveCount(1)
    expect(await dialog.getAttribute('aria-label') ?? await dialog.getByRole('heading').first().textContent()).toBe(title)
    await expect(tabs(page)).toHaveCount(count)
    await expect(page.getByRole('status', { name: 'Keys after the prefix' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(grid.getByRole('gridcell', { name: 'Cyd', exact: true })).toBeVisible() // still staged
    await expect(page.getByRole('region', { name: 'Staged changes' })).toBeVisible()
  })

  await test.step('a menu', async () => {
    await grid.getByRole('gridcell', { name: 'Bob', exact: true }).click({ button: 'right' })
    await expect(page.getByRole('menu')).toBeVisible()
    sent.length = 0
    for (const k of ['s', 'w', 'e']) await press(page, k)
    await expect(tabs(page)).toHaveCount(count)
    expect(sent).toEqual([])
    await page.keyboard.press('Escape')
  })

  // and with everything closed they work again
  await press(page, 'e')
  await expect(tabs(page)).toHaveCount(count + 1)
})

test('a small menu opened by its key has the focus, keeps the keys from the grid, and gives the focus back', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), menu = page.getByRole('dialog', { name: 'Columns to show' }), box = (n: string) => menu.getByRole('checkbox', { name: n, exact: true })
  const bob = grid.getByRole('gridcell', { name: 'Bob', exact: true })
  await bob.click()
  await press(page, 'Alt+f')
  await expect(box('id')).toBeFocused() // four columns: there is no search field to take it
  await page.keyboard.press('x')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(1) // no cell editor under it
  await page.keyboard.press('ArrowDown')
  await expect(box('name')).toBeFocused()
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
  await expect(box('city')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(grid.getByRole('columnheader', { name: 'city' })).toHaveCount(0)
  await expect(box('city')).toBeFocused()
  await page.keyboard.press('Tab') // round to the top
  await expect(menu.getByRole('button', { name: 'Show all' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(grid.getByRole('columnheader', { name: 'city' })).toHaveCount(1)
  await expect(menu.getByRole('button', { name: 'Hide all' })).toBeFocused() // Show all is greyed out now
  await page.keyboard.press('Shift+Tab')
  await expect(box('city')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(grid).toBeFocused()
  await expect(grid.getByRole('checkbox', { checked: true })).toHaveCount(0) // x marked no row

  await bob.click()
  for (const [name, open] of [['the column header menu', () => press(page, 'Alt+Shift+h')], ['the cell menu', () => page.keyboard.press('Shift+F10')]] as const) await test.step(name, async () => {
    await open()
    await expect(page.getByRole('menu').getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(grid).toBeFocused()
  })
})

test('a menu whose first entry is greyed out puts the focus on the next one', async ({ page }) => {
  await page.route('**/api/meta', async (r) => { const a = await r.fetch(), m = await a.json(); m.menus.grid[0].ui = 'tui'; await r.fulfill({ response: a, json: m }) })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await item(page, 'customers').click()
  await page.getByRole('gridcell', { name: 'Bob', exact: true }).click()
  await page.keyboard.press('Shift+F10')
  const entries = page.getByRole('menu').getByRole('menuitem')
  await expect(entries.first()).toBeDisabled()
  await expect(page.getByRole('menu').locator('[role=menuitem]:not(:disabled)').first()).toBeFocused()
})
