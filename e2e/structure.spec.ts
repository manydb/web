import { expect, test, type Page } from '@playwright/test'

// The structure view of a table that changes: from elsewhere, and by its own rename.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).and(page.locator(':visible'))
async function runSQL(page: Page, sql: string) {
  await button(page, 'New query').first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
  await expect(page.getByRole('tablist', { name: 'Results' }).last().getByRole('tab').first()).toBeVisible()
}

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

test('Reload reads the columns again and asks before it drops a draft; a rename takes the tab along', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click() // shop, the last by name
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, 'CREATE TABLE moving (id INTEGER PRIMARY KEY, a TEXT)')
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'moving').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  await expect(page.getByLabel('Column 2 name')).toHaveValue('a')

  await runSQL(page, 'ALTER TABLE moving ADD COLUMN b TEXT')
  await page.getByRole('tab', { name: /^moving/ }).click()
  await page.getByLabel('Column 2 name').fill('draft')
  await page.evaluate(async () => { // somebody else, in a session of their own
    const call = (m: string, path: string, body?: unknown) => fetch('/api/sessions' + path, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }, body: JSON.stringify(body) })
    const { id } = await (await call('POST', '', { Name: 'shop' })).json()
    const r = await call('POST', `/${id}/exec`, { text: 'ALTER TABLE moving ADD COLUMN c TEXT', confirmed: true })
    if (!r.ok) throw new Error(await r.text())
    await call('DELETE', '/' + id)
  })
  await button(page, 'Preview changes').click()
  await expect(page.getByRole('alert').filter({ hasText: 'column c is new' })).toBeVisible()
  await button(page, 'Reload').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('Column 2 name')).toHaveValue('a')
  await expect(page.getByLabel('Column 3 name')).toHaveValue('b')
  await expect(page.getByLabel('Column 4 name')).toHaveValue('c')
  await expect(page.getByRole('alert')).toHaveCount(0) // it said to press Reload

  await page.getByLabel('Table name').fill('moved')
  await button(page, 'Preview changes').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByRole('tab', { name: /^moved/ })).toBeVisible()
  await expect(item(page, 'moved')).toBeVisible()
  await expect(page.getByLabel('Column 3 name')).toHaveValue('b')
  await expect(button(page, 'Preview changes')).toBeDisabled()
})

test('The structure editor by keyboard: the focus stays with what was pressed, moved or added', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await button(page, 'New query').first().click()
  await expect(page.locator('.cm-content').last()).toBeFocused() // typing goes into the new tab
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New view…' }).press('Enter')
  await expect(page.locator('.cm-content').last()).toBeFocused()

  await button(page, 'Open anything').first().click() // the search field says which result Enter would take
  await page.keyboard.type('customers')
  await expect(page.getByRole('combobox', { name: 'Search', exact: true })).toHaveAttribute('aria-activedescendant', (await page.getByRole('option', { name: 'customers' }).first().getAttribute('id'))!)
  await page.keyboard.press('Escape')

  // the columns are there before the indexes: a row added in between would be lost, so the editor waits
  await page.route('**/object/indexes?*', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue() })
  await item(page, 'customers').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open structure' }).press('Enter')
  await button(page, 'Add column').click()
  await page.keyboard.type('early')
  await expect(page.getByText('This table has no foreign keys.')).toBeVisible()
  await expect(page.getByLabel(/^Column \d+ name$/).last()).toHaveValue('early')
  await button(page, 'Discard').press('Enter')
  await button(page, 'Add column').press('Enter')
  await page.keyboard.type('note')
  const added = page.getByLabel(/^Column \d+ name$/).last()
  await expect(added).toHaveValue('note')
  await expect(added).toBeFocused()
  await page.getByRole('button', { name: 'Delete column note' }).press('Enter') // the row goes, the focus does not go with it
  await expect(button(page, 'Add column')).toBeFocused()
  await page.getByRole('button', { name: /^Delete column / }).last().press('Enter')
  await expect(page.getByRole('button', { name: /^Keep column / })).toBeFocused()
  await button(page, 'Preview changes').press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Preview changes')).toBeFocused()
})
