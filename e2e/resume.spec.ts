import { expect, test, type Page } from '@playwright/test'

// Resume goes to the workspace of the connection as it is saved, never to the one an earlier connection of that name left open.

type Conn = { Name: string; Driver: string; Database: string; [k: string]: unknown }
const conns = (page: Page) => page.evaluate(async () => (await fetch('/api/connections')).json()) as Promise<Conn[]>
const put = async (page: Page, list: Conn[]) => expect(await page.evaluate(async (l) => (await fetch('/api/connections', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(l.map(({ lastConnected: _, ...c }) => c)) })).status, list)).toBe(200)
const file = async (page: Page, name: string) => (await conns(page)).find((c) => c.Name === 'shop')!.Database.replace(/shop\.db$/, name)
const row = (page: Page, name: string) => page.locator('[draggable]').filter({ hasText: name })

async function run(page: Page, sql: string) {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
}
// open makes the connection "moving" on a file of its own with one table, and opens it
async function open(page: Page, db: string, made: string) {
  await page.goto('/')
  await put(page, [...await conns(page), { Name: 'moving', Driver: 'sqlite', Host: '', Database: await file(page, db) }])
  await page.reload()
  await row(page, 'moving').getByRole('button', { name: /^Connect to / }).click()
  await run(page, `create table if not exists ${made} (a int)`)
  await expect(page.getByText('Statement executed').last()).toBeVisible()
}
const home = async (page: Page) => { await page.getByTitle(/switch connection/).first().click(); await page.getByRole('menuitem', { name: 'All connections' }).click(); await expect(page.getByRole('heading', { level: 1, name: 'Connections' })).toBeVisible() }

test.afterEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) })
  await put(page, (await conns(page)).filter((c) => c.Name !== 'moving'))
})

test('a deleted connection takes its workspace with it, and a new one of its name starts with Connect', async ({ page }) => {
  await open(page, 'v2.db', 'two')
  await home(page)
  await row(page, 'moving').getByRole('button', { name: 'More actions for moving' }).click()
  await page.getByRole('menuitem', { name: 'Delete…' }).click()
  await expect(page.getByRole('dialog')).toContainText('The open workspace of moving will be closed')
  const closed = page.waitForResponse((r) => r.request().method() === 'DELETE' && /\/sessions\//.test(r.url()))
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  expect((await closed).status()).toBe(200)
  await expect(row(page, 'moving')).toHaveCount(0)
  await page.getByTitle('New SQLite connection').click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('moving')
  await page.getByRole('textbox', { name: 'File path' }).fill(await file(page, 'v1.db'))
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row(page, 'moving').getByRole('button', { name: /^Connect to / })).toBeVisible()
})

test('Resume after an edit says that the workspace is on the old file, and opens the new one', async ({ page }) => {
  await open(page, 'v2.db', 'two')
  await home(page)
  // a change that leads to the same place is resumed as before
  await row(page, 'moving').getByRole('button', { name: 'More actions for moving' }).click()
  await page.getByRole('menuitem', { name: 'Edit…' }).click()
  await page.getByRole('textbox', { name: 'Group' }).fill('team')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await row(page, 'moving').getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('.cm-content').last()).toContainText('create table')
  await home(page)
  const next = await file(page, 'v1.db')
  await row(page, 'moving').getByRole('button', { name: 'More actions for moving' }).click()
  await page.getByRole('menuitem', { name: 'Edit…' }).click()
  await page.getByRole('textbox', { name: 'File path' }).fill(next)
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await row(page, 'moving').getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('heading', { name: 'moving was edited' })).toBeVisible()
  await expect(page.getByText(/still on .*v2\.db/)).toBeVisible()
  await page.getByRole('button', { name: 'Connect to moving as it is now' }).click()
  await page.getByRole('button', { name: 'Start without them' }).click()
  await run(page, 'create table if not exists one (a int)')
  await run(page, 'select file from pragma_database_list')
  await expect(page.getByRole('gridcell', { name: /v1\.db$/ }).first()).toBeVisible()
})

// engine#735: the workspace that is still open goes on, on the old file, and stores nothing for the connection that has the name now
test('the open workspace of an edited connection stores nothing under its name', async ({ page, context }) => {
  await open(page, 'v2.db', 'two')
  const get = <T,>(path: string) => page.evaluate(async (p) => (await fetch('/api' + p)).json(), path) as Promise<T>
  const before = (await get<unknown[]>('/history?conn=moving')).length
  expect(before).toBeGreaterThan(0)
  const other = await context.newPage()
  await other.goto('/')
  const next = await file(other, 'v1.db')
  await put(other, (await conns(other)).map((c) => (c.Name === 'moving' ? { ...c, Database: next } : c)))
  await other.close()
  await run(page, 'select count(*) as still_here from two')
  await expect(page.getByRole('columnheader', { name: 'still_here' })).toBeVisible()
  await page.getByRole('button', { name: 'Refresh' }).first().click().catch(() => {})
  await page.getByRole('treeitem', { name: 'two', exact: true }).last().click()
  await expect(page.getByRole('grid', { name: 'Table data' })).toBeVisible()
  await page.getByRole('button', { name: 'Filters' }).first().click() // the state of the table is saved
  const saved = await page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/state/table'))
  expect(saved.status()).toBe(200)
  expect(await get<unknown[]>('/history?conn=moving')).toHaveLength(before)
  expect((await get<{ recent: string[] }>('/state/shortcuts?conn=moving')).recent).toEqual([])
  const u = new URL(saved.url())
  expect((await get<{ show_filters?: boolean }>(`/state/table?conn=moving&db=${u.searchParams.get('db')}&table=${u.searchParams.get('table')}`)).show_filters ?? false).toBe(false)
})
