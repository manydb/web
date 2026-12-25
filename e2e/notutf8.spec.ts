import { expect, test, type Page } from '@playwright/test'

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

// SQLite keeps any bytes in a text, and JSON does not: a copy of a row, a pasted one and an edit of another cell leave them as they are (engine#1128).
test('a text that is not UTF-8 keeps its bytes', async ({ page }) => {
  await page.addInitScript(() => { // nothing reaches the clipboard of this machine
    let text = ''
    navigator.clipboard.writeText = async (t) => { text = t }
    navigator.clipboard.readText = async () => text
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table if not exists odd (id integer primary key, n text, bad text, looks text, e text, z text);
    insert or replace into odd values (1, 'a', cast(x'61ff62' as text), '\\x00ff', '', null)`)
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await page.reload() // the sidebar reads the tables again
  await item(page, 'odd').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  const staged = page.getByRole('region', { name: 'Staged changes' }), dlg = page.getByRole('dialog')
  const act = (action: string) => page.evaluate((a) => { window.dispatchEvent(new CustomEvent('manydb:action', { detail: { action: a }, cancelable: true })) }, action)
  const type = async (r: number, c: number, v: string) => { await cell(r, c).dblclick(); await dlg.getByLabel(/^Value of /).fill(v); await dlg.getByRole('button', { name: 'Save', exact: true }).click() }
  const send = async () => { await staged.getByRole('button', { name: 'Send changes' }).click(); await expect(staged).toBeHidden() }
  await expect(cell(1, 2)).toHaveText('\\x61ff62')

  await cell(1, 1).click()
  await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
  await expect(cell(2, 2)).toHaveText('\\x61ff62')
  await send()

  await type(1, 1, 'edited')
  await send()

  await cell(1, 1).click()
  await act('copy_rows')
  await expect(page.getByText('Copied 1 row')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1\tedited\t\\x61ff62\t\\x00ff\t\tNULL")
  await act('paste_rows')
  await expect(cell(2, 1)).toHaveText('edited') // the pasted row is there: the one that stood in its place shows the same text
  await expect(cell(2, 2)).toHaveText('\\x61ff62')
  await type(2, 0, '3')
  await send()

  // the bytes are edited as hex digits, and stay a text
  await cell(3, 2).dblclick()
  await expect(dlg.getByLabel('Value of bad')).toHaveValue('a\ufffdb')
  await expect(dlg.getByLabel('Value of bad')).not.toBeEditable()
  await dlg.getByRole('button', { name: 'Hex', exact: true }).click()
  await dlg.getByLabel('Value of bad').fill('61 fe 62')
  await dlg.getByRole('button', { name: 'Save', exact: true }).click()
  await send()

  await runSQL(page, 'select id, n, typeof(bad), hex(bad), hex(looks), typeof(e), typeof(z), bad from odd order by id')
  const result = page.getByRole('grid', { name: 'Query result' }).last(), at = (r: number, c: number) => result.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  for (const [i, row] of [['1', 'edited', 'text', '61FF62', '5C7830306666', 'text', 'null', '\\x61ff62'], ['2', 'a', 'text', '61FF62', '5C7830306666', 'text', 'null', '\\x61ff62'], ['3', 'edited', 'text', '61FE62', '5C7830306666', 'text', 'null', '\\x61fe62']].entries()) {
    for (const [c, v] of row.entries()) await expect(at(i + 1, c)).toHaveText(v)
  }
  // a query result is copied like a table
  await runSQL(page, 'select * from odd order by id')
  await expect(at(1, 2)).toHaveText('\\x61ff62')
  await at(1, 2).click()
  await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
  await page.getByRole('button', { name: /^Send/ }).and(page.locator(':visible')).first().click()
  await expect(page.getByText(/^Changes sent/)).toBeVisible()
  await runSQL(page, 'select hex(bad), typeof(bad) from odd where id = 4')
  await expect(at(1, 0)).toHaveText('61FF62')
  await runSQL(page, 'drop table odd')
  await expect(page.getByRole('tab', { name: 'ok 1 drop table odd' })).toBeVisible()
})

// The filter has what the page shows of the cell, and the server finds the text of those bytes by it (engine#1144).
test('a text that is not UTF-8 is filtered by and followed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, `create table odd_to (k text primary key, n text); create table odd_from (id integer primary key, k text references odd_to (k));
    insert into odd_to values (cast(x'61ff62' as text), 'bytes'), ('a', 'plain'); insert into odd_from values (1, cast(x'61ff62' as text)), (2, 'a')`)
  await expect(page.getByRole('tab', { name: /^ok 4 insert/ })).toBeVisible()
  await page.reload() // the sidebar reads the tables again
  await item(page, 'odd_from').click()
  const rows = page.getByRole('grid', { name: 'Table data' }).locator('[role=row]:visible'), cell = (r: number, c: number) => rows.nth(r).locator(`[data-c="${c}"]`)
  const act = (action: string) => page.evaluate((a) => { window.dispatchEvent(new CustomEvent('manydb:action', { detail: { action: a }, cancelable: true })) }, action)
  await expect(rows).toHaveCount(3) // the header is one
  await cell(1, 1).click()
  await act('quick_filter')
  await expect(page.getByLabel('Filter value')).toHaveValue('\\x61ff62')
  await expect(rows).toHaveCount(2)
  await expect(cell(1, 0)).toHaveText('1')
  await cell(1, 1).click()
  await act('follow_fk')
  await expect(cell(1, 1)).toHaveText('bytes')
  await expect(rows).toHaveCount(2)
  await runSQL(page, 'drop table odd_from; drop table odd_to')
  await expect(page.getByRole('tab', { name: 'ok 2 drop table odd_to' })).toBeVisible()
})

// A BLOB column of SQLite can hold a text that reads like binary data, and a TEXT column binary data: a pasted row has the same (engine#1148).
test('a text that reads like binary data stays one in a copied and a pasted row', async ({ page }) => {
  await page.addInitScript(() => {
    let text = ''
    navigator.clipboard.writeText = async (t) => { text = t }
    navigator.clipboard.readText = async () => text
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(item(page, 'customers')).toBeVisible()
  await runSQL(page, "create table if not exists looks (id integer primary key, b blob, s text); insert or replace into looks values (1, '\\x00ff', x'00ff')")
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await page.reload()
  await item(page, 'looks').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = (r: number, c: number) => grid.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  const staged = page.getByRole('region', { name: 'Staged changes' }), dlg = page.getByRole('dialog')
  const act = (action: string) => page.evaluate((a) => { window.dispatchEvent(new CustomEvent('manydb:action', { detail: { action: a }, cancelable: true })) }, action)
  const send = async () => { await staged.getByRole('button', { name: 'Send changes' }).click(); await expect(staged).toBeHidden() }
  const pasteAs = async (id: string) => {
    await cell(1, 1).click()
    await act('paste_rows')
    await expect(cell(2, 0)).toHaveText('1') // the pasted row is there: the one that stood in its place shows the same b
    await cell(2, 0).dblclick(); await dlg.getByLabel(/^Value of /).fill(id); await dlg.getByRole('button', { name: 'Save', exact: true }).click()
    await send()
  }

  await cell(1, 1).click()
  await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
  await expect(cell(2, 1)).toHaveText('\\x00ff')
  await send()
  await cell(1, 1).click()
  await act('copy_rows')
  await expect(page.getByText('Copied 1 row')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('1\t\\\\x00ff\t\\x00ff')
  await pasteAs('3')
  await page.reload() // the page knows nothing of the copy any more, as another program: the BLOB column says which one it was
  await expect(cell(1, 1)).toHaveText('\\x00ff')
  await page.evaluate(() => navigator.clipboard.writeText('1\t\\\\x00ff\tx'))
  await pasteAs('4')

  await runSQL(page, 'select id, typeof(b), hex(b), typeof(s), hex(s) from looks order by id')
  const result = page.getByRole('grid', { name: 'Query result' }).last(), at = (r: number, c: number) => result.locator('[role=row]').nth(r).locator(`[data-c="${c}"]`)
  for (const [i, row] of [['1', 'text', '5C7830306666', 'blob', '00FF'], ['2', 'text', '5C7830306666', 'blob', '00FF'], ['3', 'text', '5C7830306666', 'blob', '00FF'], ['4', 'text', '5C7830306666', 'text', '78']].entries()) {
    for (const [c, v] of row.entries()) await expect(at(i + 1, c)).toHaveText(v)
  }
  await runSQL(page, 'drop table looks')
  await expect(page.getByRole('tab', { name: 'ok 1 drop table looks' })).toBeVisible()
})
