import { expect, test, type Page } from '@playwright/test'

// One component that throws while it is drawn must not take the workspace, and the unsent changes in it, with it (web#267). Nothing in the
// app throws on demand, so the page is made to: by a wrong answer of the API, or by a function of the browser that the component calls.

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const tray = (page: Page) => page.getByRole('region', { name: 'Staged changes' })
const cell = (page: Page, name: string) => page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name, exact: true })

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await item(page, 'customers').click()
}
async function edit(page: Page, from: string, to: string) {
  await cell(page, from).dblclick()
  await page.getByRole('dialog').getByRole('textbox').first().fill(to)
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
}

test('a dialog that fails says so in its place, and the workspace and its staged changes stay', async ({ page }) => {
  await page.route('**/api/settings/schema', (r) => r.fulfill({ json: { fields: { not: 'a list' } } }))
  await connect(page)
  await edit(page, 'Ann', 'Anna')
  await page.keyboard.press('Control+d'); await page.keyboard.press(',')
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('This dialog could not be shown. The tabs and their unsent changes are kept.')
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tray(page)).toContainText('Anna')
  await expect(item(page, 'orders')).toBeVisible()
})

test('a cell editor that fails leaves the changes of its own tab, which can still be made and sent', async ({ page }) => {
  await connect(page)
  await edit(page, 'Paris', 'Lyon')
  await page.evaluate(() => { const w = window as any, was = TextEncoder.prototype.encode; TextEncoder.prototype.encode = function (s) { if (w.failing) throw new Error('made to fail'); return was.call(this, s) }; w.failing = true })
  await cell(page, 'Cy').dblclick()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByRole('alert')).toContainText('The editor of this cell could not be shown. Your unsent changes to the rows are kept.')
  await expect(dlg).toContainText('made to fail')
  await expect(tray(page)).toContainText('Lyon')
  await dlg.getByRole('button', { name: 'Try again' }).click() // still failing
  await expect(dlg.getByRole('alert')).toBeVisible()
  await page.evaluate(() => { (window as any).failing = false })
  await dlg.getByRole('button', { name: 'Try again' }).click()
  await expect(dlg.getByLabel('Value of name')).toHaveValue('Cy')
  await page.keyboard.press('Escape')
  await tray(page).getByRole('button', { name: 'Send changes' }).click()
  await expect(tray(page)).toBeHidden()
  await edit(page, 'Lyon', 'Paris') // as it was, for the other tests
  await tray(page).getByRole('button', { name: 'Send changes' }).click()
  await expect(tray(page)).toBeHidden()
})

test('a table tab that fails as a whole gets its staged changes back, and the other tabs keep theirs', async ({ page }) => {
  await connect(page)
  await edit(page, 'Ann', 'Anna')
  await item(page, 'orders').click() // in a tab of its own: the first one has changes
  await expect(cell(page, '10.5')).toBeVisible()
  await edit(page, '10.5', '11.5')
  // the tab counts its changes with Object.keys as it is drawn: the second change makes that throw
  await page.evaluate(() => { const w = window as any, was = Object.keys; w.failing = true; Object.keys = (o: any) => { if (w.failing && o && Object.values(o).some((v: any) => v && typeof v === 'object' && v.total === '666')) throw new Error('made to fail'); return was(o) } })
  await edit(page, '20', '666')
  const said = page.getByRole('alert').filter({ hasText: 'This tab could not be shown.' })
  await expect(said).toContainText('Its unsent changes are kept, and are back after Try again.')
  await page.getByRole('tab', { name: /customers/ }).click()
  await expect(tray(page)).toContainText('Anna')
  await page.getByRole('tab', { name: /orders/ }).click()
  await page.getByRole('button', { name: 'Close orders (has unsent changes)' }).click() // it still asks
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.evaluate(() => { (window as any).failing = false })
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(tray(page)).toContainText('11.5')
  await expect(cell(page, '11.5')).toBeVisible()
})

test('Try again gives the focus to the part that came back, and keeps it when the part fails once more', async ({ page }) => {
  let bad = true
  await page.route('**/objects?*', (r) => (bad ? r.fulfill({ json: { not: 'a list' } }) : r.continue()))
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  const said = page.getByRole('alert').filter({ hasText: 'The sidebar could not be shown.' }), again = page.getByRole('button', { name: 'Try again' })
  await expect(said).toBeVisible()
  await again.focus()
  const answer = page.waitForResponse('**/objects?*')
  await page.keyboard.press('Enter')
  await answer
  await expect(again).toBeFocused()
  bad = false
  await page.keyboard.press('Enter')
  await expect(item(page, 'customers')).toBeVisible()
  await expect(said).toHaveCount(0)
  await expect(page.getByTitle(/switch connection/).first()).toBeFocused() // the first control of the sidebar
})

test('a metrics board keeps the focus when its errors are closed and when its connection is opened', async ({ page }) => {
  await connect(page)
  const boards = (method: string, name: string, body?: object) => page.evaluate(async ([method, name, body]) => {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
    return (await fetch('/api/boards/' + name, { method, headers, body: body && JSON.stringify(body) })).status
  }, [method, name, body] as [string, string, object | undefined])
  expect(await boards('PUT', 'Broken', { Name: 'Broken', RefreshSecs: 0, Vars: [], Panels: [{ Title: 'Gone', Kind: 'number', Query: 'SELECT count(*) FROM not_there' }] })).toBe(200)
  expect(await boards('PUT', 'Elsewhere', { Name: 'Elsewhere', Connection: 'masked', RefreshSecs: 0, Vars: [], Panels: [{ Title: 'Sum', Kind: 'number', Query: 'SELECT 40 + 2' }] })).toBe(200) // no table: other specs add rows to theirs
  try {
    await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
    await page.keyboard.insertText('Metrics')
    await page.getByRole('option', { name: 'Metrics' }).first().click()
    const board = async (name: string) => { await page.getByRole('button', { name: 'Board', exact: true }).click(); await page.getByRole('menuitemradio', { name }).click() }
    await board('Broken')
    const errors = page.getByRole('button', { name: '1 error' }), dlg = page.getByRole('dialog', { name: 'Panel errors' })
    await errors.focus()
    await page.keyboard.press('Enter')
    await expect(dlg.getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    await expect(errors).toBeFocused()

    await board('Elsewhere')
    await page.getByRole('button', { name: 'Connect to masked' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('section').filter({ hasText: 'Sum' })).toContainText('42')
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeFocused()
  } finally { await boards('DELETE', 'Broken'); await boards('DELETE', 'Elsewhere') }
})
