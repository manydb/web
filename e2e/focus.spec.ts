// By keyboard only: whatever brings another tab to the front takes the focus into it, so the next key moves its cursor.
import { expect, test, type Page } from '@playwright/test'
import { forgetTables } from './state'

const press = async (page: Page, key: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(key) }
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name })
const grid = (page: Page) => page.getByRole('grid', { name: 'Table data' }).and(page.locator(':visible'))
// the arrow keys move the cursor of the table that shows
async function moves(page: Page, what: string, name: RegExp) {
  await expect(tab(page, name).last(), what).toHaveAttribute('aria-selected', 'true')
  await expect(grid(page), what).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(grid(page).getByRole('row', { selected: true }), what).toHaveCount(1)
  await page.keyboard.press('Escape')
}
async function anything(page: Page, name: string) {
  await press(page, 'p')
  await expect(page.getByRole('dialog').getByRole('option').first()).toBeVisible()
  await page.keyboard.insertText(name)
  await expect(page.getByRole('option', { name }).first()).toBeVisible()
  await page.keyboard.press('Enter')
}

test.beforeEach(async ({ page, request }) => {
  await forgetTables(request)
  await page.route('**/api/state/tabs*', (r) => r.fulfill({ json: r.request().method() === 'GET' ? [] : {} })) // not the tabs of an earlier test
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
})
test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

test('a tab that comes to the front by key has the focus', async ({ page }) => {
  // the rows come late: there is no grid yet when the tab opens
  await page.route(/\/rows$/, async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue() })
  await anything(page, 'customers')
  await moves(page, 'Open anything', /^customers/)
  await press(page, 'e')
  await expect(page.locator('.cm-content:visible')).toBeFocused()
  await page.keyboard.insertText('select 1')
  await anything(page, 'orders') // beside the query, in a tab of its own
  await moves(page, 'Open anything over an editor', /^orders/)
  await press(page, '[')
  await expect(page.locator('.cm-content:visible')).toBeFocused()
  await press(page, '[')
  await moves(page, 'previous tab', /^customers/)
  await press(page, '3')
  await moves(page, 'the third tab', /^orders/)
  await press(page, '[')
  await press(page, '[')
  await moves(page, 'two tabs back', /^customers/)
  await press(page, ']')
  await expect(page.locator('.cm-content:visible')).toBeFocused()
  await press(page, '3')
  await moves(page, 'the third tab again', /^orders/)

  // follow the foreign key of the first order
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight')
  await press(page, 'o')
  await expect(tab(page, /^customers/)).toHaveCount(2)
  await moves(page, 'follow the foreign key', /^customers/)
  await press(page, 'w')
  await expect(tab(page, /^customers/)).toHaveCount(1)
  await moves(page, 'close the tab', /^orders/)

  // a click in the sidebar leaves the keys there
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  await expect(grid(page)).toBeVisible()
  await page.waitForTimeout(700)
  await expect(grid(page)).not.toBeFocused()
})

test('the workspace that the keys go to has the focus', async ({ page }) => {
  await anything(page, 'customers')
  await moves(page, 'the first workspace', /^customers/)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to masked', exact: true }).click()
  await expect(page).toHaveURL(/\/s\//)
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await anything(page, 'orders')
  await moves(page, 'the second workspace', /^orders/)
  await press(page, '}')
  await moves(page, 'the next workspace', /^customers/)
})
