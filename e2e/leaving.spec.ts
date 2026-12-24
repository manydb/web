import { expect, test, type Page, type Request } from '@playwright/test'

// What a tab or a dialog asked the server for ends with it: the server stops the statement when the request is given up.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

// hold leaves the requests that match without an answer, and counts those that wait and those that were given up
async function hold(page: Page, path: RegExp, body = '') {
  const waits = new Set<Request>(), n = { get open() { return waits.size }, ended: 0 }
  await page.route(path, (r) => { if (!r.request().postData()?.includes(body)) return r.fallback(); waits.add(r.request()) })
  page.on('requestfailed', (r) => { if (waits.delete(r)) n.ended++ })
  return n
}

test('the count of a table ends with its tab and with its filter', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(item(page, 'customers')).toBeVisible()
  const counts = await hold(page, /\/api\/sessions\/[^/]+\/count$/)
  for (const t of ['customers', 'orders']) {
    await item(page, t).click()
    await expect(page.getByRole('tab', { name: new RegExp(`^${t}`), selected: true })).toBeVisible()
    await expect.poll(() => counts.open).toBe(1)
    await page.keyboard.press('Control+d')
    await page.keyboard.press('w')
    await expect(page.getByRole('tab', { name: new RegExp(`^${t}`) })).toHaveCount(0)
    await expect.poll(() => counts.open).toBe(0)
  }
  expect(counts.ended).toBe(2)
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  // with a filter the estimate of the whole table is asked for first, then the count
  const filtered = await hold(page, /\/api\/sessions\/[^/]+\/count$/, '"estimate":false')
  const filter = encodeURIComponent(JSON.stringify({ Filters: [{ Column: 'name', Op: '=', Value: 'Bob', Enabled: true }] }))
  await page.goto(`${page.url().replace(/\/t\/.*$/, '')}/t/-/customers?filter=${filter}`)
  await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
  await expect.poll(() => filtered.open).toBe(1)
  await page.getByRole('textbox', { name: 'Filter value' }).fill('Ann')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  await expect.poll(() => filtered.ended).toBe(1)
  await expect.poll(() => filtered.open).toBe(1)
})

test('what a dialog asked for ends when it closes', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(item(page, 'customers')).toBeVisible()
  const diffs = await hold(page, /\/tools\/data-diff$/)
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText('Data diff')
  await page.getByRole('option', { name: 'Data diff' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Data diff' })
  for (const [label, table] of [['From table', 'customers'], ['To table', 'orders']]) {
    await dialog.getByLabel(label).click()
    await page.getByRole('menuitemradio', { name: table }).click()
  }
  await dialog.getByRole('button', { name: 'Plan changes' }).click()
  await expect.poll(() => diffs.open).toBe(1)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect.poll(() => diffs.open).toBe(0)
  expect(diffs.ended).toBe(1)
})
