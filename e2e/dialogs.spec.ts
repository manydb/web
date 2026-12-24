// The dialogs as they stand on the page: what is said is not covered by the button row, and at phone width nothing is cut off.
import { expect, test, type Locator, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
}
const key = async (page: Page, k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
const anything = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText(label)
  await page.getByRole('option', { name: label }).first().click()
}
// a server with accounts and processes is played: the test server is SQLite, which has neither
// refused: menus.Refused, which the server answers from the real engine
async function played(page: Page) {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) { Object.assign(s.caps, { Users: true, ProcessList: true }); delete s.refused }; await r.fulfill({ response: a, json: s }) })
  await page.route(/\/users$/, (r) => r.fulfill({ json: { supported: true, users: [{ Name: 'reporting_readonly', Host: '%', Attrs: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'], Grants: [{ Object: 'shop.customers', Privs: ['SELECT', 'INSERT', 'UPDATE'] }] }] } }))
  await page.route(/\/processes$/, (r) => r.fulfill({ json: { supported: true, processes: [{ id: '4711', user: 'reporting_readonly', db: 'warehouse', state: 'idle in transaction', elapsedMs: 1200, query: 'SELECT country, count(*) FROM orders JOIN customers ON customers.id = orders.customer_id GROUP BY country', ends: 'runs nothing: Kill ends the session and rolls its transaction back' }] } }))
  await page.route(/\/processes\/kill$/, (r) => r.fulfill({ status: 409, json: { error: 'wrong password', gate: { confirm: true, password: true } } }))
}

test('an error of the safe mode and of the process list stands above the buttons, not under them', async ({ page }) => {
  await played(page)
  await page.route(/\/safe-mode$/, (r) => r.fulfill({ status: 409, json: { error: 'password' } }))
  await connect(page)
  await key(page, 'Shift+S')
  const safe = page.getByRole('dialog', { name: 'Safe mode for shop' })
  await safe.getByRole('button', { name: /Alert Mode 1/ }).click()
  await safe.getByLabel('Database password').fill('no')
  await safe.getByRole('button', { name: 'Change', exact: true }).click()
  const above = async (said: ReturnType<Page['getByText']>, button: ReturnType<Page['getByRole']>) => { const a = (await said.boundingBox())!, b = (await button.boundingBox())!; expect(a.y + a.height).toBeLessThanOrEqual(b.y) }
  await expect(safe.getByText('Wrong password')).toBeVisible()
  await above(safe.getByText('Wrong password'), safe.getByRole('button', { name: 'Change', exact: true }))
  await page.keyboard.press('Escape')

  await anything(page, 'process list') // not its key: in a query tab, which the workspace may have restored, that key cancels the statement
  const list = page.getByRole('dialog', { name: 'Process list' })
  await list.getByRole('button', { name: 'Kill process 4711' }).click()
  const sure = page.getByRole('dialog', { name: 'Kill process 4711?' })
  await expect(sure.getByText('4711 runs nothing: Kill ends the session and rolls its transaction back')).toBeVisible()
  const sent = page.waitForRequest(/\/processes\/kill$/)
  await sure.getByRole('button', { name: 'Kill', exact: true }).click()
  expect((await sent).postDataJSON()).toMatchObject({ ID: '4711', Ends: true })
  await expect(list.getByText('wrong password')).toBeVisible()
  await above(list.getByText('wrong password'), list.getByRole('button', { name: 'Kill 4711', exact: true }))
})

test('at phone width no dialog is cut off: every field and button is on the screen', async ({ page }) => {
  await played(page)
  await connect(page)
  const open: Record<string, () => Promise<void>> = {
    'Connection details': () => anything(page, 'connection details'),
    'Search in database': () => key(page, '/'),
    'Data diff': () => anything(page, 'Data diff'),
    'Schema diff': () => anything(page, 'Schema diff'),
    'Back up database': () => key(page, 'b'),
    'Process list': () => anything(page, 'process list'),
    Users: () => key(page, 'u'),
  }
  for (const [name, go] of Object.entries(open)) {
    await page.setViewportSize({ width: 1280, height: 800 })
    await go()
    const dialog = page.getByRole('dialog', { name, exact: true })
    await expect(dialog, name).toBeVisible()
    if (name === 'Users') await dialog.getByRole('button', { name: 'Grant: reporting_readonly@%' }).click()
    if (name === 'Process list') await expect(dialog.getByText('4711')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    const out = () => dialog.evaluate((d) => {
      const bad: string[] = []
      if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways')
      for (const el of d.querySelectorAll<HTMLElement>('input, select, textarea, button')) {
        const r = el.getBoundingClientRect(), called = el.getAttribute('aria-label') ?? el.textContent ?? ''
        if (r.width && (r.left < 0 || r.right > innerWidth)) bad.push(`${called}: ${Math.round(r.left)} to ${Math.round(r.right)}`)
        if (r.width && el.matches('input:not([type=checkbox], [type=radio], [type=color]), select, textarea') && r.width < 120) bad.push(`${called}: ${Math.round(r.width)} wide`)
      }
      return bad
    })
    await expect.poll(out, name).toEqual([])
    await page.keyboard.press('Escape')
    await expect(dialog, name).toHaveCount(0)
  }
})

test('long account names wrap: every button of a user stays inside the dialog', async ({ page }) => {
  await played(page)
  const user = (Name: string, Host: string) => ({ Name, Host, Attrs: ['SELECT', 'REPLICATION SLAVE', 'CREATE TEMPORARY TABLES'], Grants: [{ Object: 'warehouse_production.customer_order_line_items', Privs: ['SELECT', 'INSERT', 'UPDATE'] }] })
  await page.route(/\/users$/, (r) => r.fulfill({ json: { supported: true, users: [user('mysql.infoschema', 'localhost'), user('reporting_readonly_analytics_eu_w', 'worker-17.internal.analytics.example.com'), user('n'.repeat(63), '%')] } }))
  await connect(page)
  await anything(page, 'User management') // not its key: a query tab the workspace restored has that key too
  const dialog = page.getByRole('dialog', { name: 'Users', exact: true })
  await expect(dialog.getByRole('button', { name: /^Drop: / })).toHaveCount(3)
  for (const width of [1440, 1280, 1024, 800]) {
    await page.setViewportSize({ width, height: 700 })
    await expect.poll(() => dialog.locator('table').evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth), String(width)).toBe(0)
  }
})

test('a diagram that is restored behind another tab is fitted when it is shown', async ({ page }) => {
  await connect(page)
  await anything(page, 'Diagram')
  const zoom = page.getByRole('button', { name: /^Zoom \d+%/ })
  await expect(zoom).toBeVisible()
  await expect(zoom).not.toHaveText('20%') // the smallest zoom: what a canvas without a size was fitted to
  const fitted = await zoom.textContent()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await expect(page.locator('.cm-content:visible')).toBeVisible()
  await page.waitForTimeout(1200) // the workspace is saved a moment after a change
  await page.reload()
  await page.getByRole('tab', { name: /Diagram/ }).click()
  await expect(zoom).toHaveText(fitted!)
})

// SQLite has no backup tool: that the engine has one is played
const withBackup = (page: Page) => page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); delete s.refused?.backup; delete s.refused?.restore; await r.fulfill({ response: a, json: s }) })

test('a restore is asked about: no number of Enters in the File field runs it', async ({ page }) => {
  const sent: { Run: boolean }[] = [] // the server's answers are played: nothing is restored
  await page.route(/\/sessions\/[^/]+\/restore$/, (r) => { const b = r.request().postDataJSON(); sent.push(b); return r.fulfill({ json: { display: 'psql -f nightly.sql shop', tool: { Name: 'psql', Path: '/bin/psql', Found: true }, gate: { confirm: false, password: false }, levelLabel: 'Silent Mode', ...(b.Run ? { job: 'j1' } : {}) } }) })
  const runs = () => sent.filter((b) => b.Run).length
  await withBackup(page)
  await connect(page)
  await anything(page, 'restore database')
  const dialog = page.getByRole('dialog', { name: 'Restore database' }), asked = page.getByRole('dialog', { name: /^Restore into .* on shop\?$/ })
  await dialog.getByLabel('File path').fill('nightly.sql')
  await page.keyboard.press('Enter')
  await expect(dialog.getByText('This will run:')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(asked.getByText('psql -f nightly.sql shop')).toBeVisible()
  await expect(asked.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await page.keyboard.press('Enter') // cancels
  await expect(asked).toHaveCount(0)
  await expect(dialog).toBeVisible()
  expect(runs()).toBe(0)
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await asked.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect.poll(runs).toBe(1)
})

test('a restore into a new database is asked about by that name, not by the open one', async ({ page }) => {
  await page.route(/\/sessions\/[^/]+\/restore$/, (r) => r.fulfill({ json: { display: 'psql -f nightly.sql', tool: { Name: 'psql', Path: '/bin/psql', Found: true }, gate: { confirm: false, password: false }, levelLabel: 'Silent Mode', create: [{ Text: 'CREATE DATABASE "fresh"' }] } }))
  await withBackup(page)
  await connect(page)
  await anything(page, 'restore database')
  const dialog = page.getByRole('dialog', { name: 'Restore database' })
  await dialog.getByLabel('File path').fill('nightly.sql')
  await dialog.getByLabel(/^Restore into a new database/).check()
  await dialog.getByLabel('New database name').fill('fresh')
  await dialog.getByRole('button', { name: 'Review command' }).click()
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Restore into the new database fresh on shop?' }).getByText('First creates database fresh:')).toBeVisible()
})

test('a change that is being sent is not closed away, and Cancel stops it', async ({ page }) => {
  // the server's answers are played: nothing here waits for a lock, and nothing is saved
  let answer: ((cancelled: boolean) => void) | undefined, stops = 0
  await page.route(/\/sessions\/[^/]+\/apply$/, async (r) => {
    const cancelled = await new Promise<boolean>((done) => { answer = done })
    return cancelled ? r.fulfill({ status: 400, json: { error: 'context canceled', partial: false, unknown: false, cancelled: true } }) : r.fulfill({ json: { ok: true } })
  })
  await page.route(/\/apply\/cancel$/, (r) => { stops++; return r.fulfill({ json: null }) })
  await connect(page)
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  await grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Value of name' }).fill('Unsent')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()

  // the preview
  await staged.getByRole('button', { name: 'Preview SQL' }).click()
  const dialog = page.getByRole('dialog', { name: 'Send 1 statement?' })
  await dialog.getByRole('button', { name: 'Send changes' }).click()
  await expect(dialog.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.mouse.click(5, 400) // beside the dialog
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Still sending: it may be waiting for a lock')).toBeVisible()
  expect(stops).toBe(0)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Cancelling…' })).toBeDisabled()
  expect(stops).toBe(1)
  answer!(true)
  await expect(dialog.getByRole('alert')).toHaveText('Cancelled: nothing was saved. Your changes are still here.')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // the bar under the grid, without a dialog
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  await expect(staged.getByText('Nothing is sent until')).toHaveCount(0)
  await expect(staged.getByRole('button', { name: 'Discard all' })).toHaveCount(0)
  await expect(staged.getByText('Still sending: it may be waiting for a lock')).toBeVisible()
  await grid.focus()
  await key(page, 'Backspace') // the key of Discard
  await expect(page.getByText('A change is still being sent.')).toBeVisible()
  await staged.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(stops).toBe(2)
  answer!(false) // it was through before the server heard of it
  await expect(page.getByText('Changes sent', { exact: true })).toBeVisible()
  await expect(staged).toHaveCount(0)
})

test('nothing throws a change away, or the tab it is in, while it is being sent', async ({ page }) => {
  let answer = () => {}
  await page.route(/\/sessions\/[^/]+\/apply$/, async (r) => { await new Promise<void>((done) => { answer = done }); await r.fulfill({ json: { ok: true } }) })
  await connect(page)
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  const table = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' }), said = page.getByText('A change is still being sent.')
  const edit = async (cell: Locator) => {
    await cell.dblclick()
    await page.getByRole('dialog').getByRole('textbox', { name: 'Value of name' }).fill('Unsent')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  }
  const refused = async (what: string, act: () => Promise<unknown>) => {
    await expect(said, what).toHaveCount(0) // of the one before
    await act()
    await expect(said, what).toBeVisible()
    await expect(page.getByRole('dialog'), what).toHaveCount(0) // and no question whether to discard it
    await page.getByRole('button', { name: 'Dismiss' }).click()
  }
  await edit(table.getByRole('gridcell', { name: 'Ann', exact: true }))
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged.getByRole('button', { name: 'Sending…' })).toBeVisible()
  await refused('sort', () => table.getByRole('columnheader', { name: /city/ }).click())
  await refused('reload', () => page.getByRole('button', { name: 'Reload', exact: true }).first().click())
  await refused('undo', () => staged.getByRole('button', { name: /^Undo change to/ }).click())
  await refused('close the tab', async () => { await table.focus(); await key(page, 'w') })
  await refused('disconnect', () => page.getByRole('button', { name: 'Disconnect', exact: true }).first().click())
  await refused('back', () => page.goBack())
  await expect(staged.getByRole('button', { name: 'Sending…' })).toBeVisible()

  // another tab goes on, and a result has the same gate
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText('select id, name from customers')
  const run = page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' })
  await run.click()
  const result = page.getByRole('grid').last()
  await expect(result.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
  answer() // of the table's change
  await expect(page.getByText('Changes sent', { exact: true })).toBeVisible()
  await edit(result.getByRole('gridcell', { name: 'Bob', exact: true }))
  const bar = page.getByRole('toolbar', { name: 'Edit the result' })
  await bar.getByRole('button', { name: /^Send changes/ }).click()
  await expect(bar.getByRole('button', { name: 'Sending…' })).toBeVisible()
  await refused('run again', () => run.click())
  await refused('undo in the result', () => bar.getByRole('button', { name: 'Undo', exact: true }).click())
  answer()
  await expect(page.getByText('Changes sent', { exact: true })).toBeVisible()
})

test('a message that is said again stays its full time from then', async ({ page }) => {
  await connect(page)
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  await page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: 'Ann', exact: true }).click()
  const said = page.getByText('Nothing to undo', { exact: true }), undo = () => key(page, 'z')
  await undo()
  await expect(said).toBeVisible()
  await said.evaluate((el) => { el.id = 'first' })
  await page.waitForTimeout(2500)
  await undo()
  await expect(page.locator('#first')).toHaveCount(0) // a new element: a screen reader reads it again
  await page.waitForTimeout(2000) // the first one's time is over
  await expect(said).toBeVisible()
  await expect(said).toHaveCount(0)
})

test('import: what the engine says of the file is in the message at the end', async ({ page }) => {
  await page.route(/\/sessions\/[^/]+\/import$/, (r) => r.fulfill({ json: { job: 'j1' } }))
  await page.route(/\/sessions\/[^/]+\/jobs\/j1\/events$/, (r) => r.fulfill({ status: 500, json: { error: 'no stream' } }))
  await page.route(/\/sessions\/[^/]+\/jobs\/j1$/, (r) => r.fulfill({ json: { done: true, error: '', rows: 3, batches: 1, total: 0, checked: 0, hits: [], lines: ['0 in column id is kept as 0'] } }))
  await connect(page)
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Import/ }).click()
  const dlg = page.getByRole('dialog', { name: 'Import into customers' })
  await dlg.getByLabel('File', { exact: true }).setInputFiles({ name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('id,name\n0,Zoe\n') })
  await dlg.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(page.getByText('Processed 3 rows. 0 in column id is kept as 0', { exact: true })).toBeVisible()
})

test('a failed job opens its whole message with all of the output, not only the end of it', async ({ page }) => {
  const lines = Array.from({ length: 200 }, (_, i) => `psql: line ${i + 1}`), err = 'exit status 1 (what it restored before that stays in the database)'
  await page.route(/\/sessions\/[^/]+\/jobs$/, (r) => r.fulfill({ json: { lost: '', jobs: [{ id: 'j1', kind: 'restore', title: 'Restore nightly.sql', done: true, err, progress: -1, file: '', created: '2026-12-24T10:00:00Z', lines: lines.slice(-20) }] } }))
  await page.route(/\/sessions\/[^/]+\/jobs\/j1$/, (r) => r.fulfill({ json: { done: true, error: err, rows: 0, batches: 0, total: 0, checked: 0, hits: [], lines } }))
  await connect(page)
  await page.getByRole('button', { name: /^Jobs/ }).last().click()
  const drawer = page.getByRole('region', { name: 'Jobs', exact: true })
  await expect(drawer.getByText('psql: line 200')).toBeVisible()
  await expect(drawer.getByText('psql: line 1', { exact: true })).toHaveCount(0)
  await drawer.getByRole('button', { name: 'Show message' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restore nightly.sql' })
  await expect(dialog.getByText(err)).toBeVisible()
  await expect(dialog.getByRole('region', { name: 'Output' })).toHaveText(lines.join('\n'))
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
