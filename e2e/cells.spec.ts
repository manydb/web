import { expect, test, type Page } from '@playwright/test'

// Cells with large values (web#265): the editor shows the start, and nothing of it takes the page or the unsent changes away.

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

test('values of 5 MB open as their start, and can be shown in full, replaced from a file and sent', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table if not exists big_values (id integer primary key, name text, v);
    insert or replace into big_values values (1, 'small', 'a short text'), (2, 'text', printf('%.*c', 5000000, 'x')), (3, 'blob', zeroblob(5000000)), (4, 'json', '{"a":"' || printf('%.*c', 5000000, 'x') || '"}')`)
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible({ timeout: 30_000 })
  await page.reload() // the sidebar reads the tables again
  await item(page, 'big_values').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  const dlg = page.getByRole('dialog')
  // a small value is edited as ever
  await cell(1, 2).dblclick()
  await dlg.getByLabel('Value of v').fill('a changed text')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  const staged = page.getByRole('region', { name: 'Staged changes' })
  await expect(staged).toContainText('1staged change')
  await cell(2, 2).dblclick()
  await expect(dlg.getByRole('status')).toHaveText('Text, 5,000,000 characters')
  await expect(dlg.getByLabel('Start of v')).toHaveValue('x'.repeat(20_000))
  await expect(dlg.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  // all of it, on request
  await dlg.getByRole('button', { name: 'Show all and edit' }).click()
  expect(await dlg.getByLabel('Value of v').evaluate((x: HTMLTextAreaElement) => x.value.length)).toBe(5_000_000)
  await page.keyboard.press('Escape')
  // binary: the file that is loaded takes its place
  await cell(3, 2).dblclick()
  await expect(dlg.getByRole('status')).toHaveText('Binary, 4.8 MB')
  await expect(dlg.getByLabel('Start of v')).toHaveValue(/^00 00 00/)
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(4_999_991, 0xfe)])
  await dlg.getByLabel('Load from file').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(dlg.getByRole('status')).toHaveText('From the file: PDF, 4.8 MB')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await cell(4, 2).dblclick()
  await expect(dlg.getByRole('status')).toHaveText('JSON, 5,000,008 characters')
  await dlg.getByRole('button', { name: 'Set NULL' }).click()
  await expect(staged).toContainText('3staged changes')
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged).toBeHidden({ timeout: 30_000 })
  await expect(cell(1, 2)).toHaveText('a changed text')
  await expect(cell(4, 2)).toHaveText('NULL')
  await cell(3, 2).dblclick()
  await expect(dlg.getByRole('status')).toHaveText('PDF, 4.8 MB')
  await page.keyboard.press('Escape')
  // a large file in a cell with a small value
  await cell(1, 2).dblclick()
  await dlg.getByLabel('Load from file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.alloc(1_000_000, 'y') })
  await expect(dlg.getByRole('status')).toHaveText('From the file: Text, 1,000,000 characters')
  await page.keyboard.press('Escape')
  await expect(staged).toBeHidden()
  await runSQL(page, 'drop table big_values')
  await expect(page.getByRole('tab', { name: 'ok 1 drop table big_values' })).toBeVisible()
  expect(errors).toEqual([])
})

// engine#731: the page has the start of a large binary value. Everything that uses the value reads the whole of it, and the start is never stored.
test('a large binary value comes with the page as its start, and is copied, opened and duplicated whole', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => { navigator.clipboard.writeText = async (t) => { (window as unknown as { copied: string }).copied = t } }) // nothing reaches the clipboard of this machine
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table cut_values (id integer primary key, name text, v blob); insert into cut_values values (1, 'small', x'0102'), (2, 'large', randomblob(300000)), (3, 'other', randomblob(200000))`)
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await page.reload()
  const [answer] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/rows') && r.request().postData()!.includes('cut_values')), item(page, 'cut_values').click()])
  expect((await answer.text()).length).toBeLessThan(10_000)
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  const dlg = page.getByRole('dialog'), staged = page.getByRole('region', { name: 'Staged changes' }), copied = () => page.evaluate(() => (window as unknown as { copied?: string }).copied ?? '')
  const act = (action: string) => page.evaluate((a) => window.dispatchEvent(new CustomEvent('manydb:action', { cancelable: true, detail: { action: a } })), action)
  await cell(2, 2).dblclick()
  await expect(dlg.getByRole('status')).toHaveText('Binary, 293 KB')
  await page.keyboard.press('Escape')
  await expect(dlg).toBeHidden()
  await cell(2, 2).click()
  await act('copy_cells')
  await expect.poll(async () => (await copied()).length).toBe(600_002)
  const large = await copied()
  expect(large).toMatch(/^\\x[0-9a-f]+$/)
  await act('copy_column')
  await expect.poll(async () => (await copied()).split('\n').map((l) => l.length)).toEqual([6, 600_002, 400_002])
  expect((await copied()).split('\n')[1]).toBe(large)
  // another column of the row is changed, and the row is copied
  await cell(2, 1).dblclick()
  await dlg.getByLabel('Value of name').fill('renamed')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await cell(3, 1).click()
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect(staged).toContainText('2staged changes')
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged).toBeHidden({ timeout: 30_000 })
  await expect(cell(4, 1)).toHaveText('other')
  // Replace all leaves a value alone that it has only the start of
  await act('find')
  const bar = page.getByRole('search', { name: 'Find in the loaded rows' })
  await bar.getByLabel('Find', { exact: true }).fill(large.slice(2, 14))
  await bar.getByLabel('Replace with').fill('00')
  await bar.getByRole('button', { name: 'Replace all' }).click()
  await expect(page.getByText('Nothing replaced (skipped 3 large binary values)')).toBeVisible()
  await expect(staged).toBeHidden()
  await runSQL(page, `select (select count(*) from cut_values a join cut_values b on a.v = b.v and a.id < b.id) || ' ' || group_concat(name || length(v)) as told from (select * from cut_values order by id)`)
  await expect(page.getByRole('gridcell', { name: '1 small2,renamed300000,other200000,other200000' })).toBeVisible()
  await runSQL(page, 'drop table cut_values')
  await expect(page.getByRole('tab', { name: 'ok 1 drop table cut_values' })).toBeVisible()
})
