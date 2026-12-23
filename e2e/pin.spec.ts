import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ context }) => {
  for (const page of context.pages()) await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

// run writes sql over what the editor holds and waits for the answer
async function run(page: Page, sql: string) {
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(sql)
  const answer = page.waitForResponse((r) => /\/exec(\/stream)?$/.test(new URL(r.url()).pathname))
  await page.getByRole('toolbar', { name: 'Query toolbar' }).getByRole('button', { name: 'Run all' }).click()
  await (await answer).finished()
  await expect(page.getByRole('progressbar', { name: 'Running' })).toHaveCount(0)
}

// Both browser tabs call their first editor "Query 1", and the server keeps one connection per editor.
test('a COMMIT in one browser tab does not commit the transaction of another', async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage()
  await a.goto('/')
  await a.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(a.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await b.goto(a.url()) // the same workspace
  await expect(b.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  for (const page of [a, b]) await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await run(a, "begin; update customers set city = 'not committed' where id = 2")
  await expect(a.getByText('transaction open')).toBeVisible()
  await run(b, 'begin; select 1; commit')
  await run(a, 'rollback')
  await run(a, 'select city from customers where id = 2')
  await expect(a.getByRole('grid', { name: 'Query result' }).getByRole('gridcell')).toHaveText('Paris')
})
