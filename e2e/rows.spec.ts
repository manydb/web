// A result whose rows are read again after a commit, slowly and in another order: what is open on a row stays on that row, and an answer that
// is not wanted any more changes nothing.
import { expect, test, type Page, type Route } from '@playwright/test'

const TABLE = 'late_rows'
const pane = (page: Page) => page.getByRole('toolbar', { name: 'Query toolbar' }).last()
const result = (page: Page) => page.getByRole('grid', { name: 'Query result' }).last()
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Edit the result' })
async function run(page: Page, sql: string) {
  await page.locator('.cm-content').last().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(sql)
  await pane(page).getByRole('button', { name: 'Run all' }).click()
}
// what another connection to the same workspace does and reads
const sql = (page: Page, text: string) => page.evaluate(async (text) => {
  const sid = Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))[0]
  const r = await fetch(`/api/sessions/${sid}/exec`, { method: 'POST', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? ''), 'Content-Type': 'application/json' }, body: JSON.stringify({ text, limit: 0, confirmed: true, tab: 'other' }) })
  if (!r.ok) throw new Error(await r.text())
  return (await r.json()).results.at(-1).cells as string[][]
}, text)
const inDatabase = async (page: Page) => Object.fromEntries(await sql(page, `select id, v from ${TABLE} order by id`))

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await sql(page, `drop table if exists ${TABLE}; create table ${TABLE} (id integer primary key, name text, v text); insert into ${TABLE} values (1,'Name 1','b1'),(2,'Name 2','b2'),(3,'Name 3','b3'),(4,'Name 4','b4'),(5,'Name 5','b5'),(6,'Name 6','b6')`)
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await run(page, `select * from ${TABLE} order by v`)
  await expect(result(page).getByRole('gridcell', { name: 'Name 6', exact: true })).toBeVisible()
})
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await sql(page, `drop table if exists ${TABLE}`).catch(() => {})
  await page.evaluate(async () => { // the server holds a limited number of sessions
    for (const sid of Object.values<string>(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

// the statement that reads the rows again is held until the answer is called
async function hold(page: Page, sql: string) {
  const held: Route[] = []
  await page.route(/\/exec$/, (r) => { if (r.request().postDataJSON().text !== sql) return r.continue(); held.push(r) })
  return { held, go: async () => { for (const r of held.splice(0)) await r.continue() } }
}
const cellOf = (page: Page, name: string, col: number) => result(page).getByRole('row').filter({ has: page.getByRole('gridcell', { name, exact: true }) }).getByRole('gridcell').nth(col)
async function edit(page: Page, name: string, v: string) {
  await cellOf(page, name, 2).dblclick()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Value of v' }).fill(v)
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
}
const send = (page: Page) => bar(page).getByRole('button', { name: /^Send changes/ }).click()
const names = (page: Page) => result(page).locator('[data-c="1"][role=gridcell]').allTextContents()

test('a cell that is open when the rows come back in another order is saved to its own row', async ({ page }) => {
  const again = await hold(page, `select * from ${TABLE} order by v`)
  await edit(page, 'Name 1', 'z1') // the first row becomes the last: every other one moves up
  await send(page)
  await expect.poll(() => again.held.length).toBe(1)
  await cellOf(page, 'Name 5', 2).dblclick()
  const editor = page.getByRole('dialog').getByRole('textbox', { name: 'Value of v' })
  await editor.fill('meant for 5')
  await again.go()
  await expect.poll(() => names(page)).toEqual(['Name 2', 'Name 3', 'Name 4', 'Name 5', 'Name 6', 'Name 1'])
  await expect(editor).toHaveValue('meant for 5')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cellOf(page, 'Name 5', 2)).toHaveText('meant for 5')
  await send(page)
  await expect.poll(() => inDatabase(page)).toEqual({ 1: 'z1', 2: 'b2', 3: 'b3', 4: 'b4', 5: 'meant for 5', 6: 'b6' })
})

test('Set value and the cursor stay on their rows, and an editor whose row is gone closes with a message', async ({ page }) => {
  const again = await hold(page, `select * from ${TABLE} order by v`)
  await edit(page, 'Name 1', 'z1')
  await send(page)
  await expect.poll(() => again.held.length).toBe(1)
  await cellOf(page, 'Name 3', 2).click()
  await cellOf(page, 'Name 4', 2).click({ modifiers: ['Shift'] }) // two rows
  await bar(page).getByRole('button', { name: 'Set value' }).click()
  await again.go()
  await expect.poll(() => names(page)).toEqual(['Name 2', 'Name 3', 'Name 4', 'Name 5', 'Name 6', 'Name 1'])
  await page.getByRole('dialog').getByRole('textbox', { name: 'Value', exact: true }).fill('set')
  await page.keyboard.press('Enter')
  await expect(cellOf(page, 'Name 3', 2)).toHaveText('set')
  await expect(cellOf(page, 'Name 4', 2)).toHaveText('set')
  await expect(cellOf(page, 'Name 5', 2)).toHaveText('b5')
  await send(page)
  await expect.poll(() => again.held.length).toBe(1)
  await cellOf(page, 'Name 6', 1).click()
  await again.go()
  await expect.poll(() => names(page)).toEqual(['Name 2', 'Name 5', 'Name 6', 'Name 3', 'Name 4', 'Name 1'])
  await expect(result(page).getByRole('row', { selected: true }).getByRole('gridcell').nth(1)).toHaveText('Name 6')

  // the row goes away between the two reads
  await edit(page, 'Name 2', 'z2')
  await send(page)
  await expect.poll(() => again.held.length).toBe(1)
  await cellOf(page, 'Name 6', 2).dblclick()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Value of v' }).fill('for a row that is gone')
  await sql(page, `delete from ${TABLE} where id = 6`)
  await again.go()
  await expect(page.getByText('The row of that cell is not in the result any more')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(bar(page).getByRole('button', { name: /pending/ })).toHaveCount(0)
})

test('the rows of an older statement do not replace the result of a newer one', async ({ page }) => {
  const again = await hold(page, `select * from ${TABLE} order by v`)
  await edit(page, 'Name 1', 'z1')
  await send(page)
  await expect.poll(() => again.held.length).toBe(1)
  await run(page, 'select id, name as customer from customers order by id')
  await expect(result(page).getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  await again.go().catch(() => {}) // called off by then
  await page.waitForTimeout(700)
  await expect(result(page).getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  await expect(result(page).getByRole('columnheader', { name: /customer/ })).toBeVisible()
  await expect(result(page).getByRole('gridcell', { name: 'Name 2', exact: true })).toHaveCount(0)
})
