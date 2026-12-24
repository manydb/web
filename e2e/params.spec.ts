import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Query toolbar' })

async function type(page: Page, sql: string) {
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(sql)
}

async function settled(page: Page, act: () => Promise<void>) {
  const answer = page.waitForResponse((r) => /\/exec(\/stream)?$/.test(new URL(r.url()).pathname))
  await act()
  await (await answer).finished()
  await expect(page.getByRole('progressbar', { name: 'Running' })).toHaveCount(0)
}

async function runAll(page: Page, sql: string) {
  await type(page, sql)
  await settled(page, () => toolbar(page).getByRole('button', { name: 'Run all' }).click())
}

const rows = async (page: Page) => { await runAll(page, 'select group_concat(id) from (select id from scoped order by id)'); return page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell').first().innerText() }

const keys = async (page: Page) => { await page.keyboard.press('Control+d'); await page.keyboard.press('Alt+v') }
const fill = async (page: Page) => { await keys(page); await expect(page.getByRole('dialog', { name: 'Query parameters' })).toBeVisible() }

// The connection asks before every statement that writes (safe_mode = "alert2").
test('the key that fills parameters runs the statement at the cursor or the selection, never the others', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to locked' }).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Query parameters' }), gate = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Run', exact: true }) }).filter({ hasNotText: 'Query parameters' })
  const confirmed = () => settled(page, () => gate.getByRole('button', { name: 'Run', exact: true }).click())
  await runAll(page, 'create table if not exists scoped(id int); delete from scoped; insert into scoped values (1),(2),(3),(4)')
  await confirmed()

  // a DELETE above the cursor
  await type(page, 'delete from scoped where id = 1;\n\nselect id from scoped where id = :n;')
  await fill(page)
  await dialog.getByLabel('n', { exact: true }).fill('2')
  await settled(page, () => page.keyboard.press('Enter'))
  await expect(gate).toHaveCount(0)
  await expect(page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell')).toHaveText('2')
  expect(await rows(page)).toBe('1,2,3,4')

  // a DELETE with a parameter of its own below the cursor: only what runs is asked for
  await type(page, 'select id from scoped where id = :n;\n\ndelete from scoped where id = :gone;')
  await page.keyboard.press('ControlOrMeta+Home')
  await fill(page)
  await expect(dialog.getByLabel('gone', { exact: true })).toHaveCount(0)
  await settled(page, () => page.keyboard.press('Enter'))
  expect(await rows(page)).toBe('1,2,3,4')

  // the DELETE itself: the question comes, and then only it runs
  await type(page, 'delete from scoped where id = 1;\ndelete from scoped where id = :n;')
  await fill(page)
  await settled(page, () => page.keyboard.press('Enter'))
  await expect(gate).toContainText('delete from scoped where id = 2')
  await expect(gate).not.toContainText('id = 1')
  await confirmed()
  expect(await rows(page)).toBe('1,3,4')

  // a statement without a parameter: nothing is asked and nothing runs, whatever the others have
  await type(page, 'select :n;\n\ndelete from scoped')
  await keys(page)
  await expect(page.getByText('No query parameters in the statement at the cursor').first()).toBeVisible()
  expect(await rows(page)).toBe('1,3,4')

  // a selection of the last two of three lines
  await type(page, 'delete from scoped where id = 1;\ndelete from scoped where id = 3;\ndelete from scoped where id = :last;')
  await page.keyboard.press('Shift+ArrowUp'); await page.keyboard.press('Shift+Home')
  await fill(page)
  await dialog.getByLabel('last', { exact: true }).fill('4')
  await settled(page, () => page.keyboard.press('Enter'))
  await confirmed()
  expect(await rows(page)).toBe('1')
})

test('every ? of several statements has its own field and its own value', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to locked' }).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Query parameters' }), confirmed = () => settled(page, () => page.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click())
  await runAll(page, 'create table if not exists scoped(id int); delete from scoped')
  await confirmed()
  await type(page, 'insert into scoped values (?);\ninsert into scoped values (? + 1);\nselect :other') // the last one opens the dialog on the format of the settings
  await page.keyboard.press('ControlOrMeta+a')
  await fill(page)
  await dialog.getByRole('button', { name: 'Parameter format' }).click()
  await page.getByRole('menuitemradio', { name: /by position/ }).click()
  await dialog.getByRole('group', { name: 'insert into scoped values (?)', exact: true }).getByLabel('1', { exact: true }).fill('10')
  await dialog.getByRole('group', { name: 'insert into scoped values (? + 1)', exact: true }).getByLabel('2', { exact: true }).fill('20')
  await settled(page, () => page.keyboard.press('Enter'))
  await confirmed()
  expect(await rows(page)).toBe('10,21')
})

test('Explain asks for the values a statement needs, with those of the last run filled in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await type(page, 'select 1;\nselect name from customers where id = :who')
  await fill(page)
  const dialog = page.getByRole('dialog', { name: 'Query parameters' }), plan = page.getByRole('dialog', { name: 'Explain', exact: true })
  await page.keyboard.type('3')
  await settled(page, () => page.keyboard.press('Enter'))
  await toolbar(page).getByRole('button', { name: 'Explain', exact: true }).click()
  await expect(dialog.getByLabel('who', { exact: true })).toHaveValue('3')
  await expect(dialog.getByLabel('who', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/missing named argument/).first()).toBeVisible()
  await toolbar(page).getByRole('button', { name: 'Explain', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Explain', exact: true })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(plan).toContainText('where id = 3')
  await expect(plan.getByRole('treeitem').first()).toBeVisible()
})

test('the key that fills parameters finds them in the other formats too', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Query parameters' }), first = page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell').first()
  for (const [sql, name, format] of [['select ${x} + 1', 'x', '${name}'], ['select ? + 1', '1', /by position/], ['select :a + 1, ?', 'a', ':name']] as const) { // the last has two: the settings' format comes first
    await type(page, sql)
    await fill(page)
    await expect(dialog.getByRole('button', { name: 'Parameter format' })).toHaveText(format)
    await dialog.getByLabel(name, { exact: true }).fill('41')
    if (name === 'a') break
    await settled(page, () => page.keyboard.press('Enter'))
    await expect(first).toHaveText('42')
  }
})

test('Explain starts from the format and the values the statement was last run with', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).first().click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Query parameters' }), plan = page.getByRole('dialog', { name: 'Explain', exact: true })
  await type(page, 'select name from customers where city = ?;\nselect name from customers where id = ?;')
  await page.keyboard.press('ControlOrMeta+a')
  await fill(page)
  await dialog.getByLabel('1', { exact: true }).fill('Oslo')
  await dialog.getByLabel('2', { exact: true }).fill('3')
  await settled(page, () => page.keyboard.press('Enter'))
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('ControlOrMeta+End')
  await toolbar(page).getByRole('button', { name: 'Explain', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Parameter format' })).toHaveText(/by position/)
  await expect(dialog.getByLabel('1', { exact: true })).toHaveValue('3')
  await dialog.getByRole('button', { name: 'Explain', exact: true }).click()
  await expect(plan).toContainText('where id = 3')
  await expect(plan.getByRole('treeitem').first()).toBeVisible()
})
