import { expect, test, type Page } from '@playwright/test'

// What the page does when something ends or fails under it.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

test('a login that ends is asked for over the page, which keeps its unsent changes; reloading a table link opens it once', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click() // locked: its tables do not change
  await expect(item(page, 'customers')).toBeVisible()
  const workspace = page.url()

  const filter = encodeURIComponent(JSON.stringify({ Filters: [{ Column: 'name', Op: '=', Value: 'Bob' }] }))
  await page.goto(`${workspace}/t/-/customers?filter=${filter}`)
  const tabs = page.getByRole('tab', { name: /^customers/ })
  await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
  const n = await tabs.count()
  await page.reload()
  await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
  await expect(tabs).toHaveCount(n)

  await page.getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()
  const edit = page.getByRole('dialog', { name: 'Edit name' })
  await edit.getByRole('textbox', { name: 'Value of name' }).fill('Bobby')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()

  // the test server has no password, so the ended login is played here, for the requests of the click only: what the page asks for by
  // itself every few seconds could find the login ended first, and the sign-in covers the table to click
  let out = true
  await page.route('**/api/**', (r) => {
    if (r.request().url().endsWith('/login')) { out = false; return r.fulfill({ json: { ok: true } }) }
    return out && r.request().url().includes('orders') ? r.fulfill({ status: 401, json: { error: 'unauthorized', login: true } }) : r.continue()
  })
  const signIn = page.getByRole('heading', { name: 'Sign in again' })
  await item(page, 'orders').click()
  await expect(signIn).toBeVisible()
  await page.locator('input[type=password]').and(page.locator(':visible')).fill('anything')
  await page.keyboard.press('Enter')
  await expect(signIn).toHaveCount(0)
  await tabs.last().click()
  await expect(page.getByRole('gridcell', { name: 'Bobby', exact: true })).toBeVisible()
})

test('a change of the connection list that fails says so', async ({ page }) => {
  await page.goto('/')
  await page.route('**/api/connections', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: { error: 'disk full' } }) : r.continue()))
  await page.getByRole('button', { name: 'More actions for shop' }).click()
  await page.getByRole('menuitem', { name: /^Delete/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The change was not saved: disk full')
  await expect(page.getByText('4 connections')).toBeVisible()
})

test('a link and restored tabs name their database: on another one they ask or stay closed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await expect(item(page, 'customers')).toBeVisible()
  const workspace = page.url(), tabs = page.getByRole('tab', { name: /^customers/ })

  // the link is to a table of another database, which has one of the same name
  await page.goto(`${workspace}/t/-/customers?db=elsewhere`)
  await expect(page.getByRole('dialog', { name: 'Switch to elsewhere?' })).toContainText('The link is to customers on elsewhere.')
  await page.getByRole('button', { name: /^Stay on/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tabs).toHaveCount(0)

  // the browser's Back takes an open question down with the workspace that asked it
  await page.goto('/')
  await page.goto(workspace)
  await item(page, 'customers').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /^Delete/ }).click()
  const ask = page.getByRole('dialog', { name: /^Delete customers\?/ })
  await expect(ask).toContainText('On locked')
  await ask.getByRole('button', { name: 'Cancel' }).click()

  await item(page, 'customers').click()
  await expect(tabs).toHaveCount(1)
  await page.reload()
  await expect(tabs).toHaveCount(1) // on the same database it comes back
  // the session moved to another database while the page was away
  await page.route(`**/api/sessions/${workspace.split('/s/')[1]}`, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), database: 'elsewhere' } }) })
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Query/ }).last()).toBeVisible() // the SQL is kept
  await expect(tabs).toHaveCount(0)
})

test('typed DDL shows in the sidebar, and the safe mode question names the place', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await expect(item(page, 'customers')).toBeVisible()
  const run = async (text: string) => {
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    await page.locator('.cm-content').locator('visible=true').fill(text)
    await page.getByRole('button', { name: 'Run', exact: true }).locator('visible=true').first().click()
    const ask = page.getByRole('dialog', { name: 'Run these statements?' })
    await expect(ask).toContainText('On locked')
    await ask.getByRole('button', { name: 'Run', exact: true }).click()
  }
  await run('create table made_here (id integer)')
  await expect(item(page, 'made_here')).toBeVisible()
  await run('drop table made_here')
  await expect(item(page, 'made_here')).toHaveCount(0)
})

test('a workspace whose database cannot be opened again is reported, not opened on another one', async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await expect(item(page, 'customers')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('manydb-last', JSON.stringify({ locked: 'gone' })))
  const second = await context.newPage() // the first visit of a new browser tab reopens the last workspaces
  await second.goto(new URL('/', page.url()).href)
  await expect(second.getByText('Could not reopen locked')).toBeVisible()
  await expect(second.getByText(/it was on gone/)).toBeAttached() // under Details
  await expect(second).toHaveURL(/\/$/)
})

test('a server that stops, and a session it no longer has, are said; the way back keeps the tabs and the unsent change', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await item(page, 'customers').click()
  await page.getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()
  const edit = page.getByRole('dialog', { name: 'Edit name' })
  await edit.getByRole('textbox', { name: 'Value of name' }).fill('Bobby')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()

  await page.route('**/api/**', (r) => r.abort('connectionrefused'))
  await expect(page.getByText('server stopped')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('The manydb server does not answer')).toBeVisible()
  await page.unroute('**/api/**')
  await expect(page.getByText('server stopped')).toHaveCount(0, { timeout: 10_000 })

  const end = () => page.evaluate((sid) => fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).then(() => {}), page.url().split('/s/')[1].split('/')[0])
  const old = page.url()
  await end() // what a restart leaves behind
  await expect(page.getByText('This connection was closed on the server')).toBeVisible({ timeout: 10_000 })
  await page.getByTitle(/^Reconnect/).click()
  const ask = page.getByRole('dialog', { name: /^Reconnect to/ })
  await expect(ask).toContainText('1 unsent change in table tabs is kept')
  await ask.getByRole('button', { name: 'Reconnect', exact: true }).click()
  await expect(page).not.toHaveURL(old)
  await expect(page.getByRole('gridcell', { name: 'Bobby', exact: true })).toBeVisible()

  await end()
  page.on('dialog', (d) => d.accept()) // the browser's own question about unsent changes
  await page.reload()
  await expect(page.getByRole('heading', { name: 'This session has ended' })).toBeVisible()
  await page.getByRole('button', { name: /^Connect to .* again$/ }).click()
  await expect(page.getByRole('tab', { name: /^customers/ })).toBeVisible()
  await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
})

test('a browser without a network still reaches a server on this machine', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await expect(item(page, 'customers')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('offline'))) // setOffline would cut the local server off too
  await item(page, 'customers').click()
  await expect(page.getByRole('gridcell', { name: 'Bob', exact: true })).toBeVisible()
})

test('disconnecting while a statement runs asks first', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(1).click()
  await expect(item(page, 'customers')).toBeVisible()
  await page.route('**/exec/stream', () => {}) // never answered
  await page.route(/\/exec$/, () => {})
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content:visible').last().click()
  await page.keyboard.insertText('select 1')
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.getByRole('button', { name: 'Disconnect', exact: true }).first().click()
  const ask = page.getByRole('dialog', { name: /^Disconnect/ })
  await expect(ask).toContainText('The running statement is cancelled.')
  await ask.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(item(page, 'customers')).toBeVisible()
})

test('the menu of a button half below the window stays open when the click scrolls it into view', async ({ page }) => {
  await page.goto('/')
  const more = page.getByRole('button', { name: 'More actions for shop' })
  const box = (await more.boundingBox())!, size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: Math.round(box.y + box.height / 2) }) // cut through the button
  await more.click()
  await page.waitForTimeout(300) // the scroll event comes a frame later
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeVisible()
  await page.mouse.wheel(0, 40) // a scroll of the page still closes it
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toHaveCount(0)
})
