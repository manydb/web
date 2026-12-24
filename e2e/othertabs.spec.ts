// What is written to a table from another tab shows in every open tab of it (engine#947).
import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

async function runAll(page: Page, sql: string) {
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(sql)
  const answer = page.waitForResponse((r) => /\/exec(\/stream)?$/.test(new URL(r.url()).pathname))
  await page.getByRole('toolbar', { name: 'Query toolbar' }).getByRole('button', { name: 'Run all' }).click()
  await (await answer).finished()
  await expect(page.getByRole('progressbar', { name: 'Running' })).toHaveCount(0)
}

test('a commit in one tab, and a statement in a query tab, show in the other tabs of the table', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to shop' }).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await runAll(page, "drop table if exists twice; create table twice(id integer primary key, v text); insert into twice values (1,'one'),(2,'two')")
  const query = page.getByRole('tab', { name: /^Query/ }).last(), table = page.getByRole('tab', { name: /^twice/ })
  for (const n of [1, 2]) {
    await page.getByRole('treeitem', { name: 'twice', exact: true }).last().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Open in new tab' }).click()
    await expect(table).toHaveCount(n)
  }
  const cell = (v: string) => page.getByRole('grid', { name: 'Table data' }).filter({ visible: true }).getByRole('gridcell', { name: v, exact: true })
  const edit = async (from: string, to: string) => {
    await cell(from).dblclick()
    const dialog = page.getByRole('dialog', { name: 'Edit v' })
    await dialog.getByRole('textbox', { name: 'Value of v' }).fill(to)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(cell(to)).toBeVisible()
  }
  const commit = async () => { await page.keyboard.press('Control+d'); await page.keyboard.press('s'); await expect(page.getByText('Changes sent', { exact: true })).toBeVisible() }
  await edit('two', 'TWO')
  await commit()
  await table.first().click()
  await expect(cell('TWO')).toBeVisible()

  // a statement of a query tab, while this tab holds an unsent change
  await edit('one', 'mine')
  await query.click()
  await runAll(page, "update twice set v = 'three' where id = 2")
  await table.last().click()
  await expect(cell('three')).toBeVisible()
  await table.first().click()
  await expect(cell('mine')).toBeVisible()
  await expect(cell('TWO')).toBeVisible()
  await expect(page.getByText('The rows of this table changed meanwhile.').filter({ visible: true })).toBeVisible()

  // in a transaction it shows once that has ended
  await query.click()
  await runAll(page, "begin; update twice set v = 'four' where id = 2")
  await table.last().click()
  await expect(cell('three')).toBeVisible()
  await query.click()
  await runAll(page, 'commit')
  await table.last().click()
  await expect(cell('four')).toBeVisible()
})
