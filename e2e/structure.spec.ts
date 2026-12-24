import { expect, test, type Page } from '@playwright/test'

// The structure view of a table that changes: from elsewhere, and by its own rename.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).and(page.locator(':visible'))
async function runSQL(page: Page, sql: string) {
  await button(page, 'New query').first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
  await expect(page.getByRole('tablist', { name: 'Results' }).last().getByRole('tab').first()).toBeVisible()
}

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

// Preview changes alone does not tell: it is off as well while the page asks what becomes of a draft
async function noDraft(page: Page) {
  await expect(page.getByText('Edit a cell to start a change.')).toBeVisible()
  await expect(button(page, 'Preview changes')).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
}

test('Reload reads the columns again and asks before it drops a draft; a rename takes the tab along', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop, the last by name
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, 'CREATE TABLE moving (id INTEGER PRIMARY KEY, a TEXT)')
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'moving').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  await expect(page.getByLabel('Column 2 name')).toHaveValue('a')

  await runSQL(page, 'ALTER TABLE moving ADD COLUMN b TEXT')
  await page.getByRole('tab', { name: /^moving/ }).click()
  await page.getByLabel('Column 2 name').fill('draft')
  await page.evaluate(async () => { // somebody else, in a session of their own
    const call = (m: string, path: string, body?: unknown) => fetch('/api/sessions' + path, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }, body: JSON.stringify(body) })
    const { id } = await (await call('POST', '', { Name: 'shop' })).json()
    const r = await call('POST', `/${id}/exec`, { text: 'ALTER TABLE moving ADD COLUMN c TEXT', confirmed: true })
    if (!r.ok) throw new Error(await r.text())
    await call('DELETE', '/' + id)
  })
  await button(page, 'Preview changes').click()
  await expect(page.getByRole('alert').filter({ hasText: 'column c is new' })).toBeVisible()
  await button(page, 'Reload').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('Column 2 name')).toHaveValue('a')
  await expect(page.getByLabel('Column 3 name')).toHaveValue('b')
  await expect(page.getByLabel('Column 4 name')).toHaveValue('c')
  await expect(page.getByRole('alert')).toHaveCount(0) // it said to press Reload

  await page.getByLabel('Table name').fill('moved')
  await button(page, 'Preview changes').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByRole('tab', { name: /^moved/ })).toBeVisible()
  await expect(item(page, 'moved')).toBeVisible()
  await expect(page.getByLabel('Column 3 name')).toHaveValue('b')
  await noDraft(page)
})

test('Reload drops a draft at once: without indexes and keys to read, and when the server does not answer', async ({ page }) => {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { // as Vertica: neither indexes nor foreign keys
    if (r.request().method() === 'DELETE') return r.continue()
    const response = await r.fetch(), json = await response.json()
    if (json.caps) Object.assign(json.caps, { Indexes: false, ForeignKeys: false, Triggers: false })
    await r.fulfill({ response, json })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await item(page, 'customers').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  const name = page.getByLabel('Column 2 name')
  for (const down of [false, true]) {
    await name.fill('draft')
    if (down) await page.route('**/object/**', (r) => r.fulfill({ status: 500, json: { error: 'connection reset' } }))
    await button(page, 'Reload').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click()
    await expect(name).toHaveValue('name')
    await expect(button(page, 'Preview changes')).toBeDisabled()
  }
})

test('The structure editor by keyboard: the focus stays with what was pressed, moved or added', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await button(page, 'New query').first().click()
  await expect(page.locator('.cm-content').last()).toBeFocused() // typing goes into the new tab
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New view…' }).press('Enter')
  await expect(page.locator('.cm-content').last()).toBeFocused()

  await button(page, 'Open anything').first().click() // the search field says which result Enter would take
  await page.keyboard.type('customers')
  await expect(page.getByRole('combobox', { name: 'Search', exact: true })).toHaveAttribute('aria-activedescendant', (await page.getByRole('option', { name: 'customers' }).first().getAttribute('id'))!)
  await page.keyboard.press('Escape')

  // the columns are there before the indexes: a row added in between would be lost, so the editor waits
  await page.route('**/object/indexes?*', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue() })
  await item(page, 'customers').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open structure' }).press('Enter')
  await button(page, 'Add column').click()
  await page.keyboard.type('early')
  await expect(page.getByText('This table has no foreign keys.')).toBeVisible()
  await expect(page.getByLabel(/^Column \d+ name$/).last()).toHaveValue('early')
  await button(page, 'Discard').press('Enter')
  await button(page, 'Add column').press('Enter')
  await page.keyboard.type('note')
  const added = page.getByLabel(/^Column \d+ name$/).last()
  await expect(added).toHaveValue('note')
  await expect(added).toBeFocused()
  await page.getByRole('button', { name: 'Delete column note' }).press('Enter') // the row goes, the focus does not go with it
  await expect(button(page, 'Add column')).toBeFocused()
  await page.getByRole('button', { name: /^Delete column / }).last().press('Enter')
  await expect(page.getByRole('button', { name: /^Keep column / })).toBeFocused()
  await button(page, 'Preview changes').press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Preview changes')).toBeFocused()
})

test('The prefix keys act on the structure draft while it shows, not on the rows staged behind it', async ({ page }) => {
  const press = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await item(page, 'customers').click()
  await expect(page.getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add row' }).first().click() // staged in the data view
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  await expect(page.getByLabel('Column 2 name')).toHaveValue('name')
  await press('s')
  await expect(page.getByText('No structure changes').first()).toBeVisible()
  for (const key of ['P', 's']) {
    await page.getByLabel('Column 2 name').fill('full_name')
    await press(key)
    await expect(page.getByRole('dialog')).toContainText('RENAME COLUMN')
    await expect(page.getByRole('dialog')).not.toContainText('INSERT')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await press('Backspace')
  await expect(page.getByLabel('Column 2 name')).toHaveValue('name')
  await press('z')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Data' }).click()
  await expect(page.getByRole('button', { name: 'Undo change to new row' })).toBeVisible() // the staged row is still there
})

test('a new table starts with a type of the engine, although the list of types arrives after the dialog', async ({ page }) => {
  await page.route('**/datatypes', async (r) => { await new Promise((ok) => setTimeout(ok, 500)); await r.continue() })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop
  await expect(item(page, 'customers')).toBeVisible()
  await item(page, 'customers').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New table…' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('fresh')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Column 1 type')).toHaveValue('INTEGER')
  await page.getByLabel('Column 1 name').fill('key')
  await page.getByRole('dialog').getByRole('button', { name: 'Add column' }).click()
  await expect(page.getByLabel('Column 1 name')).toHaveValue('key')
  await expect(page.getByLabel('Column 2 type')).toHaveValue('INTEGER')
})

test('A structure change that was saved in part leaves a note on the page until Reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await item(page, 'customers').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  const second = page.getByLabel('Column 2 name'), was = await second.inputValue()
  await second.fill('draft')
  await page.route('**/apply', (r) => r.fulfill({ status: 400, json: { error: 'statement 2 (ALTER TABLE x): no', partial: true, unknown: false } }))
  await button(page, 'Preview changes').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('A part of the changes may have been saved')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(second).toHaveValue(was) // the table as it is now
  await expect(page.getByRole('alert')).toContainText('Only a part of your last change may have been saved.')
  await expect(page.getByRole('alert')).toContainText('statement 2 (ALTER TABLE x): no')
  await button(page, 'Reload').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a structure change, a bulk update and an import ask about unsent row edits first', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, "CREATE TABLE asked (id INTEGER PRIMARY KEY, name TEXT, city TEXT); INSERT INTO asked VALUES (1, 'one', 'Oslo'), (2, 'two', 'Oslo')")
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'asked').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' }), ask = page.getByRole('dialog').filter({ hasText: 'Discard pending changes?' })
  const shows = (name: string) => expect(grid.getByRole('gridcell', { name, exact: true }).first()).toBeVisible()
  const view = async (name: string) => { await page.getByRole('button', { name: 'View', exact: true }).click(); await page.getByRole('menuitemradio', { name }).click() }
  const edit = async (from: string, to: string) => {
    await grid.getByRole('gridcell', { name: from, exact: true }).first().dblclick()
    await page.getByRole('textbox', { name: /^Value of / }).fill(to)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(staged).toContainText(to)
  }
  // Cancel sends nothing and keeps the edit; Discard drops it and goes on
  const both = async (send: () => Promise<void>, sent: string) => {
    let calls = 0
    const count = (r: { url: () => string; method: () => string }) => { if (r.method() === 'POST' && /\/(apply|import)$/.test(r.url())) calls++ }
    page.on('request', count)
    await send()
    await ask.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(ask).toHaveCount(0)
    expect(calls).toBe(0)
    await send()
    await ask.getByRole('button', { name: 'Discard', exact: true }).click()
    await expect(page.getByText(sent, { exact: true })).toBeVisible()
    page.off('request', count)
  }
  const sendPlan = () => page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()

  await shows('one')
  await edit('one', 'edit1')
  await view('Structure')
  await page.getByLabel('Column 2 name').fill('title')
  await button(page, 'Preview changes').click()
  await both(sendPlan, 'Change applied')
  await view('Data')
  await expect(grid.getByRole('columnheader', { name: /title/ })).toBeVisible()
  await expect(staged).toHaveCount(0)

  await grid.getByRole('gridcell', { name: 'Oslo', exact: true }).first().click()
  await page.keyboard.press('Control+d'); await page.keyboard.press('x') // the filter on this cell
  await edit('one', 'edit2')
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Bulk update/ }).click()
  const bulk = page.getByRole('dialog', { name: 'Bulk update asked' })
  await bulk.getByLabel('Value 1').fill('bulk')
  await bulk.getByRole('button', { name: /Preview/ }).click()
  await both(sendPlan, 'Change applied')
  await expect(staged).toHaveCount(0)
  await shows('bulk')

  await edit('bulk', 'edit3')
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Import/ }).click()
  const load = page.getByRole('dialog', { name: 'Import into asked' }), start = async () => { await load.getByRole('button', { name: 'Import', exact: true }).click() }
  await load.getByLabel('File', { exact: true }).setInputFiles({ name: 'in.csv', mimeType: 'text/csv', buffer: Buffer.from('id,title,city\n3,three,Oslo\n') })
  await both(start, 'Processed 1 row')
  await expect(staged).toHaveCount(0)
  await shows('three')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()

  await edit('three', 'edit4') // the same for a file that is dropped on the table
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['id,title,city\n4,four,Oslo\n'], 'in.csv'))
    document.querySelector('[role=grid]')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  })
  await both(start, 'Processed 1 row')
  await expect(staged).toHaveCount(0)
  await shows('four')

  await edit('four', 'edit5') // a column that goes in a query tab: its value is dropped and named, at the next reload
  await runSQL(page, 'ALTER TABLE asked RENAME COLUMN title TO label')
  await page.getByRole('tab', { name: /^asked/ }).click()
  await page.keyboard.press('Control+d'); await page.keyboard.press('r')
  await expect(page.getByText('pending values of title were dropped', { exact: false })).toBeVisible()
  await expect(staged).toHaveCount(0)

  for (const [op, name, sent] of [['Truncate', 'four', 'Changes sent'], ['Delete', 'one', 'Changes sent. The tab of asked2 is closed.']]) { // these take the rows
    if (op === 'Delete') {
      await runSQL(page, "CREATE TABLE asked2 (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO asked2 VALUES (1, 'one')")
      await page.getByRole('button', { name: 'Refresh the list' }).click()
      await item(page, 'asked2').click()
    }
    const table = op === 'Delete' ? 'asked2' : 'asked'
    await edit(name, 'edit6')
    await both(async () => {
      if (await page.getByRole('dialog').count() === 0) {
        await item(page, table).click({ button: 'right' })
        await page.getByRole('menuitem', { name: new RegExp(`^${op}`) }).click()
        await page.getByRole('dialog').getByRole('textbox').fill(table)
        await page.keyboard.press('Enter')
      }
      await sendPlan()
    }, sent)
  }
  await expect(page.getByRole('tab', { name: /^asked2/ })).toHaveCount(0)
})

test('Discard loses nothing when the action is then declined or refused', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click() // locked: safe mode asks before a write
  await expect(item(page, 'customers')).toBeVisible()
  const dialog = page.getByRole('dialog'), ask = dialog.filter({ hasText: 'Discard pending changes' }), staged = page.getByRole('region', { name: 'Staged changes' })
  const run = async (sql: string) => {
    await button(page, 'New query').first().click()
    await page.locator('.cm-content').last().click()
    await page.keyboard.insertText(sql)
    await again()
  }
  const again = () => page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
  await run("CREATE TABLE kept (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO kept VALUES (1, 'one'), (2, 'two')")
  await dialog.getByRole('button', { name: /^(Run|Send)/ }).first().click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'kept').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), view = async (name: string) => { await page.getByRole('button', { name: 'View', exact: true }).click(); await page.getByRole('menuitemradio', { name }).click() }
  await grid.getByRole('gridcell', { name: 'one', exact: true }).dblclick()
  await page.getByRole('textbox', { name: 'Value of name' }).fill('mine')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(staged).toContainText('mine')

  // an import: Discard, then the safe mode question is not answered
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Import/ }).click()
  const load = page.getByRole('dialog', { name: 'Import into kept' })
  await load.getByLabel('File', { exact: true }).setInputFiles({ name: 'in.csv', mimeType: 'text/csv', buffer: Buffer.from('id,name\n3,three\n') })
  await load.getByRole('button', { name: 'Import', exact: true }).click()
  await ask.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(load).toContainText('Safe mode')
  await load.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(staged).toContainText('mine')

  // a structure change that the server refuses; Send again does not ask again, and now the edits go
  await view('Structure')
  await page.getByLabel('Column 2 name').fill('title')
  await button(page, 'Preview changes').click()
  await page.route('**/apply', (r) => r.fulfill({ status: 400, json: { error: 'the server says no' } }), { times: 1 })
  await dialog.getByRole('button', { name: 'Send changes' }).click()
  await ask.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('the server says no')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await view('Data')
  if (await ask.count()) throw new Error('asked about the rows')
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click() // the structure draft
  await expect(staged).toContainText('mine')
  await view('Structure')
  await page.getByLabel('Column 2 name').fill('title')
  await button(page, 'Preview changes').click()
  await page.route('**/apply', (r) => r.fulfill({ status: 409, json: { error: 'wrong password' } }), { times: 1 })
  await dialog.getByRole('button', { name: 'Send changes' }).click()
  await ask.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('wrong password')
  await dialog.getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByText('Change applied', { exact: true })).toBeVisible()
  await view('Data')
  await expect(grid.getByRole('gridcell', { name: 'one', exact: true })).toBeVisible()
  await expect(staged).toHaveCount(0)

  // running again over an edited result
  await run('select * from kept -- again')
  const result = page.getByRole('grid', { name: 'Query result' }).last()
  await result.getByRole('gridcell', { name: 'one', exact: true }).dblclick()
  await page.getByRole('textbox', { name: 'Value of title' }).fill('edited')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText("update kept set title = 'x' where id = 9; select * from kept")
  await again()
  await ask.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(dialog).toContainText('update kept')
  await page.keyboard.press('Escape')
  await expect(result.getByRole('gridcell', { name: 'edited', exact: true })).toBeVisible()
  await again()
  await ask.getByRole('button', { name: 'Discard', exact: true }).click()
  await dialog.getByRole('button', { name: /^(Run|Send)/ }).first().click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: 'edited', exact: true })).toHaveCount(0)
})

test('an unsent draft stays when a statement changes the table: it is carried over, or discarded on request', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, 'CREATE TABLE drafted (id INTEGER PRIMARY KEY, a TEXT, b TEXT)')
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'drafted').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  await page.getByLabel('Column 2 name').fill('a2')
  await page.getByLabel('Column 3 type').fill('INTEGER')
  await button(page, 'Add column').click()
  await page.getByLabel('Column 4 name').fill('draftcol')

  const front = () => page.getByRole('tab', { name: /^drafted/ }).click(), said = page.getByRole('alert').filter({ hasText: 'The table was changed meanwhile' })
  await runSQL(page, 'CREATE TABLE unrelated (x INTEGER)') // another table: nothing to say
  await front()
  await expect(page.getByLabel('Column 4 name')).toHaveValue('draftcol')
  await expect(said).toHaveCount(0)
  await runSQL(page, 'ALTER TABLE drafted ADD COLUMN zz INTEGER; ALTER TABLE drafted DROP COLUMN b')
  await front()
  await expect(said).toContainText('column zz is new, column b is gone')
  await expect(page.getByLabel('Column 2 name')).toHaveValue('a2')
  await expect(page.getByLabel('Column 4 name')).toHaveValue('draftcol')
  await expect(button(page, 'Preview changes')).toBeDisabled()
  await button(page, 'Carry my changes over').click()
  await expect(said).toHaveCount(0)
  await expect(page.getByRole('alert').filter({ hasText: 'Not carried over' })).toContainText('column b')
  const names = () => page.getByLabel(/^Column \d+ name$/).evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))
  expect(await names()).toEqual(['id', 'a2', 'draftcol', 'zz'])
  // the keys act on the row that had the focus last, wherever it stands now
  await page.keyboard.press('Control+d'); await page.keyboard.press('Delete')
  await expect(page.getByLabel(/^Column \d+ name$/)).toHaveCount(3)
  expect(await names()).toEqual(['id', 'a2', 'zz'])
  await page.keyboard.press('Control+d'); await page.keyboard.press('i')
  await page.getByLabel('Column 4 name').fill('draftcol')

  // and it can be sent
  await button(page, 'Preview changes').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByText('Change applied', { exact: true })).toBeVisible()
  await expect.poll(async () => (await names()).sort()).toEqual(['a2', 'draftcol', 'id', 'zz'])
  await expect(button(page, 'Preview changes')).toBeDisabled()

  // Discard takes the table as it is now
  await page.getByLabel('Column 1 name').fill('id2')
  await runSQL(page, 'ALTER TABLE drafted DROP COLUMN zz')
  await front()
  await button(page, 'Discard my changes').click()
  await expect(said).toHaveCount(0)
  await expect.poll(async () => (await names()).sort()).toEqual(['a2', 'draftcol', 'id'])
  await runSQL(page, 'DROP TABLE drafted; DROP TABLE unrelated')
})

test('nothing is left of a draft that was sent, whatever it changed, and one that was refused stays without a question', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, 'CREATE TABLE sent_a (id INTEGER PRIMARY KEY, a TEXT, b TEXT)')
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'sent_a').click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Structure' }).click()
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const names = () => page.getByLabel(/^Column \d+ name$/).evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))
  const send = async () => {
    await button(page, 'Preview changes').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  const add = async (n: number, name: string) => { await button(page, 'Add column').click(); await field(`Column ${n} name`).fill(name) }
  await expect(field('Column 3 name')).toHaveValue('b')

  const changes: [string, () => Promise<unknown>, string[]][] = [
    ['rename a column', () => field('Column 2 name').fill('a2'), ['id', 'a2', 'b']],
    ['another type', () => field('Column 3 type').fill('INTEGER'), ['id', 'a2', 'b']],
    ['add a column', () => add(4, 'c'), ['id', 'a2', 'b', 'c']],
    ['drop a column', () => button(page, 'Delete column b').click(), ['id', 'a2', 'c']],
    ['another key', () => field('Column 2 is part of the primary key').check(), ['id', 'a2', 'c']],
    ['add an index', async () => { await button(page, 'Add index').click(); await field('Index 1 name').fill('sent_i'); await field('Index 1 columns').fill('c') }, ['id', 'a2', 'c']],
    ['drop the index', () => button(page, 'Delete index sent_i').click(), ['id', 'a2', 'c']],
    ['rename the table', () => field('Table name').fill('sent_b'), ['id', 'a2', 'c']],
    ['several at once', async () => { await field('Table name').fill('sent_c'); await add(4, 'd'); await field('Column 3 name').fill('c2') }, ['id', 'a2', 'c2', 'd']],
    ['rename it back', () => field('Table name').fill('sent_a'), ['id', 'a2', 'c2', 'd']],
  ]
  for (const [what, change, now] of changes) await test.step(what, async () => {
    await change()
    await send()
    await expect.poll(names).toEqual(now)
    await noDraft(page)
    await page.waitForTimeout(300) // what is read again after it does not bring a question either
    await noDraft(page)
  })

  await add(5, 'kept')
  await page.route('**/apply', (r) => r.fulfill({ status: 400, json: { error: 'the server says no', partial: false, unknown: false } }), { times: 1 })
  await button(page, 'Preview changes').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('the server says no')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(field('Column 5 name')).toHaveValue('kept')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await button(page, 'Discard').click()
  await noDraft(page)
  await runSQL(page, 'DROP TABLE sent_a')
})
