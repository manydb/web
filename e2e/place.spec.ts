import { expect, test, type Page } from '@playwright/test'

const close = (page: Page) => page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
test.afterEach(async ({ page }) => { await close(page) })

test('the tabs of a session that ended are not opened on another server without a question', async ({ page }) => {
  let place = 'one'
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { // where the connection leads is played: the test server has one place per connection
    if (r.request().method() === 'DELETE') return r.continue()
    const a = await r.fetch()
    return a.ok() ? r.fulfill({ response: a, json: { ...await a.json(), place } }) : r.fulfill({ response: a })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  const customers = page.getByRole('treeitem', { name: 'customers', exact: true }).last(), sql = `delete from customers where id = ${Date.now()}`
  const editor = page.locator('.cm-content').filter({ hasText: sql })
  await expect(customers).toBeVisible()
  for (const text of ['select 1', sql]) { // [editor] auto_save_tabs brings the first editor back by itself
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    await page.locator('.cm-content').last().click()
    await page.keyboard.insertText(text)
  }
  const again = async () => {
    await page.waitForFunction((t) => Object.entries(sessionStorage).some(([k, v]) => k.startsWith('manydb-tabs-') && v.includes(t)), sql)
    await close(page) // what a restart of the server does
    await page.reload()
    await page.getByRole('button', { name: 'Connect to shop again' }).click()
  }
  await again()
  await expect(editor).toHaveCount(1) // the same place: no question
  place = 'two'
  await again()
  const ask = page.getByRole('dialog', { name: 'shop goes to another server now' })
  await ask.getByRole('button', { name: 'Open them here' }).click()
  await expect(editor).toHaveCount(1)
  place = 'three'
  await again()
  await ask.getByRole('button', { name: 'Start without them' }).click()
  await expect(customers).toBeVisible()
  await expect(editor).toHaveCount(0)
})
