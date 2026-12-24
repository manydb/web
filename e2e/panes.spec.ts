import { expect, test, type Page } from '@playwright/test'

// Two panes side by side: the one with the keyboard focus answers the keys, however the focus got there.
const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()
const pane = (page: Page, n: number) => page.locator(`[data-pane="${n}"]:visible`)
const grid = (page: Page, n: number) => pane(page, n).getByRole('grid')
const staged = (page: Page, n: number) => pane(page, n).getByRole('region', { name: 'Staged changes' })
const cell = (page: Page, n: number, text: string) => grid(page, n).getByRole('gridcell', { name: text, exact: true })
const press = async (page: Page, key: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(key) }
const NEXT = 'Alt+BracketRight'

// sql runs in a session of its own, so it reads what the database holds and not what the page shows
const sql = (page: Page, text: string) => page.evaluate(async (text) => {
  const call = (m: string, path: string, body?: unknown) => fetch('/api/sessions' + path, { method: m, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') }, body: JSON.stringify(body) })
  const { id } = await (await call('POST', '', { Name: 'shop' })).json()
  const r = await call('POST', `/${id}/exec`, { text, confirmed: true }), out = await r.json()
  await call('DELETE', '/' + id)
  if (!r.ok || out.results?.some((x: { error?: string }) => x.error)) throw new Error(JSON.stringify(out))
  return JSON.stringify(out.results?.at(-1)?.cells)
}, text)
const values = (page: Page, table: string) => sql(page, `select group_concat(id || v, ' ') from (select * from ${table} order by id)`)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^Connect to / })).toHaveCount(4)
  for (const t of ['pane_l', 'pane_r']) await sql(page, `drop table if exists ${t}; create table ${t} (id integer primary key, v text); insert into ${t} values (1, '${t}1'), (2, '${t}2'), (3, '${t}3'), (4, '${t}4'), (5, '${t}5')`)
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // shop, the last by name
  await item(page, 'pane_l').click()
  await item(page, 'pane_r').dblclick()
  await expect(page.getByRole('tab', { name: /^pane_r/ })).toBeVisible()
  await press(page, '"')
  await expect(cell(page, 1, 'pane_r5')).toBeVisible()
  await expect(cell(page, 0, 'pane_l5')).toBeVisible()
})
test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await sql(page, 'drop table if exists pane_l; drop table if exists pane_r').catch(() => {})
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

for (const [how, there, back] of [['focus right and left', 'Control+l', 'Control+h'], ['next pane', NEXT, NEXT], ['a click', '', '']] as const) {
  test(`after ${how}, the keys act on the table of the pane with the focus`, async ({ page }) => {
    let at = 0
    const go = async (k: string) => { at = 1 - at; await (!k ? cell(page, at, at ? 'pane_r5' : 'pane_l3').click() : k === NEXT ? press(page, k) : page.keyboard.press(k)) }
    await cell(page, 1, 'pane_r5').click()
    await cell(page, 0, 'pane_l3').click()
    await go(there)
    await expect(grid(page, 1)).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(cell(page, 1, 'pane_r4')).toHaveAttribute('aria-selected', 'true')
    await press(page, 'Delete')
    await expect(staged(page, 1)).toContainText(/1\s*staged change/)
    await expect(staged(page, 0)).toHaveCount(0)
    await go(back)
    await expect(grid(page, 0)).toBeFocused()
    await press(page, 's') // nothing is staged here, and the other pane's change stays where it is
    await press(page, 'Backspace')
    await expect(staged(page, 1)).toContainText(/1\s*staged change/)
    for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowDown') // Discard takes the cursor off
    await press(page, 'Shift+D')
    await expect(staged(page, 0)).toContainText(/1\s*staged change/)
    await press(page, 'Backspace')
    await expect(staged(page, 0)).toHaveCount(0)
    for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowDown')
    await press(page, 'Delete')
    await expect(staged(page, 0)).toContainText(/1\s*staged change/)
    await press(page, 's')
    await expect(staged(page, 0)).toHaveCount(0)
    expect(await values(page, 'pane_l')).toContain('1pane_l1 2pane_l2 4pane_l4 5pane_l5')
    expect(await values(page, 'pane_r')).toContain('4pane_r4') // not sent
    await go(there)
    await press(page, 's')
    await expect(staged(page, 1)).toHaveCount(0)
    expect(await values(page, 'pane_r')).toContain('1pane_r1 2pane_r2 3pane_r3 5pane_r5')
  })
}

test('a click, the command list and closing a pane leave the focus and the active pane together', async ({ page }) => {
  await cell(page, 1, 'pane_r2').click()
  await cell(page, 0, 'pane_l2').click()
  // the edge of a column in the other pane takes no focus: the left grid must not keep it while the right pane answers
  await grid(page, 1).getByRole('separator').last().click()
  await expect(grid(page, 0)).not.toBeFocused()
  await cell(page, 0, 'pane_l2').click()
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText('next pane')
  await expect(page.getByRole('option', { name: 'next pane' }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(grid(page, 1)).toBeFocused()
  await press(page, 'Alt+Enter')
  await expect(page.getByRole('dialog')).toBeVisible() // Set value
  await page.keyboard.press('Escape')
  await expect(grid(page, 1)).toBeFocused()
  const read = page.waitForRequest((r) => r.url().endsWith('/rows'))
  await press(page, 'Alt+r')
  expect((await read).postData()).toContain('pane_r')
  await press(page, 'Shift+E')
  await expect(page.getByRole('dialog')).toContainText('pane_r')
  await page.keyboard.press('Escape')
  await expect(grid(page, 1)).toBeFocused()
  await page.keyboard.press('ArrowDown') // Reload has taken the cursor off
  await press(page, 'Delete')
  await expect(staged(page, 1)).toContainText(/1\s*staged change/)
  await expect(staged(page, 0)).toHaveCount(0)
  await press(page, 'Alt+q')
  await expect(pane(page, 1)).toHaveCount(0)
  await expect(cell(page, 0, 'pane_l2')).toBeVisible()
  await expect(grid(page, 0)).toBeFocused()
})

test('coming back to a pane goes to the part of its tab that had the focus', async ({ page }) => {
  await grid(page, 1).click()
  await press(page, 'e')
  await page.locator('.cm-content:visible').click()
  await page.keyboard.insertText('select * from pane_r')
  await pane(page, 1).getByRole('button', { name: 'Run all' }).click()
  await cell(page, 1, 'pane_r3').click()
  await press(page, NEXT)
  await expect(grid(page, 0)).toBeFocused()
  await press(page, NEXT)
  await expect(grid(page, 1)).toBeFocused()
  await press(page, 'Delete')
  await expect(pane(page, 1).getByRole('button', { name: /^Send change/ })).toBeVisible()
  await expect(staged(page, 0)).toHaveCount(0)
  await pane(page, 1).locator('.cm-content').click()
  await press(page, NEXT)
  await press(page, NEXT)
  await expect(pane(page, 1).locator('.cm-content')).toBeFocused()
})

test('the arrow keys, Home and End move between the tabs of a pane', async ({ page }) => {
  await item(page, 'customers').dblclick()
  await item(page, 'orders').dblclick()
  const bar = page.getByRole('tablist', { name: 'Tabs, pane 2' }), tab = (name: string) => bar.getByRole('tab', { name: new RegExp('^' + name) })
  await expect(tab('orders')).toHaveAttribute('aria-selected', 'true')
  await tab('orders').focus()
  for (const [key, name] of [['ArrowLeft', 'customers'], ['ArrowLeft', 'pane_r'], ['ArrowLeft', 'orders'], ['ArrowRight', 'pane_r'], ['End', 'orders'], ['Home', 'pane_r']]) {
    await page.keyboard.press(key)
    await expect(tab(name)).toBeFocused()
    await expect(tab(name)).toHaveAttribute('aria-selected', 'true')
  }
  await expect(cell(page, 1, 'pane_r1')).toBeVisible()
  await expect(cell(page, 0, 'pane_l1')).toBeVisible() // the other pane stays as it is
  // Tab goes to the two buttons of the open tab and past those of the others
  for (const name of ['Menu of pane_r', 'Close pane_r', 'New query tab']) {
    await page.keyboard.press('Tab')
    await expect(bar.getByRole('button', { name, exact: true })).toBeFocused()
  }
  // in the grid the arrows are the grid's
  await cell(page, 1, 'pane_r1').click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(cell(page, 1, 'pane_r1')).toHaveAttribute('aria-selected', 'false')
  await expect(tab('pane_r')).toHaveAttribute('aria-selected', 'true')
})
