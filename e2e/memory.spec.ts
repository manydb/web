import { expect, test } from '@playwright/test'

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

// The page once kept the rows of every table tab that was closed or replaced.
test('a table tab that is replaced or closed gives its rows back', async ({ page }) => {
  await page.goto('/')
  const sql = (text: string) => page.evaluate(async (text) => {
    const call = (m: string, path: string, body?: unknown) => fetch('/api/sessions' + path, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }, body: JSON.stringify(body) })
    const { id } = await (await call('POST', '', { Name: 'shop' })).json()
    const r = await call('POST', `/${id}/exec`, { text, confirmed: true })
    await call('DELETE', '/' + id)
    if (!r.ok) throw new Error(await r.text())
  }, text)
  await expect(page.getByRole('button', { name: /^Connect to / })).toHaveCount(4)
  await sql("drop table if exists heavy; create table heavy (id integer primary key, v text); insert into heavy values (1, hex(zeroblob(750000))), (2, hex(zeroblob(750000)))")
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop, the last by name
  const item = (name: string) => page.getByRole('treeitem', { name, exact: true }).last()
  const cell = (name: string) => page.getByRole('grid', { name: 'Table data' }).and(page.locator(':visible')).getByRole('gridcell', { name }).first()
  const cdp = await page.context().newCDPSession(page)
  const heap = async () => { // in MB, once the tab kept for a double click is gone too
    await page.waitForTimeout(900)
    for (let n = 0; n < 3; n++) await cdp.send('HeapProfiler.collectGarbage')
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6
  }
  const look = async () => { await item('heavy').click(); await expect(cell('0000')).toBeVisible(); await item('customers').click(); await expect(cell('ann@x.io')).toBeVisible() }
  await look()
  const before = await heap()
  for (let n = 0; n < 6; n++) await look()
  for (let n = 0; n < 2; n++) {
    await item('heavy').dblclick()
    await expect(cell('0000')).toBeVisible()
    await page.getByRole('button', { name: 'Close heavy' }).click()
    await expect(cell('ann@x.io')).toBeVisible()
  }
  expect(await heap() - before).toBeLessThan(8) // eight looks at 3 MB of rows
  await sql('drop table heavy')
})
