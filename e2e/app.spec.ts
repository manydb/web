import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { forgetTables } from './state'

// The connections the test server defines (e2e/server.mjs), in the order the page lists them (by name).
const ORDER = ['frozen', 'locked', 'masked', 'shop']

test.beforeEach(({ request }) => forgetTables(request))

// Each test closes the sessions it opened. The server holds at most 32 and frees idle ones only after ten minutes, so a
// run that leaves them open (--repeat-each, a longer suite) would fail at the 33rd connect.
test.afterEach(async ({ page }) => {
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    const token = sessionStorage.getItem('manydb-token') ?? ''
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } }).catch(() => {})
  }).catch(() => {})
})

// item is an object of the sidebar. A table opened before is listed twice (under Recent as well): the last one is
// the entry of its own section.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

async function connect(page: Page, name: string) {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(ORDER.indexOf(name)).click()
  await expect(item(page, 'customers')).toBeVisible()
}

async function runSQL(page: Page, sql: string) {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
}

const anything = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText(label)
  await page.getByRole('option', { name: label }).first().click()
}

test.describe('connections page', () => {
  test('lists the saved connections and every engine', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('4 connections')).toBeVisible()
    for (const engine of ['PostgreSQL', 'MySQL', 'SQLite', 'DuckDB', 'SQL Server', 'Oracle', 'Snowflake', 'BigQuery', 'MongoDB', 'Redis', 'libSQL', 'Turso', 'Cloudflare D1', 'Athena', 'Elasticsearch', 'InfluxDB']) {
      await expect(page.getByRole('button', { name: `New ${engine} connection`, exact: false }).or(page.getByTitle(`New ${engine} connection`)).first()).toBeVisible()
    }
    await expect(page.getByText('read only', { exact: true })).toBeVisible() // the frozen connection's chip
  })

  test('the printed address works in a tab that shows the page already', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('4 connections')).toBeVisible()
    await page.evaluate(() => { location.hash = 'token=printed' }) // what typing the address into this tab does: only the fragment differs
    await page.waitForFunction(() => sessionStorage.getItem('manydb-token') === 'printed') // waits over the page load in between
    await expect(page).toHaveURL('/') // the token does not stay in the address bar
    await expect(page.getByText('4 connections')).toBeVisible()
  })

  test('the new-connection form of a file engine asks for a path, not a host, and offers the mask field', async ({ page }) => {
    await page.goto('/')
    await page.getByTitle('New SQLite connection').click()
    await expect(page.getByLabel('Mask columns')).toBeVisible()
    await expect(page.getByLabel('Host', { exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByTitle('New PostgreSQL connection').click()
    await expect(page.getByLabel('Host', { exact: true })).toBeVisible()
  })

  test('the section list of the form goes to a group and follows the scroll, and a file has no sign-in', async ({ page }) => {
    await page.goto('/')
    await page.getByTitle('New PostgreSQL connection').click()
    const list = page.getByRole('navigation', { name: 'Sections' }), entry = (name: string) => list.getByRole('button', { name, exact: true })
    await expect(entry('Where')).toHaveAttribute('aria-current', 'true')
    for (const name of ['Safety', 'Organise', 'Sign-in']) { // the last two groups are too near the end to reach the top
      await entry(name).click()
      await expect(page.getByRole('heading', { name, exact: true })).toBeInViewport()
      await expect(entry(name)).toHaveAttribute('aria-current', 'true')
      await expect(list.locator('[aria-current]')).toHaveCount(1)
    }
    await page.getByLabel('Host', { exact: true }).hover()
    await page.mouse.wheel(0, 5000)
    await expect(entry('Safety')).toHaveAttribute('aria-current', 'true')
    await page.mouse.wheel(0, -5000)
    await expect(entry('Where')).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('Escape')
    await page.getByTitle('New SQLite connection').click()
    await expect(entry('Network')).toBeVisible()
    await expect(entry('Sign-in')).toHaveCount(0)
  })

  test('an error of Save is in view, wherever the form is scrolled to', async ({ page }) => {
    await page.goto('/')
    await page.getByTitle('New MySQL connection').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Bootstrap SQL').fill('SET NAMES utf8mb4') // the server takes this one from the config file only
    await dialog.getByLabel('Name', { exact: true }).fill('refused')
    const save = (await dialog.getByRole('button', { name: 'Save', exact: true }).boundingBox())!
    await page.mouse.click(save.x + save.width / 2, save.y + save.height / 2) // a locator's click() scrolls the form to its end first, a hand does not
    const alert = dialog.getByRole('alert')
    await expect(alert).toContainText('can only be edited in connections.toml')
    await expect(alert).toBeInViewport({ ratio: 1 })
  })

  test('Tab through the form never leaves the focus under the button row', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }) // measured at once: a dialog that is still growing is not where it will be
    await page.goto('/')
    await page.getByTitle('New PostgreSQL connection').click()
    const dialog = page.getByRole('dialog'), foot = (await dialog.getByRole('button', { name: 'Cancel', exact: true }).boundingBox())!.y - 13 // the row's top padding and its hairline
    await dialog.getByLabel('Mask columns').fill('email, ') // tidied when it is left, which must not cost the focus
    await dialog.getByLabel('Name', { exact: true }).focus()
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => { const e = document.activeElement!; return { field: !!e.closest('[data-group]'), bottom: e.getBoundingClientRect().bottom, name: e.getAttribute('aria-label') ?? e.id } })
      if (!at.field) break
      expect(at.bottom, at.name).toBeLessThanOrEqual(foot)
    }
    await expect(dialog.getByRole('button', { name: 'Test', exact: true })).toBeFocused() // it went through all of them
    await expect(dialog.getByLabel('Mask columns')).toHaveValue('email')
  })

  test('on a phone the form and Settings fill the window, with no sideways scroll and their buttons at the bottom', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }) // measured at once: a dialog that is still growing is not where it will be
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const open = { form: page.getByTitle('New PostgreSQL connection'), settings: page.getByRole('button', { name: 'Settings', exact: true }) }
    for (const [name, opener] of Object.entries(open)) {
      await opener.click()
      const dialog = page.getByRole('dialog')
      if (name === 'settings') await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'keymap' }).click()
      const last = (await dialog.getByRole('button', { name: name === 'form' ? 'Cancel' : 'Close', exact: true }).last().boundingBox())!
      expect(844 - last.y - last.height, name).toBeLessThanOrEqual(16)
      expect(844 - last.y - last.height, name).toBeGreaterThanOrEqual(12)
      expect(await dialog.evaluate((d) => [d, ...d.querySelectorAll('[data-dialog-body], [data-dialog-body] *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth).length), name).toBe(0)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
  })

  test('a pasted URL becomes a connection form with its path filled in', async ({ page }) => {
    await page.goto('/')
    await page.getByPlaceholder('Paste a connection URL').fill('sqlite:///no/such/folder/x.db')
    await page.getByRole('button', { name: 'Continue' }).click()
    // the URL becomes a connection form to check before it is saved or opened
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.locator('input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join('|'))).toContain('/no/such/folder/x.db')
  })
})

test('a split editor: Save query stores the editor with the cursor, and closing asks before text is dropped', async ({ page }) => {
  await connect(page, 'shop')
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText('select 1 as upper_one')
  const bar = page.getByRole('toolbar', { name: 'Query toolbar' }).last(), split = bar.getByRole('button', { name: 'Split down' })
  await split.click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText('select 2 as lower_two')
  await bar.getByRole('button', { name: 'Save query' }).click()
  const saved = page.waitForRequest((r) => r.url().endsWith('/queries') && r.method() === 'POST')
  await page.getByRole('dialog').getByRole('textbox').fill('from the lower editor')
  await page.keyboard.press('Enter')
  expect((await saved).postDataJSON()).toMatchObject({ Name: 'from the lower editor', SQL: 'select 2 as lower_two' })
  // both texts come back with a reload, and closing the tab asks before the second one goes
  await page.waitForFunction(() => Object.values({ ...sessionStorage }).some((v) => String(v).includes('lower_two')))
  await page.reload()
  await expect(page.getByText('upper_one')).toBeVisible()
  await expect(page.getByText('lower_two')).toBeVisible()
  const close = page.getByRole('button', { name: /^Close Query/ }).last(), gone = page.getByRole('dialog', { name: /^Close Query/ })
  await close.click()
  await expect(gone).toContainText('The text of its second editor will be lost.')
  await gone.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('lower_two')).toBeVisible()
  await split.click()
  await page.getByRole('dialog', { name: 'Close the lower editor?' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('lower_two')).toBeVisible()
  await split.click()
  await page.getByRole('dialog', { name: 'Close the lower editor?' }).getByRole('button', { name: 'Close editor' }).click()
  await expect(page.getByText('lower_two')).toHaveCount(0)
  await expect(page.getByText('upper_one')).toBeVisible()
  await close.click() // one editor: closes as before
  await expect(page.getByText('upper_one')).toHaveCount(0)
})

test.describe('browsing', () => {
  test('the sidebar lists tables and views, and a table opens in the grid', async ({ page }) => {
    await connect(page, 'shop')
    await expect(item(page, 'orders')).toBeVisible()
    await expect(item(page, 'big_orders')).toBeVisible()
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await expect(grid.getByRole('gridcell', { name: 'ann@x.io' })).toBeVisible()
    await expect(grid).toHaveAttribute('aria-rowcount', '5') // the header is a row
    await expect(grid.getByRole('columnheader')).toHaveText([/id/, 'name', 'email', 'city'])
    await expect(page.getByText('1–4 of 4')).toBeVisible()
  })

  test('a click opens a table at once; a double click gives it a tab of its own and brings back the tab the first click took', async ({ page }) => {
    await connect(page, 'shop')
    // the table tabs: a query tab that an earlier test left for this connection may be back, and is not counted
    const names = page.locator('[data-tabbar] [role=tab] > span:first-child').filter({ hasNotText: /^Query/ }), grid = page.getByRole('grid', { name: 'Table data' })
    await item(page, 'orders').click()
    await expect(names).toHaveText(['orders'])
    const picked = grid.getByRole('gridcell', { name: '2026-02-01' }) // which cell is selected: a state that only a tab kept alive still has
    await picked.click()
    await expect(picked).toHaveAttribute('aria-selected', 'true')
    // one click: the table takes the place of the clean table tab, with no wait for a second click
    await item(page, 'customers').click()
    await expect(names).toHaveText(['customers'])
    await expect(grid.getByRole('gridcell', { name: 'ann@x.io' })).toBeVisible()
    await item(page, 'orders').click()
    await expect(names).toHaveText(['orders'])
    await picked.click()
    await expect(picked).toHaveAttribute('aria-selected', 'true')
    // a double click: its first click has taken the place of orders, the second gives orders back and customers a tab of its own
    await item(page, 'customers').dblclick()
    await expect(names).toHaveText(['orders', 'customers'])
    await expect(page.locator('[data-tabbar] [role=tab][aria-selected=true] > span:first-child')).toHaveText('customers')
    await expect(grid.getByRole('gridcell', { name: 'ann@x.io' })).toBeVisible()
    await page.locator('[data-tabbar] [role=tab]').filter({ hasText: 'orders' }).first().click()
    await expect(picked).toHaveAttribute('aria-selected', 'true') // as it was: it never went away
    // a double click on a table that is open already gives a second tab of it, as Open in new tab does
    await item(page, 'customers').dblclick()
    await expect(names).toHaveText(['orders', 'customers', 'customers'])
    // from a query tab there is nothing to take the place of: the first click adds the tab, and the second adds no other.
    // At a hand's pace: by the second click the server has long answered, and the click is still this row's
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    const row = (await item(page, 'big_orders').boundingBox())!, at = [row.x + 40, row.y + row.height / 2] as const
    await page.mouse.click(...at)
    await expect(names).toHaveText(['orders', 'customers', 'customers', 'big_orders'])
    await page.waitForTimeout(300)
    await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 }) // the second press of a double click, and only that (mouse.click would press twice)
    await expect(names).toHaveText(['orders', 'customers', 'customers', 'big_orders'])
    await expect(page.getByRole('tree', { name: 'Objects' }).getByText('big_orders', { exact: true }).last()).toBeVisible() // the second click did not fold the section the row is in
    await page.waitForTimeout(800) // the tab that waited for a double click is gone by now, and nothing else has moved
    await expect(names).toHaveText(['orders', 'customers', 'customers', 'big_orders'])
  })

  test('markup in a value is shown as text, never rendered', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const cell = page.getByRole('gridcell', { name: 'Dee <b>' })
    await expect(cell).toBeVisible()
    expect(await cell.locator('b').count()).toBe(0)
  })

  test('NULL is told apart from text', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    await expect(page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: 'NULL' })).toHaveCount(1)
  })

  test('the sidebar filter narrows the object list', async ({ page }) => {
    await connect(page, 'shop')
    await page.getByPlaceholder('Filter objects').fill('ord')
    await expect(page.getByRole('tree', { name: 'Objects' }).getByText('customers')).toHaveCount(0)
    await expect(item(page, 'orders')).toBeVisible()
    await page.getByPlaceholder('Filter objects').fill('zzz')
    await expect(page.getByRole('treeitem')).toHaveCount(0)
  })

  test('Enter in a filter applies it and keeps the focus in the bar', async ({ page }) => {
    await connect(page, 'frozen')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Ann', exact: true }).waitFor()
    if (!(await page.getByRole('group', { name: 'Filters' }).count())) await page.getByRole('button', { name: /^Filter/ }).first().click()
    const value = page.getByRole('textbox', { name: 'Filter value' })
    await value.fill('Ann')
    await page.keyboard.press('Enter')
    await expect(grid.getByRole('row').filter({ hasText: 'Bob' })).toHaveCount(0)
    await expect(value).toBeFocused()
    await page.getByRole('button', { name: 'Clear all', exact: true }).click()
    await expect(value).toHaveValue('')
  })

  test('Recent forgets a table that was dropped', async ({ page }) => {
    await connect(page, 'shop')
    const name = `short_lived_${Date.now()}` // Recent is kept on the server: a name of its own does not meet an earlier run
    const listed = page.getByRole('tree', { name: 'Objects' }).getByText(name, { exact: true }) // the text: the row under the pointer has its buttons in its name
    await runSQL(page, `create table ${name} (id integer primary key)`)
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await listed.click()
    await page.mouse.move(700, 500) // Recent takes it in once the pointer has left the list
    await expect(listed).toHaveCount(2) // under Recent and under Tables
    await runSQL(page, `drop table ${name}`)
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await expect(listed).toHaveCount(0)
  })

  test('a table renamed or deleted from the sidebar: its open tab follows the new name, then closes with the table', async ({ page }) => {
    await connect(page, 'shop')
    const name = `short_lived_${Date.now()}`, tabs = page.locator('[data-tabbar] [role=tab] > span:first-child'), grid = page.getByRole('grid', { name: 'Table data' })
    const send = () => page.getByRole('dialog', { name: /^Send \d+ statement/ }).getByRole('button', { name: 'Send changes' }).click()
    await runSQL(page, `create table ${name} (id integer primary key, note text); insert into ${name} values (1, 'kept')`)
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await item(page, name).click()
    await expect(grid.getByRole('gridcell', { name: 'kept' })).toBeVisible()
    await page.mouse.move(700, 500) // the row under the pointer has its buttons in its name
    // renamed: the tab that is open on it shows the same rows under the new name
    await item(page, name).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Rename…' }).click()
    await page.getByRole('dialog', { name: 'New name' }).getByRole('textbox').fill(`${name}_2`)
    await page.keyboard.press('Enter')
    await send()
    await expect(tabs.filter({ hasText: `${name}_2` })).toHaveCount(1)
    await expect(grid.getByRole('gridcell', { name: 'kept' })).toBeVisible()
    await expect(page.getByText(/no such table/)).toHaveCount(0)
    // deleted: the tab goes with the table, and the note says so. Left open it reloaded, failed over its old rows, and the delete looked undone
    await item(page, `${name}_2`).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    await page.getByRole('dialog', { name: /^Delete / }).getByRole('textbox').fill(`${name}_2`)
    await page.keyboard.press('Enter')
    await send()
    await expect(page.getByRole('status').filter({ hasText: `The tab of ${name}_2 is closed.` })).toBeVisible()
    await expect(tabs.filter({ hasText: name })).toHaveCount(0)
    await expect(page.getByText(/no such table/)).toHaveCount(0)
    await expect(page.getByRole('tree', { name: 'Objects' }).getByText(`${name}_2`, { exact: true })).toHaveCount(0)
  })

  test('a masked connection hides the column everywhere it is read', async ({ page }) => {
    await connect(page, 'masked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await expect(grid.getByRole('gridcell', { name: '••••••' })).toHaveCount(3)
    await expect(grid.getByRole('gridcell', { name: 'NULL' })).toHaveCount(1) // NULL stays NULL
    await expect(page.getByText('ann@x.io')).toHaveCount(0)
    await runSQL(page, 'select email as e, email from customers where id = 1')
    const res = page.getByRole('grid', { name: 'Query result' })
    await expect(res.getByRole('gridcell', { name: '••••••' })).toHaveCount(2) // under an alias as well
    await expect(res.getByRole('gridcell')).toHaveCount(2)
  })
})

test.describe('SQL editor', () => {
  test('runs a statement and shows its rows', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select id, name from customers order by id')
    const res = page.getByRole('grid', { name: 'Query result' })
    await expect(res.getByRole('gridcell', { name: 'Ann' })).toBeVisible()
    await expect(res.getByRole('row')).toHaveCount(5) // with the header
    await expect(page.getByText(/4 rows in \d+ ms/)).toBeVisible()
  })

  test('the editor is set in the data face', async ({ page }) => {
    await connect(page, 'shop')
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    expect(await page.locator('.cm-content').last().evaluate((e) => getComputedStyle(e).fontFamily)).toContain('Martian Mono')
  })

  // the server rolls back a transaction that is idle for ten minutes: the answers are made up here, the server's own are tested in the engine
  test('a transaction the server rolled back is no longer shown as open', async ({ page }) => {
    await connect(page, 'shop')
    await page.route('**/exec', (r) => r.fulfill({ json: { results: [], pinned: true, inTx: true, autoPinned: true } }))
    await runSQL(page, 'begin')
    const chip = page.getByText('transaction open', { exact: true })
    await expect(chip).toBeVisible()
    await page.unroute('**/exec')
    await page.route('**/exec', (r) => r.fulfill({ status: 400, json: { error: 'the transaction of this tab was rolled back after 10 idle minutes', transactionLost: true, pinned: false, inTx: false } }))
    await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
    await expect(page.getByText('was rolled back after 10 idle minutes')).toBeVisible()
    await expect(chip).toHaveCount(0)
  })

  test('an edit saved in a result is part of the open transaction, and ROLLBACK takes it back', async ({ page }) => {
    await connect(page, 'masked')
    await runSQL(page, "drop table if exists held; create table held (id integer primary key, name text); insert into held values (1, 'before')")
    await expect(page.getByRole('tab', { name: /^ok 3 insert/ })).toBeVisible()
    await runSQL(page, 'select * from held')
    const run = async (sql: string) => {
      await page.locator('.cm-content').last().click()
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.insertText(sql)
      await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
    }
    const cell = (v: string) => page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: v, exact: true })
    const chip = page.getByText('transaction open', { exact: true })
    await expect(cell('before')).toBeVisible()
    await run('begin; select * from held')
    await expect(chip).toBeVisible()
    await page.getByRole('tab', { name: /select \* from held/ }).last().click()
    await cell('before').dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' })
    await edit.getByRole('textbox', { name: 'Value of name' }).fill('after')
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Send changes (1 pending)', exact: true }).last().click()
    await expect(page.getByText('Changes sent', { exact: true })).toBeVisible()
    await expect(cell('after')).toBeVisible()
    await expect(chip).toBeVisible()
    await run('rollback')
    await expect(chip).toHaveCount(0)
    await run('select * from held')
    await expect(cell('before')).toBeVisible()
    await runSQL(page, 'drop table held')
  })

  test('several statements give one result tab each, and an error stays with its statement', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select 1 as one; select nope from customers; select 3 as three')
    const tabs = page.getByRole('tablist', { name: 'Results' }).getByRole('tab')
    await expect(tabs).toHaveCount(3)
    await tabs.nth(1).click()
    await expect(page.getByText(/no such column: nope/)).toBeVisible()
    await tabs.nth(2).click()
    await expect(page.getByRole('grid', { name: 'Query result' }).getByRole('columnheader', { name: 'three' })).toBeVisible()
  })

  test('an empty result keeps its columns', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select id, name from customers where 1 = 0')
    const res = page.getByRole('grid', { name: 'Query result' })
    await expect(res.getByRole('columnheader')).toHaveCount(2)
    await expect(res.getByRole('row')).toHaveCount(1) // the header
    await expect(res.getByText('The query returned no rows.')).toBeVisible()
  })

  test('the menu of a result: quick look opens the cell, and without rows it says so, as copying does', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select name from customers')
    const grid = page.getByRole('grid', { name: 'Query result' }).last(), pick = (name: string) => page.getByRole('menuitem', { name, exact: true }).click()
    await grid.locator('[data-rk]').first().locator('[data-c="0"]').click({ button: 'right' })
    await pick('Quick look')
    await expect(page.getByRole('dialog').getByLabel('Value of name')).toHaveValue(/./)
    await page.keyboard.press('Escape')
    await runSQL(page, 'select id, name from customers where 1 = 0')
    const none = page.getByRole('grid', { name: 'Query result' }).last()
    await none.click()
    await page.keyboard.press('Shift+F10')
    await pick('Quick look')
    await expect(page.getByText('Nothing to look at: this result has no rows')).toBeVisible()
    await none.click()
    await page.keyboard.press('Shift+F10')
    await pick('Copy')
    await pick('Copy rows')
    await expect(page.getByText('Nothing to copy')).toBeVisible()
  })

  test('the message and the chart replace each other', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select name, id from customers')
    const message = page.getByRole('button', { name: 'Message', exact: true }), chart = page.getByRole('button', { name: 'Chart', exact: true })
    await message.click()
    await expect(message).toHaveAttribute('aria-pressed', 'true')
    await chart.click()
    await expect(page.getByRole('img', { name: 'Bar chart' })).toBeVisible()
    await expect(message).toHaveAttribute('aria-pressed', 'false')
    await message.click()
    await expect(chart).toHaveAttribute('aria-pressed', 'false')
    await message.click()
    await expect(page.getByRole('grid', { name: 'Query result' })).toBeVisible()
  })

  test('an action on rows does nothing while the message or the chart is shown in their place', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select * from customers')
    const grid = page.getByRole('grid', { name: 'Query result' }), message = page.getByRole('button', { name: 'Message', exact: true })
    await grid.getByRole('gridcell', { name: 'Bob' }).click()
    await expect(page.getByRole('button', { name: 'Delete row', exact: true })).toBeEnabled()
    await message.click()
    for (const k of ['Delete', 'c', 'z']) {
      await page.locator('pre[data-ctx=results]').click() // the message is of the results pane: its keys reach the rows
      await page.keyboard.press('Control+d')
      await page.keyboard.press(k)
      await expect(page.getByText('The message is shown, not the rows: Message goes back to them')).toBeVisible()
      await page.getByRole('button', { name: 'Dismiss' }).click()
    }
    await message.click()
    await expect(page.getByRole('button', { name: 'Send changes' })).toBeDisabled() // nothing was marked
    await grid.getByRole('gridcell', { name: 'Bob' }).click()
    await page.keyboard.press('Control+d')
    await page.keyboard.press('Delete')
    await expect(page.getByRole('button', { name: 'Send changes' })).toBeEnabled()
  })

  test('negative values have bars that hang from the zero line', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, "-- barchart x: m, y: profit, loss\nselect 'a' as m, 10 as profit, -5 as loss union all select 'b', -20, -10")
    await page.getByRole('button', { name: 'Chart', exact: true }).click()
    const chart = page.getByRole('img', { name: 'Bar chart' })
    await expect(chart).toBeVisible()
    const bars = await chart.evaluate((svg) => { const zero = Number(svg.querySelector('line')!.getAttribute('y1')); return [...svg.querySelectorAll('path')].map((p) => { const b = p.getBBox(); return { h: b.height, above: Math.abs(b.y + b.height - zero) < 0.5, below: Math.abs(b.y - zero) < 0.5 } }) })
    expect(bars.map((b) => (b.above ? 'up' : b.below ? 'down' : '?'))).toEqual(['up', 'down', 'down', 'down'])
    const unit = bars[0].h / 10
    expect(bars.map((b) => Math.round(b.h / unit))).toEqual([10, 5, 20, 10])
  })

  test('a saved query opened again keeps its name and is written back, and the open history shows a run', async ({ page }) => {
    await connect(page, 'frozen')
    await runSQL(page, 'select 41 as before')
    await page.getByRole('button', { name: 'Save query', exact: true }).click()
    await page.getByRole('dialog').getByRole('textbox').fill('reports/tied')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tab', { name: 'tied' })).toHaveCount(1)

    await anything(page, 'tied')
    await expect(page.getByRole('tab', { name: 'tied' })).toHaveCount(2)
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/queries/reports/tied.sql'))
    await page.locator('.cm-content:visible').click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.insertText(', 42 as after')
    expect((await put).postDataJSON().SQL).toBe('select 41 as before, 42 as after')

    await page.getByRole('button', { name: 'History', exact: true }).click()
    await expect(page.locator('pre', { hasText: 'select 41 as before' })).toBeVisible()
    await page.getByRole('button', { name: 'Run all', exact: true }).filter({ visible: true }).click()
    await expect(page.locator('pre', { hasText: '42 as after' })).toBeVisible()
  })

  test('a run scrolls to the tab of the statement that failed', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 })
    await connect(page, 'shop')
    await runSQL(page, `${[1, 2, 3, 4, 5, 6].map((n) => `select ${n} as a_long_enough_column_name`).join('; ')}; select nope from customers`)
    await expect(page.getByRole('tablist', { name: 'Results' }).getByRole('tab', { selected: true })).toBeInViewport({ ratio: 0.9 })
    await expect(page.getByRole('tab', { selected: true }).last()).toContainText('select nope')
  })

  test('a read-only connection refuses statements that change data', async ({ page }) => {
    await connect(page, 'shop') // creates and fills the file the frozen connection opens read-only
    await connect(page, 'frozen')
    await runSQL(page, "update customers set city = 'X'")
    await expect(page.getByText(/read.only/i).first()).toBeVisible()
    await runSQL(page, 'select count(*) as n from customers')
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: '4' })).toBeVisible()
  })

  test('alert mode shows the statement and asks before a write', async ({ page }) => {
    await connect(page, 'locked')
    await runSQL(page, "update customers set city = 'Lyon' where id = 2")
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("update customers set city = 'Lyon' where id = 2")
    await dialog.getByRole('button', { name: /cancel/i }).click()
    await expect(dialog).toHaveCount(0)
    await runSQL(page, 'select city from customers where id = 2') // a read is not asked about in this mode
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: 'Paris' })).toBeVisible() // nothing was written
  })
})

test('two result columns of one name: opening a cell and sorting use the column that was clicked', async ({ page }) => {
  await connect(page, 'shop')
  await runSQL(page, "select 3 as id, 1 as id, 'x' as n union all select 1, 2, 'y'")
  const grid = page.getByRole('grid', { name: 'Query result' }).last(), cell = (r: number, c: number) => grid.locator('[data-rk]').nth(r).locator(`[data-c="${c}"]`)
  await grid.getByRole('columnheader').nth(1).click()
  await expect(grid.getByRole('columnheader').nth(1)).toHaveAttribute('aria-sort', 'ascending')
  await expect(grid.getByRole('columnheader').nth(0)).not.toHaveAttribute('aria-sort')
  await expect(cell(0, 0)).toHaveText('3')
  await cell(0, 1).dblclick()
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Value of id' })).toHaveValue('1')
})

// a run answers in one piece, or in a stream when many rows may come
for (const [way, rowLimit] of [['one answer', 300], ['a stream', 5000]] as const) {
  test(`a sort made by hand stays over Load more and is gone with the next run (${way})`, async ({ page }) => {
    await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); await r.fulfill({ response: a, json: { ...await a.json(), rowLimit } }) })
    await connect(page, 'shop')
    const nums = (dir: string) => `with recursive n(id) as (select 1 union all select id + 1 from n where id < 700) select id from n order by id ${dir}`
    const ran = page.waitForRequest((r) => r.method() === 'POST' && /\/exec(\/stream)?$/.test(r.url()))
    await runSQL(page, nums('asc'))
    expect((await ran).url().endsWith('/stream')).toBe(rowLimit > 1000)
    const grid = page.getByRole('grid', { name: 'Query result' }).last(), head = grid.getByRole('columnheader').nth(0), first = grid.locator('[data-rk]').first().locator('[data-c="0"]')
    await expect(first).toHaveText('1')
    await head.click(); await head.click()
    await expect(first).toHaveText('300')
    await page.getByRole('button', { name: 'Load more', exact: true }).last().click()
    await expect(first).toHaveText('600')
    await expect(head).toHaveAttribute('aria-sort', 'descending')
    // another statement in the same tab, with a column of the same name
    await page.locator('.cm-content').last().click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText('select id, total from orders order by id')
    await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
    await expect(grid.getByRole('columnheader')).toHaveCount(2)
    await expect(head).not.toHaveAttribute('aria-sort')
    await expect(first).toHaveText('1')
  })
}

test.describe('query builder', () => {
  test('a table and the one its key points at become a grouped query that runs and opens in the editor, by keyboard', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'orders').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Build a query…' }).click()
    const sql = page.getByRole('region', { name: 'SQL', exact: true })
    await expect(sql).toContainText('FROM "orders"')

    await page.getByRole('button', { name: 'Add a table' }).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('customers')
    await expect(page.getByRole('option', { name: 'customers' })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(sql).toContainText('INNER JOIN "customers" ON "customers"."id" = "orders"."customer_id"')
    await expect(page.getByRole('button', { name: 'Join customers on' })).toHaveText('id = orders.customer_id')

    await page.getByRole('group', { name: 'Columns of customers' }).getByLabel('name').focus()
    await page.keyboard.press('Space')
    await page.getByRole('button', { name: 'Add a function' }).click()
    await expect(sql).toContainText('GROUP BY "customers"."name"')
    await page.getByRole('button', { name: 'Add a filter' }).click()
    await expect(page.getByRole('button', { name: 'Filter: function' })).toBeFocused()
    await page.getByRole('button', { name: 'Filter: column' }).click()
    await page.getByRole('menuitemradio', { name: 'orders.total' }).click()
    await page.getByRole('button', { name: 'Operator' }).click()
    await page.getByRole('menuitemradio', { name: '>', exact: true }).click()
    await page.getByLabel('Filter value').fill('6')
    await expect(sql).toContainText('WHERE "orders"."total" > 6')

    await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run', exact: true }).click()
    const res = page.getByRole('grid', { name: 'Query result' })
    await expect(res.getByRole('gridcell', { name: 'Ann' })).toBeVisible()
    await expect(res.getByRole('row')).toHaveCount(2) // with the header
    await expect(res.getByRole('gridcell', { name: '2', exact: true })).toBeVisible() // Ann's two orders above 6

    // saving works from the builder too (by its shortcut, there is no button), and the tab stays tied to what it saved
    await page.getByLabel('Filter value').focus()
    await page.keyboard.press('Control+d')
    await page.keyboard.press('a')
    const made = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/queries'))
    await page.getByRole('dialog').getByRole('textbox').fill('built')
    await page.keyboard.press('Enter')
    expect((await made).postDataJSON().SQL).toContain('"orders"."total" > 6')
    await expect(page.getByText('Saved to Queries')).toBeVisible()
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/queries/built.sql'))
    await page.getByLabel('Filter value').fill('7')
    expect((await put).postDataJSON().SQL).toContain('"orders"."total" > 7')
    await page.getByLabel('Filter value').fill('6')

    await page.getByRole('button', { name: 'Open in editor' }).click()
    await expect(page.locator('.cm-content:visible').last()).toContainText('GROUP BY "customers"."name"')

    await page.reload()
    await page.getByRole('tab', { name: /Query builder/ }).click()
    await expect(page.getByLabel('Filter value')).toHaveValue('6')
  })

  test('a table without a key warns about the cross join, and masks follow the alias', async ({ page }) => {
    await connect(page, 'masked')
    await anything(page, 'Query builder')
    await expect(page.getByRole('button', { name: 'Add a table' })).toBeFocused()
    const sql = page.getByRole('region', { name: 'SQL', exact: true })
    for (const name of ['customers', 'big_orders']) {
      await page.getByRole('button', { name: 'Add a table' }).click()
      await page.keyboard.insertText(name)
      await page.getByRole('option', { name }).first().click()
      await expect(page.getByRole('group', { name: `Table ${name}` })).toBeVisible()
    }
    await expect(sql).toContainText('a cross join')
    await page.getByRole('button', { name: 'Remove big_orders from the query' }).click()
    await expect(sql).not.toContainText('a cross join')
    await page.getByRole('group', { name: 'Columns of customers' }).getByLabel('email').check()
    await page.getByLabel('Column 1: alias').fill('contact')
    await page.keyboard.press('ControlOrMeta+Enter') // from the field, before its text has reached the shown SQL
    await expect(page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell', { name: '••••••' })).toHaveCount(3)
    await expect(page.getByRole('grid', { name: 'Query result' })).toContainText('contact')
    await expect(page.getByText('ann@x.io')).toHaveCount(0)
    // the shortcut of the editor runs it as well
    await page.getByLabel('Column 1: alias').fill('mail')
    await page.keyboard.press('Control+d')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('grid', { name: 'Query result' })).toContainText('mail')
  })
})

test.describe('editing', () => {
  test('a cell edit is pending until it is sent, and can be previewed as SQL', async ({ page }) => {
    await connect(page, 'locked') // its own file: edits here do not disturb the other specs
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Cy', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' })
    await edit.getByRole('textbox', { name: 'Value of name' }).fill("Cyd O'Neil")
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(grid.getByRole('gridcell', { name: "Cyd O'Neil" })).toBeVisible()
    const staged = page.getByRole('region', { name: 'Staged changes' })
    await expect(staged).toContainText(/1\s*staged change/)
    await staged.getByRole('button', { name: 'Preview SQL' }).click()
    const preview = page.getByRole('dialog')
    await expect(preview).toContainText(`UPDATE "customers" SET "name" = 'Cyd O''Neil' WHERE "id" = 3`) // the quote in the value is doubled
    await page.keyboard.press('Escape')
    // nothing has reached the database yet
    await runSQL(page, 'select name from customers where id = 3')
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: 'Cy', exact: true })).toBeVisible()
  })

  test('the views of the cell editor share one value, and Save stages it from any of them', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Cy', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' }), value = edit.getByRole('textbox', { name: 'Value of name' })
    await value.fill('Dee')
    await edit.getByRole('button', { name: 'Hex', exact: true }).click()
    await expect(value).toHaveValue('44 65 65')
    await value.fill('44 6')
    await expect(edit.getByRole('button', { name: 'Text', exact: true })).toBeDisabled() // half a byte has no text
    await value.fill('44 6f')
    await edit.getByRole('button', { name: 'Text', exact: true }).click()
    await expect(value).toHaveValue('Do')
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(grid.getByRole('gridcell', { name: 'Do', exact: true })).toBeVisible()
  })

  test('a submenu of the cell menu stays open under the pointer, and closes on another entry', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'customers').click()
    await page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: 'Ann', exact: true }).click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Cell menu' }), sub = page.getByRole('menu', { name: 'Copy & paste' })
    await menu.getByRole('menuitem', { name: 'Copy & paste' }).hover()
    await sub.getByRole('menuitem').first().hover()
    // two frames later the page has answered to the pointer
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await expect(sub).toBeVisible()
    await sub.getByRole('menuitem').last().hover()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await expect(sub).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Quick look' }).hover()
    await expect(sub).toHaveCount(0)
  })

  test('a formula is copied with an apostrophe in front, and pasted without it', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await connect(page, 'locked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    const menu = async (cell: string, label: string) => {
      await grid.getByRole('gridcell', { name: cell, exact: true }).click()
      await grid.getByRole('gridcell', { name: cell, exact: true }).click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Copy & paste' }).click()
      await page.getByRole('menuitem', { name: label, exact: true }).click()
    }
    await page.evaluate(() => navigator.clipboard.writeText("'=1+1"))
    await menu('Ann', 'Paste into selected cells')
    await expect(grid.getByRole('gridcell', { name: '=1+1', exact: true })).toBeVisible()
    await menu('=1+1', 'Copy selected cells')
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("'=1+1")
    await page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Discard' }).click()
    const confirm = page.getByRole('dialog')
    if (await confirm.count()) await confirm.getByRole('button', { name: /discard/i }).click()
    await expect(grid.getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  })

  test('deleting the last row of the last page shows the page before', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'create table if not exists five (id integer primary key); insert or ignore into five values (1), (2), (3), (4), (5)')
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await item(page, 'five').click()
    await page.getByLabel('Rows per page').fill('2')
    await page.getByLabel('Rows per page').press('Enter')
    await expect(page.getByText('1–2 of 5')).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByText('3–4 of 5')).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: '5', exact: true }).click()
    await page.getByRole('button', { name: 'Delete row' }).click()
    await page.getByRole('button', { name: 'Send changes' }).click()
    await expect(page.getByText('3–4 of 4')).toBeVisible()
    await runSQL(page, 'drop table five') // the schema diff specs list the tables of this file
  })

  test('a page keeps its rows when rows are added and deleted before it', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'create table if not exists walk (id integer primary key); insert or ignore into walk values (10), (20), (30), (40), (50), (60), (70)')
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await item(page, 'walk').click()
    await page.getByLabel('Rows per page').fill('2')
    await page.getByLabel('Rows per page').press('Enter')
    const cell = (v: string) => page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: v, exact: true })
    const next = page.getByRole('button', { name: 'Next page' }), prev = page.getByRole('button', { name: 'Previous page' })
    await expect(page.getByText('1–2 of 7')).toBeVisible()
    await next.click()
    await expect(cell('40')).toBeVisible()
    // elsewhere three rows come before the page and one of it goes
    const other = await page.context().newPage() // it opens the workspace again by itself
    await other.goto('/')
    await expect(item(other, 'customers')).toBeVisible()
    await runSQL(other, 'insert into walk values (1), (2), (3); delete from walk where id = 30')
    await other.close()
    await page.getByRole('button', { name: 'Reload', exact: true }).click()
    await expect(cell('50')).toBeVisible() // still the rows after 20
    await expect(cell('40')).toBeVisible()
    await expect(page.getByText('3–4 of 9')).toBeVisible()
    await next.click()
    await expect(cell('70')).toBeVisible()
    await expect(next).toBeDisabled() // by the count there would be three more
    await prev.click()
    await expect(cell('40')).toBeVisible()
    await prev.click()
    await expect(cell('20')).toBeVisible() // 10 and 20: three rows are still before them
    await expect(prev).toBeEnabled()
    await prev.click()
    await prev.click()
    await expect(cell('1')).toBeVisible()
    await expect(prev).toBeDisabled()
    await expect(page.getByText('1–2 of 9')).toBeVisible()
    await runSQL(page, 'drop table walk') // the schema diff specs list the tables of this file
  })

  test('discarding staged changes restores the grid', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' })
    await edit.getByRole('button', { name: 'Set NULL' }).click()
    const staged = page.getByRole('region', { name: 'Staged changes' })
    await expect(staged).toBeVisible()
    await staged.getByRole('button', { name: 'Discard' }).click()
    const confirm = page.getByRole('dialog')
    if (await confirm.count()) await confirm.getByRole('button', { name: /discard/i }).click()
    await expect(staged).toHaveCount(0)
    await expect(grid.getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  })

  test('leaving the workspace asks about staged changes, and typed SQL survives leaving and a reload', async ({ page }) => {
    await connect(page, 'locked')
    const url = page.url()
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    await page.locator('.cm-content').last().click()
    await page.keyboard.insertText('select 42 as kept')
    await page.reload() // right after typing
    await expect(page.locator('.cm-content').last()).toContainText('select 42 as kept')
    await page.locator('.cm-content').last().click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.insertText(', 43 as too')

    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' })
    await edit.getByRole('textbox', { name: 'Value of name' }).fill('Bobby')
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    const ask = page.getByRole('dialog', { name: 'Leave without sending the changes?' })
    await page.goBack().catch(() => {}) // the navigation is refused
    await ask.getByRole('button', { name: 'Stay' }).click()
    await expect(ask).toHaveCount(0)
    expect(page.url()).toBe(url)
    await expect(grid.getByRole('gridcell', { name: 'Bobby', exact: true })).toBeVisible()

    await page.goBack().catch(() => {})
    await ask.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page.getByText('4 connections')).toBeVisible()
    await page.getByRole('button', { name: 'Resume' }).first().click()
    await page.getByRole('tab', { name: /Query 1/ }).click()
    await expect(page.locator('.cm-content').last()).toContainText('select 42 as kept, 43 as too')
  })

  test('undo steps back in order, and an edit made while the changes are sent stays pending', async ({ page }) => {
    await connect(page, 'masked')
    await runSQL(page, "insert or replace into customers (id, name, city) values (60, 'Slow', 'One'), (61, 'Next', 'Two')")
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
    const set = async (from: string, col: string, to: string) => {
      await grid.getByRole('gridcell', { name: from, exact: true }).dblclick()
      const edit = page.getByRole('dialog', { name: `Edit ${col}` })
      await edit.getByRole('textbox', { name: `Value of ${col}` }).fill(to)
      await edit.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(grid.getByRole('gridcell', { name: to, exact: true })).toBeVisible()
    }
    const act = (action: string) => page.evaluate((a) => { window.dispatchEvent(new CustomEvent('manydb:action', { cancelable: true, detail: { action: a } })) }, action)
    await set('Two', 'city', 'Two b')
    await set('One', 'city', 'One b')
    await set('Two b', 'city', 'Two c')
    await act('undo') // the last change, although another row's comes later in the list
    await expect(grid.getByRole('gridcell', { name: 'Two b', exact: true })).toBeVisible()
    await expect(grid.getByRole('gridcell', { name: 'One b', exact: true })).toBeVisible()

    let go = () => {}
    const held = new Promise<void>((r) => { go = r })
    await page.route('**/apply', async (route) => { await held; await route.continue() })
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await set('Slow', 'name', 'Late')
    go()
    await expect(page.getByText('Changes sent, except what you changed since')).toBeVisible()
    await expect(staged).toContainText(/1\s*staged change/)
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await expect(staged).toHaveCount(0)
    await act('redo') // nothing that was sent comes back
    await expect(page.getByText('Nothing to redo')).toBeVisible()
    await expect(grid.getByRole('gridcell', { name: 'Late', exact: true })).toBeVisible()
  })

  test('a database that stops answering: the messages say what to do, and what was typed stays', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
    await grid.getByRole('gridcell', { name: 'Oslo', exact: true }).first().dblclick()
    await page.getByRole('textbox', { name: 'Value of city' }).fill('Typed before')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const down = { error: 'failed to connect: dial tcp 127.0.0.1:1: connect: connection refused', partial: false }
    await page.route('**/apply', (r) => r.fulfill({ status: 400, json: down }))
    await page.route('**/object/columns**', (r) => r.fulfill({ status: 500, json: down }))
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await expect(page.getByText('Nothing was saved. Your changes are still here.')).toBeVisible()
    await expect(staged).toContainText('Typed before')

    await item(page, 'orders').click() // its columns cannot be read, so its rows are never asked for
    await expect(page.getByText('The database does not answer. Check that it is running, then try again.')).toBeVisible()
    await expect(page.getByText('Loading rows…')).toHaveCount(0)
    await page.unroute('**/object/columns**')
    await page.unroute('**/apply')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(grid.locator('visible=true').getByRole('gridcell').first()).toBeVisible()

    const more = page.getByRole('button', { name: 'More actions' }).locator('visible=true')
    await more.click()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused() // a menu gives the focus back
  })

  test('an unanswered save reads the rows again and keeps the changes, a reconnect keeps them too', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }).locator('visible=true'), staged = page.getByRole('region', { name: 'Staged changes' })
    await grid.getByRole('gridcell', { name: 'Oslo', exact: true }).first().dblclick()
    await page.getByRole('textbox', { name: 'Value of city' }).fill('Carried')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.route('**/apply', (r) => r.fulfill({ status: 400, json: { error: 'commit: unexpected EOF', partial: false, unknown: true } }))
    const again = page.waitForRequest('**/rows')
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await expect(page.getByText('It is not known whether the changes were saved')).toBeVisible()
    await again
    await expect(staged).toContainText('Carried')
    await page.unroute('**/apply')

    await page.getByTitle(/^Reconnect: closes/).click()
    await expect(page.getByText('1 unsent change in table tabs is kept.')).toBeVisible()
    const old = page.url()
    await page.getByRole('button', { name: 'Reconnect', exact: true }).click()
    await expect(page).not.toHaveURL(old)
    await expect(staged).toContainText('Carried')
    await expect(grid.getByRole('gridcell', { name: 'Carried', exact: true })).toBeVisible()
  })

  test('a change of a row that someone else has changed is refused, and offers the new values', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }).locator('visible=true'), staged = page.getByRole('region', { name: 'Staged changes' })
    const edit = async (cell: string, to: string) => {
      await grid.getByRole('gridcell', { name: cell, exact: true }).first().dblclick()
      await page.getByRole('textbox', { name: 'Value of email' }).fill(to)
      await page.getByRole('button', { name: 'Save', exact: true }).click()
    }
    await edit('ann@x.io', 'mine-1'); await edit('cy@x.io', 'mine-3')
    // someone else writes to the row of Cy, the second change; a server with [table] check_changed answers so
    const message = 'email of customers id=3 was changed by someone else after the row was loaded'
    await page.route('**/apply', (r) => r.fulfill({ status: 400, json: { error: `statement 2: ${message}`, partial: false, stale: { change: 2, columns: ['email'], message } } }))
    await page.route('**/rows', async (r) => { const a = await r.fetch(), b = await a.json(); await r.fulfill({ response: a, json: { ...b, cells: b.cells.map((c: string[]) => c.map((v) => (v === 'cy@x.io' ? 'theirs' : v))) } }) })
    const offer = page.getByRole('dialog', { name: 'Nothing was saved' })
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await expect(offer).toContainText(message)
    await offer.getByRole('button', { name: 'Cancel' }).click()
    await expect(staged).toContainText('mine-1'); await expect(staged).toContainText('mine-3')
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await offer.getByRole('button', { name: 'Reload, keep my changes' }).click()
    await expect(page.getByText('Reloaded: email of id=3 is theirs now (it was cy@x.io), yours is mine-3')).toBeVisible()
    await expect(grid.getByRole('gridcell', { name: 'mine-3', exact: true })).toBeVisible()
    await staged.getByRole('button', { name: 'Send changes' }).click()
    await offer.getByRole('button', { name: 'Drop my change of this row' }).click()
    await expect(grid.getByRole('gridcell', { name: 'theirs', exact: true })).toBeVisible()
    await expect(staged).toContainText('mine-1'); await expect(staged).not.toContainText('mine-3')
  })

  test('what the driver says about a page of a table is shown', async ({ page }) => {
    await connect(page, 'shop')
    const note = '2 of the documents have a longer text in city than its index keeps'
    await page.route('**/rows', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), message: note } }) })
    await item(page, 'customers').click()
    await expect(page.getByText(note)).toBeVisible()
  })

  test('a reconnect goes back to the open database, or keeps the old session', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }).locator('visible=true'), staged = page.getByRole('region', { name: 'Staged changes' })
    await grid.getByRole('gridcell', { name: 'Oslo', exact: true }).first().dblclick()
    await page.getByRole('textbox', { name: 'Value of city' }).fill('Carried')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    // the connection opens on its default database, which is not the one the workspace is on
    let info: { database: string }, works = false
    await page.route('**/api/sessions', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); const a = await r.fetch(); info = await a.json(); await r.fulfill({ response: a, json: { ...info, database: 'elsewhere' } }) })
    await page.route('**/api/sessions/*/database', (r) => (works && r.request().postDataJSON().Name === info.database ? r.fulfill({ json: info }) : r.fulfill({ status: 400, json: { error: 'no such database' } })))
    const old = page.url(), reconnect = async () => { await page.getByTitle(/^Reconnect: closes/).click(); await page.getByRole('button', { name: 'Reconnect', exact: true }).click() }
    await reconnect()
    await expect(page.getByText('Could not reconnect: no such database')).toBeVisible()
    await expect(page).toHaveURL(old)
    await expect(staged).toContainText('Carried')
    works = true
    await reconnect()
    await expect(page).not.toHaveURL(old)
    await expect(staged).toContainText('Carried')
  })

  test('import: a file for another table is not loaded, and becomes a new table when asked', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Import/ }).click()
    const dlg = page.getByRole('dialog', { name: 'Import into customers' }), go = dlg.getByRole('button', { name: 'Import', exact: true })
    await dlg.getByLabel('File', { exact: true }).setInputFiles({ name: 'parts.csv', mimeType: 'text/csv', buffer: Buffer.from('part,weight\nbolt,3\n') })
    await expect(dlg.getByText('Skipped, customers has no column of that name: part, weight.')).toBeVisible()
    await expect(go).toBeDisabled()
    await dlg.getByLabel('Create the table').check()
    await dlg.getByLabel('New table').fill('parts_in')
    await go.click()
    await expect(dlg.getByText('Done. 1 row in 1 batch.')).toBeVisible()
    await dlg.getByRole('button', { name: 'Close' }).last().click()
    await expect(item(page, 'parts_in')).toBeVisible()
    await runSQL(page, 'drop table parts_in') // the schema diff test counts the tables
    await expect(page.getByRole('tab', { name: 'ok 1 drop table parts_in' })).toBeVisible()
  })

  test('import: a file dropped on the open dialog is the dialog\'s', async ({ page }, info) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    const file = (name: string, text: string) => { const f = info.outputPath(name); writeFileSync(f, text); return f }
    const a = file('a.csv', 'name,city\nZed,Bern\n'), b = file('b.csv', 'name,city\nYan,Lima\nXia,Lyon\n'), png = file('c.png', 'x')
    const cdp = await page.context().newCDPSession(page)
    const drop = async (f: string, x: number, y: number) => { // a drag from the file manager
      for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await cdp.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: [f], dragOperationsMask: 1 } })
    }
    const on = async (l: Locator) => { const r = (await l.boundingBox())!; return [r.x + r.width / 2, r.y + r.height / 2] as const }
    const dlg = page.getByRole('dialog', { name: 'Import into customers' }), field = dlg.getByLabel('File', { exact: true }), shown = () => field.evaluate((e: HTMLInputElement) => e.files?.[0]?.name)
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Import/ }).click()
    await drop(a, ...await on(field))
    await expect(dlg).toHaveCount(1)
    await expect(dlg.getByText('Preview of 1 row from a.csv')).toBeVisible()
    expect(await shown()).toBe('a.csv')
    await drop(b, ...await on(dlg.getByRole('heading'))) // anywhere on it
    await expect(dlg).toHaveCount(1)
    await expect(dlg.getByText('Preview of 2 rows from b.csv')).toBeVisible()
    expect(await shown()).toBe('b.csv')
    await drop(png, ...await on(dlg.getByRole('heading')))
    await expect(dlg.getByText('Drop a CSV, JSON, SQL or Parquet file')).toBeVisible()
    expect(await shown()).toBe('b.csv')
    await dlg.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('button', { name: 'Export', exact: true }).first().click() // another dialog of the tab: nothing behind it takes the file, and the page stays
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await drop(a, ...await on(page.getByRole('dialog').getByRole('heading')))
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(dlg).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await drop(a, ...await on(page.getByRole('grid', { name: 'Table data' }))) // the table itself still takes one
    await expect(dlg.getByText('Preview of 1 row from a.csv')).toBeVisible()
  })

  test('import: the columns mapped by hand stay mapped when an option changes', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'create table people_in (id integer primary key, name text, email text, score numeric, note text)')
    await expect(page.getByRole('tab', { name: /^ok 1 create table/ })).toBeVisible()
    await item(page, 'people_in').click()
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Import/ }).click()
    const dlg = page.getByRole('dialog', { name: 'Import into people_in' }), at = (c: string) => dlg.getByRole('button', { name: `Map ${c}`, exact: true })
    await dlg.getByLabel('File', { exact: true }).setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from('name,mail,score,remark\nZed,zed@x.io,,r1\nYan,yan@x.io,5,none\n') })
    for (const [c, to] of [['mail', 'email'], ['remark', 'note'], ['name', 'skip']]) {
      await at(c).click()
      await page.getByRole('menuitemradio', { name: to, exact: true }).click()
    }
    const kept = async () => { await expect(at('name')).toHaveText('skip'); await expect(at('mail')).toHaveText('email'); await expect(at('score')).toHaveText('score'); await expect(at('remark')).toHaveText('note') }
    await kept()
    const again = async (change: () => Promise<void>) => { const read = page.waitForResponse('**/import/preview'); await change(); await read } // every option reads the preview again
    await again(() => dlg.getByLabel('Empty is NULL').check())
    await kept()
    await again(() => dlg.getByLabel('Keep formula apostrophe').check())
    await kept()
    await again(() => dlg.getByLabel('NULL as').fill('none'))
    await kept()
    await again(() => dlg.getByLabel('Header row').uncheck())
    await expect(dlg.getByText('Your choice for mail, remark, name is not used: the file or people_in no longer has the column.')).toBeVisible()
    await again(() => dlg.getByLabel('Header row').check())
    await kept()
    await again(() => dlg.getByLabel('Create the table').check())
    await expect(at('mail')).toHaveText('mail')
    await again(() => dlg.getByLabel('Create the table').uncheck())
    await kept()
    await dlg.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(dlg.getByText('Done. 2 rows in 1 batch.')).toBeVisible()
    await dlg.getByRole('button', { name: 'Close' }).last().click()
    const rows = page.getByRole('grid', { name: 'Table data' }).getByRole('row')
    await expect(rows.filter({ hasText: 'zed@x.io' })).toHaveText(/1\s*NULL\s*zed@x\.io\s*NULL\s*r1/)
    await expect(rows.filter({ hasText: 'yan@x.io' })).toHaveText(/2\s*NULL\s*yan@x\.io\s*5\s*NULL/)
    await runSQL(page, 'drop table people_in')
    await expect(page.getByRole('tab', { name: 'ok 1 drop table people_in' })).toBeVisible()
  })

  test('import: a file with semicolons puts its delimiter in the field, once', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Import/ }).click()
    const dlg = page.getByRole('dialog', { name: 'Import into customers' }), delimiter = dlg.getByLabel('Delimiter')
    await dlg.getByLabel('File', { exact: true }).setInputFiles({ name: 'semi.csv', mimeType: 'text/csv', buffer: Buffer.from('id;name\n901;"a, b"\n902;"say ""x"""\n') })
    await expect(delimiter).toHaveValue(';')
    await expect(dlg.getByText('The file looks like it is separated by ";". The field Delimiter has it now.')).toBeVisible()
    await expect(dlg.getByText('Preview of 2 rows from semi.csv')).toBeVisible()
    await expect(dlg.getByRole('cell', { name: 'say "x"' })).toBeVisible()
    await delimiter.fill(',') // the user knows better: it stays, and the error names the delimiter
    await expect(dlg.getByRole('alert')).toContainText('bare "')
    await expect(dlg.getByText(/^Read with the delimiter ",".*separated by ";"\.$/)).toBeVisible()
    await expect(delimiter).toHaveValue(',')
    await dlg.getByLabel('File', { exact: true }).setInputFiles({ name: 'tabs.tsv', mimeType: 'text/csv', buffer: Buffer.from('id\tname\n901\tx\n') })
    await expect(delimiter).toHaveValue('\t')
    await expect(dlg.getByText('Preview of 1 row from tabs.tsv')).toBeVisible()
  })

  test('rows are read only while the primary key column is hidden, and the page says why', async ({ page }) => {
    await connect(page, 'masked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' }), columns = page.getByRole('button', { name: /^Columns/ })
    await expect(page.getByRole('button', { name: 'Add row' })).toBeVisible()
    await columns.click()
    await page.getByRole('checkbox', { name: 'id', exact: true }).uncheck()
    await page.keyboard.press('Escape')
    await expect(page.getByText('read only', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add row' })).toHaveCount(0)
    await grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
    await expect(page.getByRole('status')).toContainText('primary key column id is hidden')
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await columns.click()
    await page.getByRole('checkbox', { name: 'id', exact: true }).check()
    await expect(page.getByRole('button', { name: 'Add row' })).toBeVisible()
  })

  test('a column hidden just before the tab is closed, or the page left, stays hidden', async ({ page }) => {
    await connect(page, 'shop')
    const grid = page.getByRole('grid', { name: 'Table data' }), heads = grid.getByRole('columnheader')
    const toggle = async (name: string) => { await page.getByRole('button', { name: /^Columns/ }).click(); await page.getByRole('checkbox', { name, exact: true }).click(); await page.keyboard.press('Escape') }
    await item(page, 'orders').dblclick()
    await expect(heads).toHaveCount(4)
    await toggle('placed')
    await expect(heads).toHaveCount(3)
    await page.getByRole('button', { name: 'Close orders' }).click()
    await expect(grid).toHaveCount(0)
    await item(page, 'orders').dblclick()
    await expect(heads).toHaveText([/id/, 'customer_id', 'total'])
    await toggle('total')
    await expect(heads).toHaveCount(2)
    await page.reload()
    await expect(heads).toHaveText([/id/, 'customer_id'])
  })

  test('a committed change is undone from the history, with a warning when the row changed since', async ({ page }) => {
    await connect(page, 'masked')
    await runSQL(page, "insert or replace into customers (id, name, city) values (50, 'Undo', 'Before')")
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Before', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit city' })
    await edit.getByRole('textbox', { name: 'Value of city' }).fill('After')
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Send changes' }).click()
    await expect(grid.getByRole('gridcell', { name: 'After', exact: true })).toBeVisible()
    await runSQL(page, "update customers set city = 'Newer' where id = 50")

    await page.getByRole('button', { name: 'History', exact: true }).first().click()
    const entry = page.locator('[tabindex="0"]', { has: page.locator('pre', { hasText: /^UPDATE "customers" SET "city" = 'After'/ }) }).first()
    await entry.getByRole('button', { name: 'Actions for this statement' }).click()
    await page.getByRole('menuitem', { name: 'Undo this commit…' }).click()
    const plan = page.getByRole('dialog')
    await expect(plan.getByRole('list', { name: 'Warnings' })).toContainText('has changed since the commit (city)')
    await expect(plan).toContainText(`SET "city" = 'Before'`)
    await plan.getByRole('button', { name: 'Send changes' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await item(page, 'customers').click()
    await expect(grid.getByRole('gridcell', { name: 'Before', exact: true })).toBeVisible()
    await runSQL(page, 'delete from customers where id = 50')
  })

  test('Enter in the password box of a preview sends it, with an error kept in lines', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
    await page.getByRole('textbox', { name: 'Value of name' }).fill('Anna')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    // the plan's answer is changed to ask for a password, and apply is answered here: nothing is written
    await page.route('**/plan', async (r) => { const a = await r.fetch(), b = await a.json(); await r.fulfill({ response: a, json: { ...b, gate: { ...b.gate, password: true } } }) })
    await page.route('**/apply', (r) => r.fulfill({ status: 409, json: { error: 'wrong password' } }))
    await page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Preview SQL' }).click()
    const sent = page.waitForRequest('**/apply')
    await page.getByLabel('Database password').fill('pw')
    await page.keyboard.press('Enter')
    expect((await sent).postDataJSON()).toMatchObject({ confirmed: true, password: 'pw' })
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('wrong password')
  })

  test('sending a change asks first in alert mode, then writes it', async ({ page }) => {
    await connect(page, 'locked')
    await runSQL(page, "update customers set city = 'Rome' where id = 4") // an earlier run of this test may have changed it
    await page.getByRole('dialog').getByRole('button', { name: /run|send|confirm|continue|yes/i }).first().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Rome', exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit city' })
    await edit.getByRole('textbox', { name: 'Value of city' }).fill('Roma; DROP TABLE customers --')
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Send changes' }).click()
    const ask = page.getByRole('dialog')
    await expect(ask).toContainText('UPDATE "customers" SET "city"')
    await ask.getByRole('button', { name: /run|send|confirm|continue|yes/i }).first().click()
    await expect(page.getByRole('region', { name: 'Staged changes' })).toHaveCount(0)
    await runSQL(page, 'select city, (select count(*) from customers) as n from customers where id = 4')
    const res = page.getByRole('grid', { name: 'Query result' }).last()
    await expect(res.getByRole('gridcell', { name: 'Roma; DROP TABLE customers --' })).toBeVisible() // stored as data, not run
    await expect(res.getByRole('gridcell', { name: '4', exact: true })).toBeVisible()
  })
  // without an open result Load more runs the statement again: what comes back in another order replaces the result, and that is said
  test('Load more on a statement that answers in another order replaces the rows', async ({ page }) => {
    await connect(page, 'shop')
    const nums = 'with recursive n(i) as (select 1 union all select i + 1 from n where i < 700) select i from n order by '
    await runSQL(page, nums + 'i')
    const button = page.getByRole('button', { name: 'Load more', exact: true }).last(), order = page.getByText('its rows came in another order')
    await button.click()
    await expect(page.getByText('600 rows')).toBeVisible()
    await page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: '1', exact: true }).first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: /^Export…/ }).click()
    await expect(page.getByRole('dialog').getByText('Only the first 600 rows are exported: the query returns more.')).toBeVisible()
    const got = page.waitForEvent('download')
    await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click()
    expect((await got).suggestedFilename()).toMatch(/-first-600-rows\.csv$/)
    await expect(page.getByText('Export saved: only the first 600 rows, the query returns more')).toBeVisible()
    await expect(order).toHaveCount(0)
    await runSQL(page, nums + 'random()')
    await button.click()
    await expect(order).toBeVisible()
    await button.click()
    await expect(page.getByText('700 rows')).toBeVisible()
    await expect(button).toHaveCount(0) // every number once, not 700 of three draws
  })
  // SQLite keeps a cut result open in WAL mode only; without it Load more runs the statement again
  for (const [mode, open] of [['delete', false], ['wal', true]] as const) {
    test(`a result stays editable after Load more, with its pending changes (journal mode ${mode})`, async ({ page }) => {
      await connect(page, 'masked')
      await runSQL(page, `pragma journal_mode = ${mode}; drop table if exists ticks; create table ticks (id integer primary key, name text);` +
        "insert into ticks with recursive n(i) as (select 1 union all select i + 1 from n where i < 700) select i, 'n' || i from n")
      await expect(page.getByRole('tab', { name: /^ok 4 insert/ })).toBeVisible()
      const ran = page.waitForResponse((r) => r.url().endsWith('/exec'))
      await runSQL(page, 'select * from ticks order by id')
      expect(!!(await (await ran).json()).results[0].cursor).toBe(open)
      const res = page.getByRole('grid', { name: 'Query result' }).last()
      const name = (v: string) => res.getByRole('gridcell', { name: v, exact: true })
      const button = (v: string | RegExp) => page.getByRole('button', { name: v, exact: true }).last()
      await name('n1').dblclick()
      const edit = page.getByRole('dialog', { name: 'Edit name' })
      await edit.getByRole('textbox', { name: 'Value of name' }).fill('first')
      await edit.getByRole('button', { name: 'Save', exact: true }).click()
      await name('n2').click()
      await button('Delete row').click()
      for (const rows of ['600 rows', '700 rows']) {
        await button('Load more').click()
        await expect(page.getByText(rows)).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0) // nothing to discard, so nothing to ask
        await expect(name('first')).toBeVisible()
      }
      await button('Undo').click()
      await button('Undo').click()
      await expect(name('n1')).toBeVisible()
      await button('Redo').click()
      await button('Redo').click()
      await expect(name('first')).toBeVisible()
      await button('Send changes (2 pending)').click()
      await expect(name('n2')).toHaveCount(0)
      await expect(name('first')).toBeVisible()
      await expect(page.getByText('699 rows')).toBeVisible() // the whole grown result is read again
      await runSQL(page, 'drop table ticks; pragma journal_mode = delete')
    })
  }
})

test.describe('layout', () => {
  test('a long form keeps its title, close button and Save in view', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 620 }) // shorter than the form
    await page.goto('/')
    await page.getByTitle('New Snowflake connection').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'New connection' })).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeInViewport()
    await dialog.getByLabel('Options').scrollIntoViewIfNeeded()
    await expect(dialog.getByRole('heading', { name: 'New connection' })).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeInViewport()
    // the fields are named for the engine
    await expect(dialog.getByLabel('Account')).toHaveValue('')
    await expect(dialog.getByLabel('Access token')).toBeVisible()
    await expect(dialog.getByLabel('Private key file')).toBeVisible()
    await expect(dialog.getByLabel('Port')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByTitle('New Cloudflare D1 connection').click()
    await expect(dialog.getByLabel('Account ID')).toHaveValue('')
    await expect(dialog.getByLabel('API token')).toBeVisible()
    await expect(dialog.getByLabel('User', { exact: true })).toHaveCount(0)
  })

  test('result actions stay in view next to many result tabs, and a tab is named by its statement', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 })
    await connect(page, 'shop')
    await runSQL(page, '-- a note above the statement\nselect 1 as a; select 2 as b; select 3 as c; select 4 as d; select 5 as e; select 6 as f')
    const tabs = page.getByRole('tablist', { name: 'Results' }).getByRole('tab')
    await expect(tabs).toHaveCount(6)
    await expect(tabs.first()).toContainText('select 1 as a')
    await expect(tabs.first()).not.toContainText('a note above')
    for (const name of ['Message', 'Chart', 'Export all tabs']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport()
  })

  test('Send changes is in view at every width, in a result and in a table', async ({ page }) => {
    await connect(page, 'locked')
    await runSQL(page, 'select * from customers')
    await page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
    await page.getByRole('textbox', { name: 'Value of name' }).fill('Anna')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const all = page.getByRole('toolbar', { name: 'Edit the result' }).getByRole('button')
    for (const width of [1280, 1000, 375]) {
      await page.setViewportSize({ width, height: 800 })
      for (const b of await all.all()) await expect(b).toBeInViewport({ ratio: 1 })
      for (const name of ['Message', 'Chart', 'Export all tabs']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    const bar = page.getByRole('toolbar').filter({ has: page.getByRole('button', { name: 'Query builder' }) })
    expect((await bar.boundingBox())!.height).toBeLessThan(50) // one line
    await page.setViewportSize({ width: 770, height: 800 }) // the width of a pane with two tabs side by side: what runs, then the tools
    expect((await bar.boundingBox())!.height).toBeLessThan(80)
    await item(page, 'customers').click()
    await page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()
    await page.getByRole('textbox', { name: 'Value of name' }).fill('Bo')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.setViewportSize({ width: 375, height: 800 })
    await expect(page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Send changes' })).toBeInViewport({ ratio: 1 })
  })

  test('a session the server no longer has is not offered as Resume', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => sessionStorage.setItem('manydb-open', JSON.stringify({ shop: 'deadbeefdeadbeef' })))
    await page.reload()
    await expect(page.getByText('4 connections')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0)
    expect(await page.evaluate(() => sessionStorage.getItem('manydb-open'))).toBe('{}') // forgotten, not just hidden
    await expect(page.getByRole('button', { name: /^Connect to / })).toHaveCount(4)
  })
})

test.describe('the password of a safe mode', () => {
  test('is sent with Enter, and is not kept after Cancel', async ({ page }) => {
    await connect(page, 'shop')
    const sent: string[] = []
    let ends = '' // how the next confirmed run ends
    // SQLite has no password: the server's refusal is played here, as Safe Mode 1 gives it on a server engine
    await page.route('**/exec', async (r) => {
      const { password } = r.request().postDataJSON()
      if (password !== undefined) sent.push(password)
      if (password === 'right' && ends === 'no answer') return r.abort()
      if (password === 'right' && ends === 'error') return r.fulfill({ status: 400, json: { error: 'no statement at the cursor' } })
      if (password === 'right' && ends === 'cancel') return // never answered
      if (password === 'right') return r.continue()
      await r.fulfill({ status: 409, json: { error: password ? 'wrong password' : 'Safe Mode 1: enter the database password', gate: { confirm: true, password: true }, level: 'Safe Mode 1', statements: ['select 5 as five'] } })
    })
    await runSQL(page, 'select 5 as five')
    const box = page.getByLabel('Database password')
    await box.fill('half-typed')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('toolbar', { name: 'Query toolbar' }).getByRole('button', { name: 'Run all' }).click()
    await expect(box).toHaveValue('')
    await expect(page.getByRole('dialog').getByText('Safe Mode 1: enter')).toHaveCount(0) // nothing was tried yet, so nothing is wrong yet
    await box.fill('right')
    await box.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell', { name: '5' })).toBeVisible()
    expect(sent).toEqual(['right'])
    // nor after a run that was confirmed and then did not finish: no answer, an error, or Cancel in the toolbar
    const toolbar = page.getByRole('toolbar', { name: 'Query toolbar' }), run = toolbar.getByRole('button', { name: 'Run all' })
    for (const end of ['no answer', 'error', 'cancel']) {
      ends = end
      await run.click()
      await expect(box).toHaveValue('')
      await box.fill('right')
      await box.press('Enter')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      if (end === 'cancel') await toolbar.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(page.getByRole('alert')).toBeVisible()
    }
    await run.click()
    await expect(box).toHaveValue('')
  })
})

test.describe('keyboard', () => {
  test('the prefix key opens the key-binding list, and Escape closes it', async ({ page }) => {
    await connect(page, 'shop')
    await page.locator('[data-ctx=sidebar]').click()
    await page.keyboard.press('Control+d')
    await page.keyboard.press('?')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('new SQL editor tab')
    await expect(dialog).toContainText('commit changes')
    await expect(dialog).toContainText('list key bindings')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test('the grid has the focus again after the cell editor and the find bar', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'customers').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await grid.getByRole('gridcell', { name: 'Ann', exact: true }).click()
    await page.keyboard.press('Enter')
    await page.getByRole('textbox', { name: 'Value of name' }).fill('Anna')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(grid).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(grid.locator('[data-rk]').nth(1)).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab') // saves, and edits the next cell
    await expect(page.getByRole('textbox', { name: 'Value of email' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(grid).toBeFocused()
    await page.keyboard.press('/')
    await expect(page.getByRole('textbox', { name: 'Find', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(grid).toBeFocused()
  })

  test('Enter on Pin in the sidebar pins the table and does not open it', async ({ page }) => {
    await connect(page, 'frozen')
    await item(page, 'orders').focus()
    await page.keyboard.press('ArrowUp') // the arrows walk the rows; the row in focus shows its buttons
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Pin customers' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Unpin customers' }).first()).toBeAttached()
    await expect(page.getByRole('grid', { name: 'Table data' })).toHaveCount(0)
  })

  test('prefix e opens a new SQL editor', async ({ page }) => {
    await connect(page, 'shop')
    await page.locator('[data-ctx=sidebar]').click()
    await page.keyboard.press('Control+d')
    await page.keyboard.press('e')
    await expect(page.getByRole('toolbar', { name: 'Query toolbar' })).toBeVisible()
  })

  test('the panel after the prefix shows every key at once, the focused pane first, and counts what a small window leaves out', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'orders').click()
    await page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: '10.5', exact: true }).click()
    const panel = page.getByRole('status', { name: 'Keys after the prefix' })
    // the keys that lie wholly inside the panel and the window
    const seen = () => panel.evaluate((el) => {
      const b = el.getBoundingClientRect(), all = [...el.querySelectorAll('[data-key]')]
      return { all: all.length, inside: all.filter((x) => { const r = x.getBoundingClientRect(); return r.top >= Math.max(0, b.top) && r.bottom <= Math.min(innerHeight, b.bottom) }).length }
    })
    await page.keyboard.press('Control+d')
    await expect(panel).toContainText('add row')
    const full = await seen()
    expect(full.all).toBeGreaterThan(80)
    expect(full.inside).toBe(full.all)
    await expect(panel).not.toContainText('more')
    await expect(panel.locator('[data-key]').filter({ hasText: 'go to tab' })).toHaveText('1-9go to tab')
    const text = await panel.innerText()
    expect(text.indexOf('add row')).toBeLessThan(text.indexOf('Global'))
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await page.setViewportSize({ width: 800, height: 500 })
    await page.keyboard.press('Control+d')
    await expect(panel).toContainText(/… \d+ more: C-d \? lists them all/)
    const cut = await seen()
    expect(cut.inside).toBe(cut.all)
    await expect(panel).toContainText(`… ${full.all - cut.all} more`)
    await expect(panel).toContainText('add row')
    await page.keyboard.press('Escape')
  })

  test('the connection menu opened by its key takes the keys, and gives the focus back', async ({ page }) => {
    let slow = false
    await page.route('**/api/connections', async (r) => { if (slow) await new Promise((d) => setTimeout(d, 600)); await r.continue() })
    await connect(page, 'shop')
    slow = true
    await page.reload() // the start page has read the list of connections already
    await item(page, 'orders').click()
    const grid = page.getByRole('grid', { name: 'Table data' }), menu = page.getByRole('menu', { name: 'Connections' }), entry = (n: string) => menu.getByRole('menuitem', { name: n })
    const press = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
    await grid.getByRole('gridcell', { name: '10.5', exact: true }).click()
    await press('Shift+K')
    await expect(menu).toBeFocused() // the list is still on its way
    await page.keyboard.press('Enter')
    await expect(entry('shop')).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowUp')
    await expect(entry('MCP activity')).toBeFocused()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.keyboard.press('Escape') // one press, also with a cell selected
    await expect(menu).toHaveCount(0)
    await expect(grid).toBeFocused()
    await expect(grid.locator('[data-rk][aria-selected=true]')).toContainText('10.5')
    // from the editor: what is typed does not reach the SQL
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    const sql = page.locator('.cm-content').last()
    await sql.click()
    await page.keyboard.insertText('select 1')
    await press('Shift+K')
    await expect(entry('shop')).toBeFocused()
    await page.keyboard.type('pg')
    await page.keyboard.press('Escape')
    await expect(sql).toBeFocused()
    await expect(sql).toHaveText('select 1')
  })

  test('focus left and right reach the object list and the grid, and a menu gives the focus back', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'orders').click()
    const grid = page.getByRole('grid', { name: 'Table data' })
    await expect(grid).toHaveAttribute('aria-rowcount', '4')
    await grid.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Shift+F10')
    await expect(page.getByRole('menu', { name: 'Cell menu' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(grid).toBeFocused()
    await page.keyboard.press('Control+h')
    await expect(page.locator('[data-sb-item][aria-current=true]').first()).toBeFocused() // not the handle that resizes the sidebar
    await page.keyboard.press('Control+l')
    await expect(grid).toBeFocused()
  })
})

test.describe('tools added with the new engines', () => {
  test('export offers Parquet, which takes no gzip on top', async ({ page }) => {
    await connect(page, 'shop')
    await item(page, 'customers').click()
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Format').click()
    await page.getByText('Parquet', { exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Format' })).toHaveText('Parquet')
    await expect(page.getByRole('dialog').getByText('Compress with gzip')).toHaveCount(0) // a Parquet file is compressed inside
  })

  test('scheduled queries: the list, run now, and the alert state', async ({ page }) => {
    await connect(page, 'shop')
    await anything(page, 'Scheduled queries')
    const row = page.locator('[data-schedule="many customers"]')
    await expect(row).toContainText('on shop every 1h0m0s, alert when > 2')
    await row.getByRole('button', { name: 'Run now' }).click()
    await expect(row).toHaveAttribute('data-state', 'alert')
    await expect(row).toContainText('1 row, value 4')
    await page.setViewportSize({ width: 375, height: 760 }) // on a phone the list does not scroll sideways
    await expect(row.getByRole('button', { name: 'Run now' })).toBeInViewport({ ratio: 1 })
    expect(await row.evaluate((e) => { const box = e.closest('table')!.parentElement!; return box.scrollWidth - box.clientWidth })).toBeLessThanOrEqual(0)
  })

  test('a test alert is sent only on a click, and a failed delivery shows in the schedule', async ({ page }) => {
    await connect(page, 'shop')
    await anything(page, 'Scheduled queries')
    const row = page.locator('[data-schedule="alerting"]')
    await expect(row).toContainText('alerts go to nowhere')
    await expect(row.locator('[data-delivery]')).toHaveCount(0)
    await expect(page.locator('[data-schedule="many customers"]').getByRole('button', { name: 'Send test' })).toHaveCount(0)
    await row.getByRole('button', { name: 'Send test' }).click()
    await expect(row.locator('[data-delivery="nowhere"]')).toContainText('✗ test alert not delivered to nowhere: connection refused (3 tries)', { timeout: 15_000 })
    await expect(page.getByRole('dialog')).not.toContainText('e2e-secret')
  })

  test('the audit log shows what ran, with failures marked', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'select 41 + 1 as audited; select broken_audit')
    await expect(page.getByRole('tablist', { name: 'Results' }).getByRole('tab')).toHaveCount(2)
    await anything(page, 'Audit log')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('row').filter({ hasText: 'select 41 + 1 as audited' }).first()).toHaveAttribute('data-ok', 'true')
    const failed = dialog.getByRole('row').filter({ hasText: 'select broken_audit' }).first() // the log keeps earlier runs too
    await expect(failed).toHaveAttribute('data-ok', 'false')
    await expect(failed).toContainText('no such column')
    for (const width of [1280, 375]) { // a statement wraps: the log scrolls down only
      await page.setViewportSize({ width, height: 760 })
      await expect.poll(() => dialog.getByRole('region', { name: 'Statements' }).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    }
    await dialog.getByLabel('Filter').fill('broken_audit')
    await expect(dialog.getByRole('row').filter({ hasText: 'audited;' })).toHaveCount(0)
  })

  test('the audit log shows its newest page, and Load older adds the one before it', async ({ page }) => {
    // the server's own log is short: the answers are cut to two entries, the requests and their paging are real
    const limits: (string | null)[] = []
    await page.route('**/api/audit?*', (route) => {
      const url = new URL(route.request().url())
      limits.push(url.searchParams.get('limit'))
      url.searchParams.set('limit', '2')
      return route.continue({ url: url.href })
    })
    await connect(page, 'shop')
    await runSQL(page, 'select 1 as p1; select 2 as p2; select 3 as p3; select 4 as p4; select 5 as twin; select 6 as twin')
    await expect(page.getByRole('tablist', { name: 'Results' }).getByRole('tab')).toHaveCount(6)
    await anything(page, 'Audit log')
    const dialog = page.getByRole('dialog'), statements = dialog.locator('tbody tr td:last-child')
    await dialog.getByLabel('Filter').fill('as p')
    await expect(statements).toHaveText([/4 as p4/, /3 as p3/])
    await dialog.getByRole('button', { name: 'Load older' }).click()
    await expect(statements).toHaveText([/4 as p4/, /3 as p3/, /2 as p2/, /1 as p1/])
    await dialog.getByLabel('Filter').fill('2 as p2')
    await expect(statements).toHaveText([/2 as p2/])
    await expect(dialog.getByRole('button', { name: 'Load older' })).toHaveCount(0) // the start of the log was reached
    await expect(dialog.getByText('No older entries.')).toHaveCount(0) // it was never asked for more
    // a page that is full with the only matches there are: the log before it is unread, and has none
    await dialog.getByLabel('Filter').fill('twin')
    await expect(statements).toHaveText([/6 as twin/, /5 as twin/])
    await dialog.getByRole('button', { name: 'Load older' }).click()
    await expect(dialog.getByRole('status')).toHaveText('No older entries.')
    await expect(statements).toHaveText([/6 as twin/, /5 as twin/])
    await expect(dialog.getByRole('button', { name: 'Load older' })).toHaveCount(0)
    // nothing found is not the same as nothing logged
    await dialog.getByLabel('Filter').fill('nowhere "at all"')
    await expect(dialog.getByText('Nothing matches "nowhere \\"at all\\"".')).toBeVisible()
    await expect(dialog.getByText('No statements logged yet.')).toHaveCount(0)
    expect(new Set(limits)).toEqual(new Set(['2000']))
    await page.route('**/api/audit?*', (route) => route.fulfill({ json: { enabled: true, entries: [], older: '' } })) // an empty log
    await dialog.getByLabel('Filter').fill('')
    await expect(dialog.getByText('No statements logged yet.')).toBeVisible()
  })

  test('a notebook report downloads as one HTML file with the results in it', async ({ page }) => {
    await connect(page, 'shop')
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    await page.locator('.cm-content').last().click()
    await page.keyboard.insertText("-- name: Cities\n-- where customers live\n-- barchart x: city, y: n\nselect city, count(*) as n from customers group by city order by city;\n\ndelete from customers;")
    await anything(page, 'Save a notebook report')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Title').fill('City report')
    // Save report is the filled button, as in every dialog
    expect(await dialog.getByRole('button', { name: 'Save report' }).evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Save report' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('notebook.html')
    const stream = await file.createReadStream()
    let html = ''
    for await (const chunk of stream) html += chunk
    expect(html).toContain('<title>City report</title>')
    expect(html).toContain('<td>Oslo</td>')
    expect(html).toContain('<svg ')
    expect(html).toContain('this statement changes data')
    // the delete was not run
    await runSQL(page, 'select count(*) as n from customers')
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: '4' })).toBeVisible()
  })
  test('schema diff writes its statements to an editor tab, a drop as a comment', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'create table if not exists tab_only_here (id integer primary key)')
    await expect(page.getByRole('tablist', { name: 'Results' }).getByRole('tab')).toHaveCount(1)
    await anything(page, 'Schema diff')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'In connection' }).click()
    await page.getByText('masked', { exact: true }).last().click()
    await dialog.getByRole('button', { name: 'Open in editor' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.cm-content:visible')).toContainText('-- DROP TABLE "tab_only_here";')
    await runSQL(page, 'drop table tab_only_here')
  })
  test('schema diff saves an up and a down file, with the statement that loses data marked', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, 'create table if not exists mig_only_here (id integer primary key, note text)')
    await expect(page.getByRole('tablist', { name: 'Results' }).getByRole('tab')).toHaveCount(1)
    await anything(page, 'Schema diff')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Migration files…' })).toBeDisabled() // no connection picked yet
    await dialog.getByRole('button', { name: 'In connection' }).click()
    await page.getByText('masked', { exact: true }).last().click()
    await dialog.getByRole('button', { name: 'Migration files…' }).click()
    await expect(dialog.getByText('only mig_only_here would go, and dropping tables is off')).toBeVisible()
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: 'Migration files…' }).click()
    await expect(dialog.getByLabel('Up script', { exact: true }).last()).toContainText('-- LOSES DATA: table "mig_only_here" goes with its rows')
    await dialog.getByRole('tab', { name: 'Down script' }).click()
    await expect(dialog.getByLabel('Down script', { exact: true }).last()).toContainText('-- COMES BACK EMPTY: table "mig_only_here"')
    await dialog.getByLabel('Name').fill('Drop the probe')
    await dialog.getByRole('button', { name: 'Save files' }).click()
    await expect(dialog.getByText('000001_drop_the_probe.up.sql')).toBeVisible()
    await expect(dialog.getByText('000001_drop_the_probe.down.sql')).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await runSQL(page, "select count(*) as n from pragma_table_info('mig_only_here'); drop table mig_only_here") // nothing was sent: both columns are still there
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: '2' })).toBeVisible()
  })


  test('a panel added to a board shows at once', async ({ page }) => {
    await connect(page, 'shop')
    const boards = (method: string, body?: object) => page.evaluate(async ([method, body]) => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      return (await fetch('/api/boards/Grows', { method: method as string, headers, body: body && JSON.stringify(body) })).status
    }, [method, body] as const)
    expect(await boards('PUT', { Name: 'Grows', RefreshSecs: 0, Vars: [], Panels: [{ Title: 'Orders', Kind: 'number', Query: 'SELECT count(*) FROM orders' }] })).toBe(200) // it never refreshes by itself
    try {
      await anything(page, 'Metrics')
      const panel = (title: string) => page.locator('section').filter({ has: page.getByRole('button', { name: `Run ${title} alone` }) })
      await expect(panel('Orders')).toContainText('3')
      const form = page.getByRole('dialog', { name: 'Add a panel to Grows' })
      await page.getByRole('button', { name: 'Add panel…' }).click()
      await form.getByLabel('Panel title').fill('People')
      await form.getByLabel('Query').fill('SELECT count(*) FROM customers')
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(panel('People')).toContainText('4')
      await expect(panel('Orders')).toContainText('3')

      await page.getByRole('button', { name: 'Add panel…' }).click() // an input comes with its default
      await form.getByLabel('Panel title').fill('Town')
      await form.getByRole('button', { name: 'Kind' }).click()
      await page.getByRole('menuitemradio', { name: 'input' }).click()
      await form.getByLabel('Variable').fill('town')
      await form.getByLabel('Default').fill('Oslo')
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByRole('textbox', { name: 'Town' })).toHaveValue('Oslo')
    } finally { await boards('DELETE') }
  })

  test('a board bound to a connection runs there, and nowhere while that connection is not open', async ({ page }) => {
    const boards = (method: string, path: string, body?: object) => page.evaluate(async ([method, path, body]) => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      return (await fetch('/api/boards' + path, { method: method as string, headers, body: body && JSON.stringify(body) })).status
    }, [method, path, body] as const)
    await connect(page, 'shop')
    const panel = { Title: 'file', Kind: 'table', Query: 'SELECT file FROM pragma_database_list' }
    expect(await boards('PUT', '/Bound', { Name: 'Bound', RefreshSecs: 0, Connection: 'masked', Vars: [], Panels: [panel] })).toBe(200)
    try {
      await anything(page, 'Metrics')
      await expect(page.getByText('connection "masked" is not open: connect to it first (this board runs there)')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeDisabled()
      await expect(page.getByRole('cell', { name: /\.db$/ })).toHaveCount(0)
      await page.getByRole('button', { name: 'Connect to masked' }).click()
      await expect(page.getByRole('cell', { name: /masked\.db$/ })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Run on connection' })).toHaveText('masked')

      await page.getByRole('button', { name: 'Run on connection' }).click() // elsewhere only when asked, and the page says so
      await page.getByRole('menuitemradio', { name: 'shop' }).click()
      await expect(page.getByRole('cell', { name: /shop\.db$/ })).toBeVisible()
      await expect(page.getByText('This board belongs to masked')).toBeVisible()
    } finally { await boards('DELETE', '/Bound') }
  })

  test('an exporter panel writes every row of its query, more than the row limit', async ({ page }) => {
    await connect(page, 'shop')
    const send = (method: string, body?: object) => page.evaluate(async ([m, b]) => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      return (await fetch('/api/boards/Files', { method: m as string, headers, body: b && JSON.stringify(b) })).status
    }, [method, body] as const)
    const Query = 'with recursive r(i) as (select 1 union all select i + 1 from r where i < 1000) select i from r'
    expect(await send('PUT', { Name: 'Files', RefreshSecs: 0, Vars: [], Panels: [{ Title: 'All of them', Kind: 'exporter', Query, format: 'csv' }] })).toBe(200)
    try {
      await anything(page, 'Metrics')
      const got = page.waitForEvent('download')
      await page.getByRole('button', { name: 'All of them', exact: true }).click()
      const file = await got
      expect(file.suggestedFilename()).not.toContain('first')
      expect(readFileSync(await file.path(), 'utf8').trim().split('\n')).toHaveLength(1001)
      await expect(page.getByText('Export saved', { exact: true })).toBeVisible()
    } finally { await send('DELETE') }
  })

  test('a board that takes longer than its refresh time is read once at a time, shows its numbers, and stops when it is closed', async ({ page }) => {
    await connect(page, 'shop')
    const send = (method: string, body?: object) => page.evaluate(async ([m, b]) => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      return (await fetch('/api/boards/Slow', { method: m as string, headers, body: b && JSON.stringify(b) })).status
    }, [method, body] as const)
    expect(await send('PUT', { Name: 'Slow', RefreshSecs: 1, Vars: [], Panels: [{ Title: 'People', Kind: 'number', Query: 'SELECT count(*) FROM customers' }] })).toBe(200)
    let on = 0, most = 0, asked = 0, stopped = 0
    page.on('requestfailed', (r) => { if (r.url().endsWith('/boards/run')) stopped++ })
    await page.route('**/boards/run', async (r) => { asked++; most = Math.max(most, ++on); await new Promise((d) => setTimeout(d, 3500)); on--; await r.continue().catch(() => {}) })
    try {
      await anything(page, 'Metrics')
      await expect(page.getByText('Reading the panels…')).toBeVisible()
      await expect(page.getByText(/^Running for \d+ s$/)).toBeVisible()
      await page.getByRole('button', { name: 'Refresh', exact: true }).click() // the same panels are on their way
      const panel = page.locator('section').filter({ has: page.getByRole('button', { name: 'Run People alone' }) })
      await expect(panel).toContainText('4')
      expect([asked, most, stopped]).toEqual([1, 1, 0])
      await expect.poll(() => asked).toBe(2) // the next tick
      await expect(panel).toContainText('4') // the last numbers stay
      await page.getByRole('button', { name: 'Close Metrics' }).click()
      await expect.poll(() => stopped).toBe(1)
    } finally { await page.unroute('**/boards/run'); await send('DELETE') }
  })

  test('a panel that writes is not saved, and one that a board has already does not hide the others', async ({ page }) => {
    await connect(page, 'shop')
    const put = (panels: object[]) => page.evaluate(async (Panels) => { // without the session, as a file written by hand
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      return (await fetch('/api/boards/Mixed', { method: 'PUT', headers, body: JSON.stringify({ Name: 'Mixed', RefreshSecs: 0, Vars: [], Panels }) })).status
    }, panels)
    const good = { Title: 'People', Kind: 'number', Query: 'SELECT count(*) FROM customers' }
    expect(await put([good])).toBe(200)
    try {
      await anything(page, 'Metrics')
      const panel = (title: string) => page.locator('section').filter({ has: page.getByRole('button', { name: `Run ${title} alone` }) })
      await expect(panel('People')).toContainText('4')
      await page.getByRole('button', { name: 'Add panel…' }).click()
      const form = page.getByRole('dialog', { name: 'Add a panel to Mixed' })
      await form.getByLabel('Panel title').fill('Bad')
      await form.getByLabel('Query').fill('DELETE FROM orders WHERE id < 0')
      await form.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText('panel "Bad" is not read-only; boards only run read-only queries')).toBeVisible()
      await expect(form.getByLabel('Query')).toHaveValue('DELETE FROM orders WHERE id < 0') // still open
      await form.getByRole('button', { name: 'Cancel' }).click()

      expect(await put([{ Title: 'Bad', Kind: 'number', Query: 'DELETE FROM orders WHERE id < 0' }, good])).toBe(200)
      await page.getByRole('button', { name: 'Refresh', exact: true }).click()
      await expect(panel('Bad')).toContainText('panels must be read-only')
      await expect(panel('People')).toContainText('4')
    } finally { await page.evaluate(() => fetch('/api/boards/Mixed', { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } })) }
  })

  test('a query and a board are published into a shared folder, and pushed only after a look at what goes', async ({ page }) => {
    await connect(page, 'shop')
    await runSQL(page, '-- the weekly count\nSELECT count(*) AS n FROM customers')
    await anything(page, 'Publish this notebook to a shared folder')
    const pub = page.getByRole('dialog', { name: 'Publish this notebook' })
    await pub.getByLabel('Name', { exact: true }).fill('weekly')
    await pub.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByText('Published weekly in team; open Shared folders to push it')).toBeVisible()

    await page.evaluate(async () => {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
      await fetch('/api/boards', { method: 'POST', headers, body: JSON.stringify({ Name: 'Customers', Query: 'SELECT city, count(*) AS n FROM customers GROUP BY city', Kind: 'bar', X: 'city', Y: 'n' }) })
    })
    await anything(page, 'Metrics')
    await page.getByRole('button', { name: 'More for this board' }).click()
    await page.getByRole('menuitem', { name: 'Publish…' }).click()
    await page.getByRole('dialog', { name: 'Publish board Customers' }).getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('button', { name: 'Board', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'team/Customers' }).click()
    await page.getByRole('button', { name: 'More for this board' }).click()
    await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeDisabled() // a shared board is read-only
    await page.keyboard.press('Escape')
    const label = page.getByText('Oslo', { exact: true })
    await expect(label).toBeVisible() // and runs
    await expect.poll(() => label.evaluate((e) => { const svg = e.closest('svg')!; return svg.getBoundingClientRect().width / svg.viewBox.baseVal.width })).toBeCloseTo(1) // the labels are not scaled down with the panel

    await anything(page, 'Shared folders: pull and push')
    const dlg = page.getByRole('dialog', { name: 'Shared folders' })
    await expect(dlg.getByText('2 published files to push')).toBeVisible()
    await dlg.getByRole('button', { name: 'Push…' }).click()
    const look = page.getByRole('dialog', { name: 'Push team?' })
    await expect(look.getByText('boards/Customers.toml').first()).toBeVisible()
    await expect(look.getByLabel('What will be committed')).toContainText('+-- the weekly count')
    await look.getByLabel('Message').fill('first share')
    await look.getByRole('button', { name: 'Commit and push' }).click()
    await expect(dlg.getByText('nothing to push')).toBeVisible()
    await dlg.getByRole('button', { name: 'Pull' }).click()
    await expect(page.getByText('team is up to date')).toBeVisible()
  })
})

test('Enter in the editor keeps the word just typed; an arrow key or Tab takes a completion', async ({ page }) => {
  await connect(page, 'shop')
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const ed = page.locator('.cm-content').last(), list = page.locator('.cm-tooltip-autocomplete')
  await ed.click()
  const text = () => ed.evaluate((e) => [...e.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'))
  await page.keyboard.type('from customers c')
  await expect(list).toBeVisible()
  await page.waitForTimeout(150) // the list takes no key in its first 75 ms
  await page.keyboard.press('Enter')
  await page.keyboard.type('cust')
  expect(await text()).toBe('from customers c\ncust')
  await expect(list).toBeVisible()
  await page.waitForTimeout(150)
  await page.keyboard.press('Tab')
  expect((await text()).trim()).toBe('from customers c\ncustomers')
  await page.keyboard.type(' ord')
  await expect(list).toBeVisible()
  await page.waitForTimeout(150)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  expect((await text()).split('\n')).toHaveLength(2)
  await page.keyboard.press('Enter')
  await page.keyboard.type('cust')
  await expect(list).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Space')
  await expect(list.locator('[aria-selected]')).toHaveCount(1)
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  expect((await text()).split('\n')[2].trim()).toBe('customers')
})

test('running a statement closes the completion list, which would lie over the result', async ({ page }) => {
  await connect(page, 'shop')
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const ed = page.locator('.cm-content').last(), list = page.locator('.cm-tooltip-autocomplete'), rows = page.getByRole('grid', { name: 'Query result' })
  await ed.click()
  await page.keyboard.insertText('select 7 as n')
  await expect(list).toBeVisible()
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(list).toHaveCount(0)
  await expect(rows.getByRole('gridcell', { name: '7', exact: true })).toBeVisible()
  await expect(ed).toBeFocused() // nothing but the run closed it
  // the list still being made when the statement runs does not open over its result
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('select 8 as n')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(rows.getByRole('gridcell', { name: '8', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(list).toHaveCount(0)
  // as in the terminal, every action closes it, and "complete" opens it
  await page.keyboard.press('Control+d'); await page.keyboard.press('Control+Space')
  await expect(list).toBeVisible()
  await page.keyboard.press('Control+d'); await page.keyboard.press('Alt+g')
  await expect(list).toHaveCount(0)
  await expect(ed).toBeFocused()
})

test.describe('structure', () => {
  test('Delete on a column works with the first click', async ({ page }) => {
    await connect(page, 'locked')
    await item(page, 'orders').click()
    await expect(page.getByRole('grid', { name: 'Table data' })).toBeVisible()
    await page.getByLabel('View', { exact: true }).click()
    await page.getByText('Structure', { exact: true }).last().click()
    await page.getByRole('button', { name: 'Delete column placed' }).click()
    await expect(page.getByRole('button', { name: 'Keep column placed' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Preview changes' })).toBeEnabled()
    await page.getByRole('button', { name: 'Discard', exact: true }).click()
  })
})

// {order: 1} in capitals names another field: an editor that holds no SQL has no formatter, by button or by key
test('beautify is for SQL editors only', async ({ page }) => {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) Object.assign(s.caps, { Editor: 'mongo', Dialect: 'mongo' }); await r.fulfill({ response: a, json: s }) })
  await connect(page, 'shop')
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const text = 'db.c.deleteMany({order: {$ne: 8}})', editor = page.locator('.cm-content').last()
  await editor.click()
  await page.keyboard.insertText(text)
  await expect(page.getByRole('button', { name: 'Split down', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Beautify|Uglify)$/ })).toHaveCount(0)
  for (const key of ['i', 'Shift+I']) {
    await page.keyboard.press('Control+d')
    await page.keyboard.press(key)
    await expect(page.getByText('beautify works on SQL editors only').first()).toBeVisible()
    await expect(editor).toHaveText(text)
  }
})
