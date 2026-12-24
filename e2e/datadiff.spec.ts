// A plan that manydb worked out and that deletes rows is sent only once the number of its statements is typed, as in the terminal.
import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

const anything = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText(label)
  await page.getByRole('option', { name: label }).first().click()
}

async function runAll(page: Page, sql: string) {
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(sql)
  const answer = page.waitForResponse((r) => /\/exec(\/stream)?$/.test(new URL(r.url()).pathname))
  await page.getByRole('toolbar', { name: 'Query toolbar' }).getByRole('button', { name: 'Run all' }).click()
  await (await answer).finished()
  await expect(page.getByRole('progressbar', { name: 'Running' })).toHaveCount(0)
}

async function pick(page: Page, label: string, option: string) {
  await page.getByRole('dialog', { name: 'Data diff' }).getByLabel(label, { exact: true }).click()
  await page.getByRole('menuitemradio', { name: option, exact: true }).click()
}

test('a data diff that deletes a row asks for the number of its statements', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to shop' }).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await runAll(page, "drop table if exists diff_a; drop table if exists diff_b; create table diff_a(id integer primary key, v text); create table diff_b(id integer primary key, v text); insert into diff_a values (1,'a'),(9,'z'); insert into diff_b values (1,'b')")
  await page.getByRole('treeitem', { name: 'diff_a', exact: true }).last().dblclick() // the table that is changed is open
  const grid = page.getByRole('grid', { name: 'Table data' }).last()
  await expect(grid.getByRole('gridcell', { name: 'z', exact: true })).toBeVisible()
  const count = async () => { await runAll(page, 'select group_concat(id || v) from diff_a'); return page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell').first().innerText() }
  await anything(page, 'Data diff')
  await pick(page, 'From table', 'diff_a')
  await pick(page, 'To table', 'diff_b')
  await page.getByRole('button', { name: 'Plan changes' }).click()
  const plan = page.getByRole('dialog', { name: 'Send 2 statements?', exact: true })
  const ask = page.getByRole('dialog', { name: 'Send 2 statements? This deletes 1 row. This cannot be undone. Type 2 to confirm' })
  await plan.getByRole('button', { name: 'Send changes' }).click()
  await expect(ask).toBeVisible()
  await ask.getByRole('textbox').fill('1')
  await expect(ask.getByRole('button', { name: 'OK' })).toBeDisabled()
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(plan).toBeVisible() // nothing was sent: the preview is still there
  await plan.getByRole('button', { name: 'Send changes' }).click()
  await ask.getByRole('textbox').fill('2')
  await page.keyboard.press('Enter')
  await expect(plan).toHaveCount(0)
  await expect(page.getByText('data diff: 1 updated, 1 deleted', { exact: true })).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'b', exact: true })).toBeVisible() // and shows the new rows
  await expect(grid.getByRole('gridcell', { name: 'z', exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: /^Query/ }).first().click()
  expect(await count()).toBe('1b')
})

test('an open table with unsent changes keeps them, and says that the rows changed under it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to shop' }).click()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await runAll(page, "drop table if exists diff_c; drop table if exists diff_d; create table diff_c(id integer primary key, v text); create table diff_d(id integer primary key, v text); insert into diff_c values (1,'a'),(2,'keep'); insert into diff_d values (1,'b'),(2,'keep')")
  await page.getByRole('treeitem', { name: 'diff_c', exact: true }).last().dblclick()
  const grid = page.getByRole('grid', { name: 'Table data' }).last()
  await grid.getByRole('gridcell', { name: 'keep', exact: true }).dblclick()
  const edit = page.getByRole('dialog', { name: 'Edit v' })
  await edit.getByRole('textbox', { name: 'Value of v' }).fill('mine')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(grid.getByRole('gridcell', { name: 'mine', exact: true })).toBeVisible()
  await anything(page, 'Data diff')
  await pick(page, 'From table', 'diff_c')
  await pick(page, 'To table', 'diff_d')
  await page.getByRole('button', { name: 'Plan changes' }).click()
  await page.getByRole('dialog', { name: 'Send 1 statement?', exact: true }).getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByText('data diff: 1 updated', { exact: true })).toBeVisible()
  const note = page.getByText('The rows of this table changed meanwhile.')
  await expect(note).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'mine', exact: true })).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'a', exact: true })).toBeVisible()
  await note.getByRole('button', { name: 'Reload' }).click()
  await page.getByRole('dialog', { name: 'Discard pending changes?' }).getByRole('button', { name: 'Discard' }).click()
  await expect(note).toHaveCount(0)
  await expect(grid.getByRole('gridcell', { name: 'b', exact: true })).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'keep', exact: true })).toBeVisible()
})
