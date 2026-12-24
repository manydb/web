import { expect, test, type Page } from '@playwright/test'

// A generated column takes no value (manydb/engine#970): its cells open to be read, Tab passes them over, and nothing is staged for them.

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

async function runSQL(page: Page, sql: string) {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
}

test('a cell of a generated column is only read, in a table and in a result', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table if not exists made (id integer primary key, twice int generated always as (id * 2), name text); insert or replace into made (id, name) values (1, 'Ann'), (2, 'Bob')`)
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await page.reload() // the sidebar reads the tables again
  await item(page, 'made').click()
  const dlg = page.getByRole('dialog')
  const look = async (grid: ReturnType<Page['getByRole']>) => {
    const cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
    await cell(1, 1).dblclick()
    await expect(dlg.getByRole('status')).toContainText('twice is a generated column')
    await expect(dlg.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await cell(1, 0).dblclick() // Tab goes from id to name
    await page.keyboard.press('Tab')
    await expect(dlg.getByLabel('Value of name')).toHaveValue('Ann')
    await page.keyboard.press('Escape')
  }
  await look(page.getByRole('grid', { name: 'Table data' }))
  await expect(page.getByRole('region', { name: 'Staged changes' })).toHaveCount(0)
  await runSQL(page, 'select * from made')
  await expect(page.getByRole('tab', { name: /select/ }).last()).toBeVisible()
  await look(page.getByRole('grid').last())
})
