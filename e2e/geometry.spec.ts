import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

async function runSQL(page: Page, sql: string) {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
}

// The text of a geometry is the engine's, the same as in the terminal, and it is edited as text (engine#949).
test('a geometry is shown, copied to a new row and edited as text', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table if not exists places (id integer primary key, g blob);
    insert or replace into places values (1, x'0101000020E6100000000000000000F03F0000000000000040'), (2, x'01D1070000000000000000F03F00000000000000400000000000000840')`)
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await page.reload() // the sidebar reads the tables again
  await item(page, 'places').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  await expect(cell(1, 1)).toHaveText('SRID=4326;POINT(1 2)')
  await expect(cell(2, 1)).toHaveText('POINT M (1 2 3)')
  const dlg = page.getByRole('dialog'), value = dlg.getByLabel('Value of g')
  await cell(1, 1).dblclick()
  await expect(value).toHaveValue('SRID=4326;POINT(1 2)')
  await value.fill('SRID=4326;POINT(1 4)')
  await expect(dlg.getByRole('button', { name: 'Hex', exact: true })).toBeDisabled() // it would show the stored value
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cell(1, 1)).toHaveText('SRID=4326;POINT(1 4)')
  const staged = page.getByRole('region', { name: 'Staged changes' })
  await expect(staged).toContainText('SRID=4326;POINT(1 2)')
  // the copy of a row keeps the bytes, and reads as the row does
  await cell(2, 1).click()
  await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
  await expect(cell(3, 1)).toHaveText('POINT M (1 2 3)')
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged).toBeHidden()
  await expect(cell(1, 1)).toHaveText('SRID=4326;POINT(1 4)')
  // the map is a view of the bytes
  await cell(2, 1).dblclick()
  await dlg.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(dlg.getByRole('img', { name: 'Map of g' })).toBeVisible()
  await page.keyboard.press('Escape')
  // the result of a query comes another way, and has the same text
  await runSQL(page, 'select id, g, hex(g) from places order by id')
  const result = page.getByRole('grid', { name: 'Query result' }).last(), at = (r: number, c: number) => result.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  await expect(at(1, 2)).toHaveText('0101000020E6100000000000000000F03F0000000000001040')
  await expect(at(3, 1)).toHaveText('POINT M (1 2 3)')
  await expect(at(3, 2)).toHaveText('01D1070000000000000000F03F00000000000000400000000000000840')
  await runSQL(page, 'drop table places')
  await expect(page.getByRole('tab', { name: 'ok 1 drop table places' })).toBeVisible()
})
