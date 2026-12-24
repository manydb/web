import { expect, test, type Locator } from '@playwright/test'

// The connections of the test server in the order the page lists them (e2e/server.mjs): frozen, locked, masked, shop.
test('the page loads after unlocking, and a workspace keeps its tabs over a reload', async ({ page }) => {
  // this server has no passcode: its answers are played here, as passcode.go gives them
  let locked = true
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/passcode/lock') { locked = true; return r.fulfill({ json: {} }) }
    if (path === '/api/passcode/check') { locked = false; return r.fulfill({ json: { ok: true } }) }
    if (path === '/api/meta') { const meta = await r.fetch(); return r.fulfill({ json: { ...await meta.json(), security: { passcode: true, lockAfterMins: 0 } } }) }
    return locked ? r.fulfill({ status: 423, json: { error: 'manydb locked: enter the passcode' } }) : r.continue()
  })
  const unlock = async () => { await page.getByLabel('Passcode').fill('1234'); await page.getByLabel('Passcode').press('Enter') }
  await page.goto('/')
  await unlock()
  await expect(page.getByText('4 connections')).toBeVisible()
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  await expect(page.getByRole('grid', { name: 'Table data' })).toBeVisible()
  await page.reload()
  await unlock()
  await expect(page.getByRole('tab', { name: 'customers' })).toBeVisible()
  await expect(page.getByRole('grid', { name: 'Table data' })).toBeVisible()
})

test('a passcode that is switched on while the page is open keeps its unsent changes', async ({ page }) => {
  let on = false, locked = false
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/passcode/lock') { locked = true; return r.fulfill({ json: {} }) }
    if (path === '/api/passcode/check') { locked = false; return r.fulfill({ json: { ok: true } }) }
    if (path === '/api/meta') { const meta = await r.fetch(); return r.fulfill({ json: { ...await meta.json(), security: { passcode: on, lockAfterMins: 0 } } }) }
    return locked ? r.fulfill({ status: 423, json: { error: 'manydb locked: enter the passcode' } }) : r.continue()
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  const grid = page.getByRole('grid', { name: 'Table data' })
  await grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Value of name' }).fill('Unsent')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(grid.getByRole('gridcell', { name: 'Unsent' })).toBeVisible()
  on = true // [security] passcode was written into the config file, and the page reads its settings again
  await grid.focus()
  await page.keyboard.press('Control+d')
  await page.keyboard.press('r')
  await expect(page.getByLabel('Passcode')).toBeVisible()
  await expect(grid).toBeHidden()
  await page.getByLabel('Passcode').fill('1234')
  await page.getByLabel('Passcode').press('Enter')
  await expect(grid.getByRole('gridcell', { name: 'Unsent' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Staged changes' })).toContainText('1')
})

// what is open floats above the page: menus used to be outside the part of it that the lock hides, and dialogs heard its keys
test('nothing that is open can be read or used while the page is locked', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  let locked = false
  const sent: string[] = [] // what the page asked for while it was locked
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/passcode/lock') { locked = true; return r.fulfill({ json: {} }) }
    if (path === '/api/passcode/check') { locked = false; return r.fulfill({ json: { ok: true } }) }
    if (path === '/api/meta') { const meta = await r.fetch(); return r.fulfill({ json: { ...await meta.json(), security: { passcode: true, lockAfterMins: 0 } } }) }
    if (!locked) return r.continue()
    if (r.request().method() !== 'GET' && !path.startsWith('/api/state/')) sent.push(path) // the page's polls and its autosave go on by themselves, and are refused
    return r.fulfill({ status: 423, json: { error: 'manydb locked: enter the passcode' } })
  })
  const pass = page.getByLabel('Passcode')
  const lock = async () => { await page.evaluate(() => window.dispatchEvent(new Event('manydb:lock'))); await expect(pass).toBeFocused() } // as the idle timer and a refused request do
  const unlock = async () => { await pass.click(); await pass.fill('1234'); await page.getByRole('button', { name: 'Unlock' }).click(); await expect(pass).toBeHidden() }
  await page.goto('/')
  await unlock()
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  const grid = page.getByRole('grid', { name: 'Table data' }), cell = grid.getByRole('gridcell', { name: 'Bob', exact: true })
  const menu = page.getByRole('menu'), editor = page.getByRole('dialog').getByRole('textbox', { name: 'Value of name' })
  const open: Record<string, { open: () => Promise<void>; seen: Locator }> = {
    'the menu of a cell': { open: () => cell.click({ button: 'right' }), seen: menu.first() },
    'the connection menu': { open: async () => { await grid.focus(); await page.keyboard.press('Control+d'); await page.keyboard.press('l') }, seen: page.getByRole('menu', { name: 'Connections' }) },
    'the key panel': { open: async () => { await grid.focus(); await page.keyboard.press('Control+d') }, seen: page.getByText('cancel running queries').first() },
    'the palette': { open: async () => { await grid.focus(); await page.keyboard.press('Control+d'); await page.keyboard.press('p') }, seen: page.getByRole('dialog', { name: 'Open anything' }) },
    'the cell editor': { open: async () => { await cell.dblclick(); await editor.fill('typed before the lock') }, seen: editor },
  }
  for (const [what, it] of Object.entries(open)) await test.step(what, async () => {
    await it.open()
    await expect(it.seen).toBeVisible()
    const at = (await it.seen.boundingBox())!
    await page.evaluate(() => navigator.clipboard.writeText('untouched'))
    await lock()
    await expect(it.seen).toBeHidden()
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - /children: equal
      - dialog "Locked":
        - heading "Locked"
        - textbox "Passcode"
        - button "Unlock" [disabled]
    `)
    for (let y = at.y + 8; y < at.y + at.height; y += 24) await page.mouse.click(at.x + 20, y)
    await pass.focus()
    for (const k of ['Escape', 'ArrowDown', 'Enter', 'Control+c', 'Tab', 'Enter', 'Escape']) await page.keyboard.press(k)
    expect(sent).toEqual([])
    await unlock()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched')
    if (it.seen === editor) { await expect(editor).toHaveValue('typed before the lock'); await expect(editor).toBeFocused() } // a menu may have closed: it does when the Tab above leaves the window
    await page.keyboard.press('Escape')
    await expect(it.seen).toBeHidden()
  })
  await expect(cell).toBeVisible() // no key or click reached the row
  // unlocked without a click: the prefix pressed before the lock is forgotten, and its panel is gone
  await open['the key panel'].open()
  await expect(open['the key panel'].seen).toBeVisible()
  await lock()
  await pass.fill('1234'); await pass.press('Enter')
  await expect(grid).toBeVisible()
  await expect(open['the key panel'].seen).toBeHidden()
})

test('every input counts for the idle lock, a return to the window and a paste too; input after the time is over locks', async ({ page }) => {
  await page.clock.install()
  let locked = true
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/passcode/lock') { locked = true; return r.fulfill({ json: {} }) }
    if (path === '/api/passcode/check') { locked = false; return r.fulfill({ json: { ok: true } }) }
    if (path === '/api/meta') { const meta = await r.fetch(); return r.fulfill({ json: { ...await meta.json(), security: { passcode: true, lockAfterMins: 1 } } }) }
    return locked ? r.fulfill({ status: 423, json: { error: 'manydb locked: enter the passcode' } }) : r.continue()
  })
  const lock = page.getByLabel('Passcode'), list = page.getByText('4 connections')
  const unlock = async () => { await lock.fill('1234'); await lock.press('Enter'); await expect(list).toBeVisible() }
  await page.goto('/')
  for (const input of ['mousemove', 'wheel', 'keydown', 'paste', 'focus', 'nothing']) {
    await unlock()
    await page.clock.fastForward(50_000)
    if (input !== 'nothing') await page.evaluate((e) => (e === 'focus' ? window : document.body).dispatchEvent(new Event(e, { bubbles: e !== 'focus' })), input)
    await page.clock.fastForward(20_000)
    if (input !== 'nothing') { await expect(list, input).toBeVisible(); await page.clock.fastForward(41_000) }
    await expect(lock, input).toBeVisible()
  }
  await unlock() // the page moving its own focus is nobody's input
  await page.clock.fastForward(50_000)
  await page.evaluate(() => document.querySelector<HTMLElement>('main button, button')!.focus())
  await page.clock.fastForward(20_000)
  await expect(lock).toBeVisible()
  await unlock() // the computer sleeps: the time goes on, the timer does not
  await page.clock.setSystemTime(await page.evaluate(() => Date.now() + 3_600_000))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(lock).toBeVisible()
})
