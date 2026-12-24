import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// The parts of the app that are loaded when they are first needed (src/components/parts.tsx).

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const headers = { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }
    for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers }).catch(() => {})
  }).catch(() => {})
})

// scripts lists the scripts the page asked for so far, by the name of the part: /assets/DiagramTab-Ab3dE_9x.js is DiagramTab
function scripts(page: Page) {
  const names: string[] = []
  page.on('request', (r) => { const m = /\/assets\/(.+)-[\w-]{8}\.js$/.exec(new URL(r.url()).pathname); if (m) names.push(m[1]) })
  return names
}
// later are the parts that parts.tsx loads when they are first needed. The build gives files of their own to other modules as well, as it sees
// fit (QueryTab, ImportDialog): the workspace imports those directly and always loads them, so they are none of these.
const later = [...readFileSync(new URL('../src/components/parts.tsx', import.meta.url), 'utf8').matchAll(/import\('[^']*\/(\w+)'\)/g)].map((m) => m[1]).filter((n) => n !== 'Workspace')
const file = (part: string) => new RegExp(`/assets/${part}-[\\w-]{8}\\.js$`)

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop, the last by name
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
}
const anything = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText(label)
  await page.getByRole('option', { name: label }).first().click()
}
const newQuery = async (page: Page) => {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content:visible').last().click()
}
const run = (page: Page) => page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()

test('the connections page and a query tab load without the parts they do not use', async ({ page }) => {
  const asked = scripts(page)
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(asked[0]).toBe('index') // the workspace and the editor follow once the list is there (start.spec.ts), nothing else does
  expect(later.length).toBeGreaterThan(15)
  expect(asked.filter((n) => [...later, 'vimkeys'].includes(n))).toEqual([])

  await connect(page)
  await newQuery(page)
  await page.keyboard.insertText('select name, id from customers')
  await run(page)
  await expect(page.getByRole('grid', { name: 'Query result' }).getByRole('gridcell', { name: 'Ann' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(asked).toContain('Workspace')
  for (const part of ['vimkeys', 'Chart', 'DiagramTab', 'MetricsTab', 'BuilderTab', 'AssistantTab', 'SettingsDialog', 'BackupDialog', 'SharedDialog']) expect(asked).not.toContain(part)

  await page.getByRole('button', { name: 'Chart', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Bar chart' })).toBeVisible()
  expect(asked).toContain('Chart')
})

test('the tabs that load later open and work', async ({ page }) => {
  const asked = scripts(page)
  await connect(page)

  await anything(page, 'Diagram')
  await expect(page.getByRole('button', { name: 'Open the structure of customers' })).toBeVisible()
  await page.getByRole('button', { name: 'Open the structure of customers' }).click()
  await expect(page.getByRole('tab', { name: /^customers/ })).toHaveAttribute('aria-selected', 'true')

  await anything(page, 'Query builder')
  await page.getByRole('button', { name: 'Add a table' }).click()
  await page.keyboard.insertText('customers')
  await page.getByRole('option', { name: 'customers' }).first().click()
  await expect(page.getByRole('region', { name: 'SQL', exact: true })).toContainText('customers')

  await anything(page, 'Metrics')
  await page.getByRole('button', { name: 'New board…' }).or(page.getByRole('button', { name: 'More for this board' })).first().click()
  const item = page.getByRole('menuitem', { name: 'New board…' })
  if (await item.isVisible()) await item.click()
  const board = page.getByRole('dialog')
  await board.getByLabel('Board name').fill('Parts ' + Date.now().toString(36)) // a name of its own: the server keeps the board of an earlier attempt
  await board.getByLabel('Panel title').fill('How many')
  await board.getByLabel('Query', { exact: true }).fill('SELECT count(*) AS n FROM orders')
  await board.getByRole('button', { name: /^(Create|Save|Add)/ }).click()
  await expect(page.getByRole('button', { name: 'Run How many alone' })).toBeVisible()

  await anything(page, 'AI assistant') // by its whole name: "assistant" alone finds "assistant: new chat" first
  await page.getByLabel('Message', { exact: true }).fill('how many orders')
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('how many orders')
  for (const part of ['DiagramTab', 'BuilderTab', 'MetricsTab', 'AssistantTab']) expect(asked).toContain(part)
})

test('an assistant action that opens the tab is done by the tab, however late its code arrives', async ({ page }) => {
  await connect(page)
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route(file('AssistantTab'), async (r) => { await held; await r.continue() })
  await anything(page, 'assistant: chat history')
  await page.waitForTimeout(300) // a timer of 50 ms used to send the action, to a tab that was not there yet
  go()
  await expect(page.getByRole('dialog', { name: 'Chat history' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Chat history' })).toHaveCount(0)
})

test('a new chat opened from Open anything keeps what is typed into it at once', async ({ page }) => {
  await connect(page)
  await anything(page, 'assistant: new chat')
  await page.getByLabel('Message', { exact: true }).fill('how many orders')
  await page.waitForTimeout(200) // the same timer cleared the field when it came after the first words
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('how many orders')
})

test('the dialogs that load later open, take the focus and close with Escape', async ({ page }) => {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); delete s.refused; await r.fulfill({ response: a, json: s }) }) // SQLite has no process list and no backup tool: that it has is played
  await connect(page)
  for (const [entry, title] of [['Schema diff', 'Schema diff'], ['Data diff', 'Data diff'], ['MCP activity', 'MCP activity'], ['Scheduled queries', 'Scheduled queries'], ['Audit log', /^Audit log/], ['Shared folders: pull and push', 'Shared folders'],
    ['settings', 'Settings'], ['run a plugin', 'Plugins'], ['process list', 'Process list'], ['backup database', 'Back up database'], ['restore database', 'Restore database']] as const) {
    await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
    await page.keyboard.insertText(entry)
    await page.getByRole('option', { name: entry }).first().click()
    const dialog = page.getByRole('dialog', { name: title })
    await expect(dialog, entry).toBeVisible()
    await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), entry).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog, entry).toHaveCount(0)
  }
})

test('the connections page opens its settings and key bindings, and a file in the SQL viewer', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  const key = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  await key('?')
  const keys = page.getByRole('dialog', { name: 'Key bindings' })
  await expect(keys.getByText('list key bindings')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(keys).toHaveCount(0)
  await key(',')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await key('O')
  await (await chooser).setFiles({ name: 'later.sql', mimeType: 'text/plain', buffer: Buffer.from('select 42 as later') })
  await expect(page).toHaveURL('/sql')
  await expect(page.locator('.cm-content')).toContainText('select 42 as later')
  const second = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open file…' }).click()
  await (await second).setFiles({ name: 'latin1.sql', mimeType: 'text/plain', buffer: Buffer.from("select 'café'", 'latin1') }) // its letters would be replaced
  await expect(page.getByRole('alert')).toContainText('latin1.sql is not UTF-8 text')
  await expect(page.getByRole('tab')).toHaveCount(1)
})

test('Vim keys load when they are switched on, and no key typed before they are there lands in the text', async ({ page }) => {
  const asked = scripts(page)
  await connect(page)
  await newQuery(page)
  await page.keyboard.insertText('select 1')
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route(file('vimkeys'), async (r) => { await held; await r.continue() })
  expect(asked).not.toContain('vimkeys')
  await anything(page, 'toggle Vim keys')
  const text = page.locator('.cm-content:visible').last()
  await text.click()
  await page.keyboard.type('0x')
  await expect(text).toHaveText('select 1')
  go()
  await expect(page.locator('.cm-vimMode')).toBeVisible()
  await page.keyboard.type('0x')
  await expect(text).toHaveText('elect 1')
  await page.keyboard.type('is')
  await page.keyboard.press('Escape')
  await expect(text).toHaveText('select 1')
  await page.keyboard.type(':q')
  await page.keyboard.press('Enter') // our own ex command
  await expect(page.getByText('No write since the last change')).toBeVisible()

  await page.unroute(file('vimkeys'))
  await page.reload() // the switch is remembered: a new editor has its keys from the start
  await newQuery(page)
  await expect(page.locator('.cm-vimMode:visible')).toBeVisible()
  await anything(page, 'toggle Vim keys')
  await expect(page.locator('.cm-vimMode:visible')).toHaveCount(0)
})

test('a part that does not load says so, and loads when it is tried again', async ({ page }) => {
  await connect(page)
  await page.route(file('DiagramTab'), (r) => r.abort())
  await page.route(file('SettingsDialog'), (r) => r.fulfill({ status: 404 })) // what a page kept open over an update gets
  await page.route(file('vimkeys'), (r) => r.abort())
  await anything(page, 'Diagram')
  await expect(page.getByRole('alert').filter({ hasText: 'The diagram could not be loaded.' })).toBeVisible()
  await page.unroute(file('DiagramTab'))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('button', { name: 'Open the structure of customers' })).toBeVisible()

  await newQuery(page)
  await page.keyboard.insertText('select name, id from customers')
  await run(page)
  await page.route(file('Chart'), (r) => r.abort())
  await page.getByRole('button', { name: 'Chart', exact: true }).click()
  const again = page.getByRole('button', { name: 'Try again' })
  await again.press('Enter') // fails once more: the new button has the focus of the old one
  await expect(again).toBeFocused()
  await page.unroute(file('Chart'))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('img', { name: 'Bar chart' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Chart type' }).getByRole('button').first()).toBeFocused() // not lost with the button

  await anything(page, 'settings')
  const failed = page.getByRole('dialog', { name: 'Not loaded' })
  await expect(failed.getByRole('alert')).toContainText('The settings could not be loaded.')
  await expect(failed.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(failed).toHaveCount(0)

  await newQuery(page)
  await anything(page, 'toggle Vim keys')
  await expect(page.getByText('The Vim keys could not be loaded')).toBeVisible()
  await page.locator('.cm-content:visible').last().click()
  await page.keyboard.type('select 5')
  await expect(page.locator('.cm-content:visible').last()).toHaveText('select 5') // the plain editor still works
})

test('a workspace whose code does not load says so', async ({ page }) => {
  await page.route(file('Workspace'), (r) => r.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The workspace could not be loaded.' })).toBeVisible()
  await page.unroute(file('Workspace'))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('treeitem', { name: 'big_orders' }).last()).toBeVisible()
})

test('a quick load shows no loading state, a slow one does', async ({ page }) => {
  await connect(page)
  await page.evaluate(() => { // every "Loading…" that is in the page, for however short
    const w = window as unknown as { flashes: number }
    w.flashes = 0
    new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.textContent?.trim() === 'Loading…') w.flashes++ }).observe(document.body, { childList: true, subtree: true })
  })
  await anything(page, 'Diagram')
  await expect(page.getByRole('button', { name: 'Open the structure of customers' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { flashes: number }).flashes)).toBe(0)
  let go = () => {}
  const held = new Promise<void>((ok) => { go = ok })
  await page.route(file('MetricsTab'), async (r) => { await held; await r.continue() })
  await anything(page, 'Metrics')
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible()
  go()
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toHaveCount(0)
})

test('the help of the query builder lists only what the builder does', async ({ page }) => {
  await connect(page)
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content:visible').last().click()
  const help = page.getByRole('dialog', { name: 'Key bindings' })
  await page.keyboard.press('Control+d'); await page.keyboard.press('?')
  await expect(help.getByText('toggle line comment')).toBeVisible() // the editor of a query has it
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+d'); await page.keyboard.press('Shift+Q')
  await page.locator('[data-offers]').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+d'); await page.keyboard.press('?')
  await expect(help.getByText('run all statements')).toBeVisible()
  await expect(help.getByText('set row limit')).toBeVisible()
  await expect(help.getByText('toggle line comment')).toHaveCount(0)
})

test('what the engine has no use for is answered with a sentence, not with a form', async ({ page }) => { // menus.Refused: SQLite here
  await connect(page)
  for (const [entry, says] of [['process list', 'the process list is not supported by sqlite'], ['user management', 'user management is not supported by sqlite'], ['backup database', 'backup is not supported for sqlite'], ['restore database', 'backup is not supported for sqlite']]) {
    await anything(page, entry)
    await expect(page.getByText(says).first(), entry).toBeVisible()
    await expect(page.getByRole('dialog'), entry).toHaveCount(0)
  }
})
