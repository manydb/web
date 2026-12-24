import { expect, test, type Locator, type Page } from '@playwright/test'
import { forgetTables } from './state'

// Wide results and tables: the grid draws only the columns near the view, and everything it does with columns has to work for the others too.

test.beforeEach(({ request }) => forgetTables(request))

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(item(page, 'customers')).toBeVisible()
}

async function runSQL(page: Page, sql: string) {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
}

const N = 500
const names = Array.from({ length: N }, (_, i) => `c${i}`)
// 40 rows; the cell in row r (from 1) of column c5 holds r_5
const wide = `with recursive n(r) as (select 1 union all select r + 1 from n where r < 40) select ${names.map((c, i) => `r || '_${i}' as ${c}`).join(', ')} from n`

const row = (grid: Locator, r: number) => grid.locator('[data-rk]').nth(r)
const cell = (grid: Locator, r: number, c: number) => row(grid, r).locator(`[data-c="${c}"]`)
const drawn = (grid: Locator, r = 0) => row(grid, r).getByRole('gridcell').count()
const scrollTo = (grid: Locator, left: number) => grid.evaluate((g, left) => { g.scrollLeft = left }, left)
// a cell is in view when it is inside the grid and not under the row numbers
const inView = (grid: Locator, r: number, c: number) => cell(grid, r, c).evaluate((el) => {
  const b = el.getBoundingClientRect(), g = el.closest('[role=grid]')!.getBoundingClientRect(), ln = el.parentElement!.querySelector('[role=rowheader]')!.getBoundingClientRect()
  return b.left >= ln.right - 1 && b.right <= g.right + 1
})

async function wideResult(page: Page) {
  await connect(page)
  await runSQL(page, wide)
  const grid = page.getByRole('grid', { name: 'Query result' }).last()
  await expect(cell(grid, 0, 0)).toHaveText('1_0')
  return grid
}

test('a result of 500 columns draws the ones near the view, each under its header', async ({ page }) => {
  const grid = await wideResult(page)
  await expect(grid).toHaveAttribute('aria-colcount', String(N))
  expect(await drawn(grid)).toBeLessThan(60)
  const total = await grid.evaluate((g) => g.scrollWidth)
  for (const at of [0, 0.2, 0.5, 0.9, 1, 0.4, 0]) {
    await scrollTo(grid, at * total)
    // no strip of the view is without a column, and the cells are under their headers
    await expect.poll(() => grid.evaluate((g) => {
      const box = g.getBoundingClientRect(), r = g.querySelector('[data-rk]')!, ln = r.querySelector('[role=rowheader]')!.getBoundingClientRect()
      if (Math.abs(ln.left - box.left) > 1) return 'the row number is not at the left edge'
      let at = ln.right
      for (const c of r.querySelectorAll<HTMLElement>('[data-c]')) {
        const b = c.getBoundingClientRect(), h = g.querySelector(`[data-h="${c.dataset.c}"]`)?.getBoundingClientRect()
        if (!h || Math.abs(h.left - b.left) > 0.5 || Math.abs(h.width - b.width) > 0.5) return `column ${c.dataset.c} is not under its header`
        if (b.right > ln.right && b.left < box.right) { if (b.left > at + 0.5) return `nothing at ${at}`; at = b.right }
      }
      return at >= box.left + g.clientWidth - 1 ? '' : `nothing after ${at}`
    })).toBe('')
    expect(await drawn(grid)).toBeLessThan(60)
  }
  await scrollTo(grid, total)
  await expect(cell(grid, 0, N - 1)).toHaveText(`1_${N - 1}`)
  await expect(cell(grid, 0, N - 1)).toHaveAttribute('aria-colindex', String(N))
  await expect(cell(grid, 0, 3)).toHaveCount(0)
})

test('columns without a name, and two of one name: the result shows, and each column is sorted, copied, found and charted as itself', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await connect(page)
  await runSQL(page, `select 1 as "", 20 as "", 3 as a, 'x' as a union all select 2, 10, 4, 'w'`)
  const grid = page.getByRole('grid', { name: 'Query result' }).last(), head = (c: number) => grid.locator(`[data-h="${c}"]`)
  const texts = (c: number) => grid.locator(`[data-rk] [data-c="${c}"]`).allTextContents()
  await expect(cell(grid, 0, 1)).toHaveText('20')
  await expect(head(1)).toHaveAttribute('title', /^\(no name\) \(2\)/)
  for (const [c, sorted, line] of [[1, ['10', '20'], '2\t10\t4\tw'], [3, ['w', 'x'], '2\t10\t4\tw']] as const) { // the second of each pair
    await head(c).click()
    await expect(head(c)).toHaveAttribute('aria-sort', 'ascending')
    await expect(head(c - 1)).not.toHaveAttribute('aria-sort')
    expect(await texts(c)).toEqual(sorted)
    await cell(grid, 0, 0).click()
    await page.keyboard.press('Shift+End')
    await page.keyboard.press('Control+d'); await page.keyboard.press('Shift+C') // the prefix, then copy_cells
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(line)
    await head(c).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy all column values' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(sorted.join('\n'))
  }
  await page.getByRole('button', { name: 'Chart', exact: true }).last().click()
  await expect(page.getByRole('img', { name: 'Bar chart' })).toBeVisible()
})

test('a result of one column', async ({ page }) => {
  await connect(page)
  await runSQL(page, "select 'only' as c0")
  const grid = page.getByRole('grid', { name: 'Query result' }).last()
  await expect(grid.getByRole('gridcell')).toHaveText(['only'])
  await expect(grid.getByRole('columnheader')).toHaveText(['c0'])
  await cell(grid, 0, 0).click()
  await page.keyboard.press('ArrowRight')
  await expect(cell(grid, 0, 0)).toHaveAttribute('aria-selected', 'true')
})

test('the sort arrow of a column stays with it while the grid scrolls', async ({ page }) => {
  const grid = await wideResult(page)
  await scrollTo(grid, 1e6)
  const last = grid.locator(`[data-h="${N - 1}"]`)
  await last.click(); await last.click()
  await expect(last).toHaveAttribute('aria-sort', 'descending')
  await expect(last).toContainText('▼')
  await expect(cell(grid, 0, N - 1)).toHaveText(`40_${N - 1}`)
  await scrollTo(grid, 0)
  await expect(cell(grid, 0, 1)).toHaveText('40_1') // the whole row was sorted
  await expect(last).toHaveCount(0)
  await scrollTo(grid, 1e6)
  await expect(last).toHaveAttribute('aria-sort', 'descending')
})

test('the keyboard moves to columns that are not in the page, and the cursor stays in the page', async ({ page }) => {
  const grid = await wideResult(page)
  await cell(grid, 1, 0).click()
  await expect(cell(grid, 1, N - 1)).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(cell(grid, 1, N - 1)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => inView(grid, 1, N - 1)).toBe(true)
  await page.keyboard.press('Home')
  await expect.poll(() => inView(grid, 1, 0)).toBe(true)
  for (let c = 1; c <= 30; c++) {
    await page.keyboard.press('ArrowRight')
    await expect(cell(grid, 1, c)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => inView(grid, 1, c)).toBe(true)
  }
  await scrollTo(grid, 1e6)
  await expect(cell(grid, 1, N - 1)).toBeVisible()
  await expect(cell(grid, 1, 30)).toHaveAttribute('aria-selected', 'true') // scrolled away, still there
  await expect(cell(grid, 1, 29)).toHaveCount(0)
  await expect(grid).toBeFocused()
  await page.keyboard.press('ArrowLeft') // and the next key goes on from it
  await expect(cell(grid, 1, 29)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => inView(grid, 1, 29)).toBe(true)
})

test('a range over columns that are not in the page is selected and copied whole', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const grid = await wideResult(page)
  const copied = async () => (await page.evaluate(() => navigator.clipboard.readText())).split('\n').map((l) => l.split('\t'))
  const copy = async () => { await page.keyboard.press('Control+d'); await page.keyboard.press('Shift+C') } // the prefix, then copy_cells
  const want = (r0: number, r1: number, c0: number, c1: number) => Array.from({ length: r1 - r0 + 1 }, (_, r) => names.slice(c0, c1 + 1).map((_n, c) => `${r + r0 + 1}_${c + c0}`))
  // the mouse: a click, a scroll, a shift-click
  await cell(grid, 1, 2).click()
  await scrollTo(grid, 1e6)
  await cell(grid, 3, N - 2).click({ modifiers: ['Shift'] })
  await expect(cell(grid, 2, N - 3)).toHaveAttribute('data-selected', '') // drawn as selected
  await expect(cell(grid, 2, N - 1)).not.toHaveAttribute('data-selected')
  await copy()
  await expect.poll(copied).toEqual(want(1, 3, 2, N - 2))
  // the keyboard: Shift+End and one row down
  await scrollTo(grid, 0)
  await cell(grid, 5, 4).click()
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Shift+ArrowDown')
  await copy()
  await expect.poll(copied).toEqual(want(5, 6, 4, N - 1))
})

test('find goes to a match in a column that is not in the page', async ({ page }) => {
  const grid = await wideResult(page)
  await cell(grid, 0, 0).click()
  await page.keyboard.press('/')
  await page.getByRole('textbox', { name: 'Find', exact: true }).fill('7_321')
  await page.keyboard.press('Enter')
  await expect(cell(grid, 6, 321)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => inView(grid, 6, 321)).toBe(true)
})

test('a wide table: widths, hidden columns, the cell editor and the marks of staged changes', async ({ page }) => {
  await connect(page)
  await runSQL(page, `drop table if exists wide; create table wide (id integer primary key, ${names.slice(1, 200).map((c) => `${c} text`).join(', ')}); insert into wide (id, c1, c150, c199) values (1, 'one', 'a value that is a good deal longer than its header', 'last'), (2, 'two', 'x', 'end')`)
  await expect(async () => { // the statements may still be running
    await page.getByRole('button', { name: 'Refresh the list' }).click()
    await expect(item(page, 'wide')).toBeVisible({ timeout: 1000 })
  }).toPass()
  await item(page, 'wide').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), head = (c: number) => grid.locator(`[data-h="${c}"]`)
  const width = (c: number) => head(c).evaluate((h) => h.getBoundingClientRect().width)
  const to = async (c: number) => { // scrolls until column c is in the page
    await expect.poll(async () => { if (!(await head(c).count())) await grid.evaluate((g, k) => { g.scrollLeft = k * g.scrollWidth }, c / 200); return head(c).count() }).toBe(1)
    await head(c).evaluate((h) => h.scrollIntoView({ inline: 'center', block: 'nearest' }))
  }
  await cell(grid, 0, 1).waitFor()
  await to(150)
  expect(await width(150)).toBeGreaterThan((await width(149)) + 100) // the automatic width, from its longest value

  // a header edge dragged with the mouse, over cells that are drawn later
  const edge = grid.getByRole('separator', { name: 'Resize c149' }), before = await width(149), box = (await edge.boundingBox())!
  await page.mouse.move(box.x + 3, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x + 123, box.y + 10, { steps: 5 }); await page.mouse.up()
  await expect.poll(() => width(149)).toBeGreaterThan(before + 100)
  await scrollTo(grid, 0)
  await expect(head(149)).toHaveCount(0)
  await to(149)
  expect(await width(149)).toBeGreaterThan(before + 100)
  // and with the keyboard: the edge keeps the focus when it is scrolled away
  await edge.focus()
  await scrollTo(grid, 0)
  await expect(head(148)).toHaveCount(0)
  await expect(edge).toBeFocused()
  const wideNow = await width(149)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => width(149)).toBeGreaterThan(wideNow)

  // the cell editor on a far column, and the mark of the staged change
  await to(199)
  await cell(grid, 0, 199).dblclick()
  await page.getByRole('dialog', { name: 'Edit c199' }).getByRole('textbox', { name: 'Value of c199' }).fill('changed')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cell(grid, 0, 199)).toHaveText('changed')
  await cell(grid, 1, 199).click() // the cursor away from the changed row
  await scrollTo(grid, 0)
  await expect(cell(grid, 0, 199)).toHaveCount(1) // the cursor's column stays
  await cell(grid, 1, 1).click()
  await expect(cell(grid, 0, 199)).toHaveCount(0)
  await to(199)
  await expect(cell(grid, 0, 199)).toHaveText('changed')
  await expect(cell(grid, 0, 199)).toHaveClass(/modified-row/)
  await expect(cell(grid, 0, 199)).toHaveAttribute('title', 'was: last')
  await expect(cell(grid, 1, 199)).not.toHaveClass(/modified-row/)

  await page.getByRole('region', { name: 'Staged changes' }).getByRole('button', { name: 'Discard' }).click()
  const confirm = page.getByRole('dialog')
  if (await confirm.count()) await confirm.getByRole('button', { name: /discard/i }).click()
  await to(199)
  await expect(cell(grid, 0, 199)).toHaveText('last')

  // hidden columns
  const columns = page.getByRole('button', { name: /^Columns/ })
  const toggle = async (name: string) => {
    await columns.click()
    await page.getByRole('textbox', { name: 'Find a column' }).fill(name)
    await page.getByRole('checkbox', { name, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await toggle('c198')
  await expect(grid).toHaveAttribute('aria-colcount', '199')
  await to(198)
  await expect(head(197)).toHaveText('c197')
  await expect(head(198)).toHaveText('c199')
  await expect(cell(grid, 0, 198)).toHaveText('last')
  await toggle('c198')
  await expect(grid).toHaveAttribute('aria-colcount', '200')
  await runSQL(page, 'drop table wide')
})

test('the table toolbar wraps in two halves: the row actions share their line with Export and stay inside the pane', async ({ page }) => {
  await connect(page)
  await item(page, 'customers').click()
  await page.getByRole('gridcell').first().waitFor()
  const bar = page.getByRole('toolbar', { name: 'Table toolbar' }), box = async (name: string) => (await bar.getByRole('button', { name, exact: true }).boundingBox())!
  for (const [width, lines] of [[1280, 1], [900, 2], [600, 2], [390, 2]] as const) {
    await page.setViewportSize({ width, height: 800 })
    // the frame has followed the width (the bar with Objects is there at phone width): until then the bar under it has not come to rest
    await expect(page.getByRole('button', { name: 'Objects', exact: true })).toBeVisible({ visible: width <= 760 })
    await expect.poll(async () => (await box('Export')).y - (await box('Filters')).y > 10, { message: `${width}px wide` }).toBe(lines === 2)
    const [exp, add, del, all] = [await box('Export'), await box('Add row'), await box('Delete row'), (await bar.boundingBox())!]
    expect(add.y, `${width}px wide`).toBe(exp.y)
    expect(del.y, `${width}px wide`).toBe(exp.y)
    expect(Math.round(all.x + all.width - del.x - del.width), `${width}px wide`).toBe(10) // at the right end, inside the bar's padding
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
})

test('rows are marked with the box before their number, and the row actions work on the marked ones', async ({ page }) => {
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), bar = page.getByRole('toolbar', { name: 'Table toolbar' }), staged = page.getByRole('region', { name: 'Staged changes' })
  const box = (n: number) => grid.getByRole('checkbox', { name: `Mark row ${n}`, exact: true }), all = grid.getByRole('checkbox', { name: 'Mark all rows on this page' })
  await expect(grid.getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  // two rows that are not next to each other
  await box(1).check()
  await box(3).check()
  await expect(bar.getByRole('status')).toHaveText('2marked')
  await expect(row(grid, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(row(grid, 1)).toHaveAttribute('aria-selected', 'false')
  await expect(bar.getByRole('button', { name: 'Add row', exact: true })).toHaveCount(0) // while rows are marked, the group is about them
  await bar.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(staged).toContainText('2staged changes')
  await expect(staged).toContainText('remove')
  await bar.getByRole('button', { name: 'Keep', exact: true }).click() // the same rows, taken back
  await expect(staged).toHaveCount(0)
  // the box in the header marks the page; Escape in the grid clears the marks
  await all.check()
  await expect(bar.getByRole('status')).toHaveText('4marked')
  await expect(bar.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled()
  await grid.focus()
  await page.keyboard.press('Escape')
  await expect(bar.getByRole('status')).toHaveCount(0)
  await expect(all).not.toBeChecked()
  await expect(bar.getByRole('button', { name: 'Add row', exact: true })).toBeVisible()
  // Set value takes the marked rows, not the row the cursor is in, and the cursor's column to start with
  await grid.getByRole('gridcell', { name: 'Oslo', exact: true }).first().click() // row 1, city
  await box(2).check()
  await box(4).check()
  await bar.getByRole('button', { name: 'Set value…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Set value of city' })
  await expect(dialog).toContainText('Sets it in 2 rows')
  await dialog.getByRole('textbox', { name: 'Value', exact: true }).fill('Lund')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(grid.getByRole('gridcell', { name: 'Lund', exact: true })).toHaveCount(2)
  await expect(cell(grid, 0, 3)).toHaveText('Oslo') // the cursor's own row was not marked
  await expect(staged).toContainText('2staged changes')
  // x marks the row the cursor is in
  await grid.getByRole('gridcell', { name: 'Ann', exact: true }).click()
  await page.keyboard.press('x')
  await expect(box(1)).toBeChecked()
  await expect(bar.getByRole('status')).toHaveText('3marked')
})

test('a click beside the cell editor asks before typed text goes; Escape cancels the edit, as in the terminal', async ({ page }) => {
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  const edit = page.getByRole('dialog', { name: 'Edit name' }), value = edit.getByRole('textbox', { name: 'Value of name' }), asked = page.getByRole('dialog', { name: 'Discard the changes to this cell?' })
  const open = () => grid.getByRole('gridcell', { name: 'Ann', exact: true }).dblclick(), beside = () => page.mouse.click(20, 400)
  await open()
  await expect(value).toHaveValue('Ann')
  await beside() // nothing typed: nothing to lose
  await expect(edit).toHaveCount(0)
  await open()
  await value.fill('Anna')
  await beside()
  await expect(asked).toBeVisible()
  await page.keyboard.press('Escape') // closes the question only
  await expect(asked).toHaveCount(0)
  await expect(value).toHaveValue('Anna')
  await expect(value).toBeFocused()
  await beside()
  await asked.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await open()
  await edit.getByRole('button', { name: 'Hex', exact: true }).click()
  await edit.getByRole('textbox').fill('41')
  await beside()
  await expect(asked).toBeVisible()
  await asked.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await open()
  await value.fill('Anna')
  await page.keyboard.press('Escape')
  await expect(edit).toHaveCount(0)
  await expect(asked).toHaveCount(0)
  await expect(staged).toHaveCount(0)
})

test('a shift-click on a box starts at the row marked last, and only while rows are marked', async ({ page }) => {
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), bar = page.getByRole('toolbar', { name: 'Table toolbar' })
  const box = (n: number) => grid.getByRole('checkbox', { name: `Mark row ${n}`, exact: true }), shift = (n: number) => box(n).click({ modifiers: ['Shift'] })
  await expect(cell(grid, 0, 1)).toHaveText('Ann')
  await box(4).check()
  await shift(2)
  await expect(bar.getByRole('status')).toHaveText('3marked')
  // a sort clears the marks: row 2 has nothing to start from
  await grid.getByRole('columnheader', { name: /^name/ }).click()
  await grid.getByRole('columnheader', { name: /^name/ }).click()
  await expect(cell(grid, 0, 1)).toHaveText('Dee <b>')
  await expect(bar.getByRole('status')).toHaveCount(0)
  await shift(4)
  await expect(bar.getByRole('status')).toHaveText('1marked')
  await expect(box(4)).toBeChecked()
  await shift(3)
  await expect(bar.getByRole('status')).toHaveText('2marked')
  // the same after the marks were cleared by hand
  await bar.getByRole('button', { name: 'Clear the marks' }).click()
  await expect(bar.getByRole('status')).toHaveCount(0)
  await shift(1)
  await expect(bar.getByRole('status')).toHaveText('1marked')
})

test('a page that is reloaded, and a result that is run again, are given back to the server', async ({ page }) => {
  const shown: string[] = [], back: string[] = []
  page.on('response', async (r) => { if (/\/(rows|exec)$/.test(r.url())) { const b = await r.json().catch(() => ({})); shown.push(...[b, ...(b.results ?? [])].flatMap((x) => x.resultId ?? [])) } })
  page.on('request', (r) => { if (r.method() === 'DELETE' && r.url().includes('/results/')) back.push(r.url().split('/').pop()!) })
  await connect(page)
  await item(page, 'customers').click()
  await expect(page.getByRole('grid', { name: 'Table data' }).getByRole('gridcell', { name: 'Ann', exact: true })).toBeVisible()
  await expect.poll(() => shown.length).toBe(1)
  for (const n of [2, 3]) {
    await page.evaluate(() => { window.dispatchEvent(new CustomEvent('manydb:action', { cancelable: true, detail: { action: 'reload_tab' } })) })
    await expect.poll(() => shown.length).toBe(n)
    await expect.poll(() => back).toEqual(shown.slice(0, n - 1)) // the one on screen stays
  }
  await runSQL(page, 'select * from customers')
  await expect.poll(() => shown.length).toBe(4)
  await page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()
  await expect.poll(() => shown.length).toBe(5)
  await expect.poll(() => back).toEqual([shown[0], shown[1], shown[3]])
})

test('a preview that is cancelled is given back to the server, one that is sent is not', async ({ page }) => {
  const made: string[] = [], back: string[] = []
  page.on('response', async (r) => { if (r.url().endsWith('/plan')) made.push((await r.json()).planId) })
  page.on('request', (r) => { if (r.method() === 'DELETE' && r.url().includes('/plans/')) back.push(r.url().split('/').pop()!) })
  await connect(page)
  await runSQL(page, 'create table if not exists previewed (id integer primary key, name text); insert or replace into previewed values (1, \'one\')')
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  await runSQL(page, 'select * from previewed')
  await page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: 'one', exact: true }).dblclick()
  const edit = page.getByRole('dialog', { name: 'Edit name' })
  await edit.getByRole('textbox', { name: 'Value of name' }).fill('uno')
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  const preview = async (n: number, button: string) => {
    await page.evaluate(() => { window.dispatchEvent(new CustomEvent('manydb:action', { cancelable: true, detail: { action: 'preview' } })) })
    const dialog = page.getByRole('dialog', { name: 'Send 1 statement?' })
    await expect(dialog).toBeVisible()
    await expect.poll(() => made.length).toBe(n)
    await page.waitForTimeout(100) // an open dialog keeps its preview
    expect(back).toEqual(made.slice(0, n - 1))
    await dialog.getByRole('button', { name: button, exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await preview(1, 'Cancel')
  await expect.poll(() => back).toEqual(made)
  await preview(2, 'Send changes')
  await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell', { name: 'uno', exact: true })).toBeVisible()
  expect(back).toEqual([made[0]])
})

test('changes on rows that the server has dropped stay, and are sent after the rows were read again', async ({ page }) => {
  await connect(page)
  await runSQL(page, 'create table if not exists dropped (id integer primary key, name text); insert or replace into dropped values (1, \'one\'), (2, \'two\')')
  await expect(page.getByRole('tab', { name: /^ok 2 insert/ })).toBeVisible()
  const change = async (grid: Locator, from: string, to: string) => {
    await grid.getByRole('gridcell', { name: from, exact: true }).dblclick()
    const edit = page.getByRole('dialog', { name: 'Edit name' })
    await edit.getByRole('textbox', { name: 'Value of name' }).fill(to)
    await edit.getByRole('button', { name: 'Save', exact: true }).click()
  }
  const once = () => page.route('**/plan', (r) => r.fulfill({ status: 400, json: { error: 'unknown or evicted result "x"; reload the table', evicted: true } }), { times: 1 })
  const said = page.getByText('The server no longer had these rows', { exact: false })
  await runSQL(page, 'select * from dropped')
  const result = page.getByRole('grid', { name: 'Query result' }).last(), send = page.getByRole('button', { name: 'Send changes (1 pending)', exact: true }).last()
  await change(result, 'one', 'uno')
  await once()
  let read = page.waitForResponse('**/exec')
  await send.click()
  await expect(said).toBeVisible()
  await read
  await expect(result.getByRole('gridcell', { name: 'uno', exact: true })).toBeVisible()
  await send.click()
  await expect(page.getByText('Changes sent', { exact: true })).toBeVisible()

  await item(page, 'dropped').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  await expect(grid.getByRole('gridcell', { name: 'uno', exact: true })).toBeVisible()
  await change(grid, 'two', 'due')
  await once()
  read = page.waitForResponse('**/rows')
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(said).toBeVisible()
  await read
  await expect(staged).toContainText('due')
  await staged.getByRole('button', { name: 'Send changes' }).click()
  await expect(staged).toHaveCount(0)
  await expect(grid.getByRole('gridcell', { name: 'due', exact: true })).toBeVisible()
})

test('a duplicated row holds the values of the original, also where the column has no type', async ({ page }) => {
  await connect(page)
  await runSQL(page, "CREATE TABLE untyped (id INTEGER PRIMARY KEY, v, t TEXT); INSERT INTO untyped VALUES (1, x'01ff', x'02ff'), (5, 42, 1.5)")
  await expect(page.getByRole('tablist', { name: 'Results' }).last().getByRole('tab').first()).toBeVisible()
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'untyped').click()
  const table = page.getByRole('grid', { name: 'Table data' })
  const send = async () => {
    await page.getByRole('button', { name: /^Send changes/ }).and(page.locator(':visible')).first().click()
    await expect(page.getByText('Changes sent').first()).toBeVisible()
  }
  for (const v of ['\\x01ff', '42']) {
    await table.getByRole('gridcell', { name: v, exact: true }).first().click()
    await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
  }
  await send()
  await runSQL(page, 'SELECT * FROM untyped') // the same from a query result
  const res = page.getByRole('grid', { name: 'Query result' }).last()
  await res.getByRole('gridcell', { name: '\\x01ff', exact: true }).first().click()
  await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).last().click()
  await send()
  await runSQL(page, "SELECT group_concat(quote(v) || quote(t), ' ') AS made FROM (SELECT * FROM untyped ORDER BY id)")
  await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell').first()).toHaveText("X'01FF'X'02FF' 42'1.5' X'01FF'X'02FF' 42'1.5' X'01FF'X'02FF'")
})

test('a duplicated row holds the values of the hidden columns too', async ({ page }) => {
  await connect(page)
  await runSQL(page, "CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT, note, raw TEXT, nil TEXT DEFAULT 'd', age INT); INSERT INTO people VALUES (1, 'ann', 42, x'01ff', NULL, 30), (2, 'bob', 'second', 'NULL', 'e', 31)")
  await expect(page.getByRole('tablist', { name: 'Results' }).last().getByRole('tab').first()).toBeVisible()
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'people').click()
  const table = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  await expect(table.getByRole('gridcell', { name: 'ann', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Columns/ }).and(page.locator(':visible')).first().click()
  for (const c of ['note', 'raw', 'nil']) {
    await page.getByRole('checkbox', { name: c, exact: true }).uncheck()
    await expect(table.getByRole('columnheader', { name: new RegExp(`^${c}`) })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  for (const v of ['ann', 'bob']) {
    await table.getByRole('gridcell', { name: v, exact: true }).first().click()
    await page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).first().click()
    await expect(table.getByRole('gridcell', { name: v, exact: true })).toHaveCount(2)
  }
  await expect(staged).toContainText('note = 42')
  await page.getByRole('button', { name: /^Send changes/ }).and(page.locator(':visible')).first().click()
  await expect(page.getByText('Changes sent').first()).toBeVisible()
  await runSQL(page, "SELECT group_concat(name || quote(note) || quote(raw) || quote(nil) || age, ' ') AS made FROM (SELECT * FROM people WHERE id > 2 ORDER BY id)")
  await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell').first()).toHaveText("ann42X'01FF'NULL30 bob'second''NULL''e'31")
})

test('a row duplicated in a query result holds the values of the columns that were not selected', async ({ page }) => {
  await connect(page)
  await runSQL(page, "CREATE TABLE team (id INTEGER PRIMARY KEY, name TEXT, note, raw TEXT, age INT); INSERT INTO team VALUES (1, 'ann', 42, x'01ff', 30), (2, 'bob', 'second', NULL, 31)")
  await expect(page.getByRole('tablist', { name: 'Results' }).last().getByRole('tab').first()).toBeVisible()
  await runSQL(page, 'SELECT id, name FROM team ORDER BY id')
  const grid = page.getByRole('grid', { name: 'Query result' }).last(), duplicate = page.getByRole('button', { name: /^Duplicate/ }).and(page.locator(':visible')).last()
  for (const v of ['ann', 'bob']) {
    await grid.getByRole('gridcell', { name: v, exact: true }).first().click()
    await duplicate.click()
    await expect(grid.getByRole('gridcell', { name: v, exact: true })).toHaveCount(2)
  }
  await expect(page.getByText('Duplicated with note, raw, age, which the result does not show').first()).toBeVisible()
  await page.getByRole('button', { name: /^(Send|Commit)/ }).and(page.locator(':visible')).last().click()
  const send = page.getByRole('dialog').getByRole('button', { name: 'Send changes' })
  if (await send.waitFor({ timeout: 3000 }).then(() => true, () => false)) await send.click()
  await expect(page.getByText('Changes sent').first()).toBeVisible()

  await page.route('**/whole', (r) => r.fulfill({ status: 500, json: { error: 'connection reset' } })) // nothing is copied when the rest cannot be read
  await grid.getByRole('gridcell', { name: 'ann', exact: true }).first().click()
  await duplicate.click()
  await expect(page.getByText('Not duplicated: connection reset').first()).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'ann', exact: true })).toHaveCount(2)
  await runSQL(page, "SELECT group_concat(name || quote(note) || quote(raw) || age, ' ') AS made FROM (SELECT * FROM team WHERE id > 2 ORDER BY id)")
  await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell').first()).toHaveText("ann42X'01FF'30 bob'second'NULL31")
})

test('a screen reader is told the cell of the cursor, its row and its column', async ({ page }) => {
  const grid = await wideResult(page), named = async () => { const id = await grid.getAttribute('aria-activedescendant'); return id === null ? null : page.locator(`[id="${id}"]`).evaluate((c) => {
    const head = c.closest('[role=grid]')!.querySelector(`[role=columnheader][aria-colindex="${c.getAttribute('aria-colindex')}"]`)
    return { text: c.textContent, selected: c.getAttribute('aria-selected'), row: c.closest('[role=row]')!.getAttribute('aria-rowindex'), col: head!.textContent, header: head!.closest('[role=row]')!.getAttribute('aria-rowindex') }
  }) }
  await expect(grid).not.toHaveAttribute('aria-activedescendant')
  await cell(grid, 0, 0).click()
  await expect(grid).toBeFocused()
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight')
  await expect.poll(named).toEqual({ text: '2_1', selected: 'true', row: '3', col: 'c1', header: '1' })
  await page.keyboard.press('End') // a column that was not in the page before
  await expect.poll(named).toEqual({ text: `2_${N - 1}`, selected: 'true', row: '3', col: `c${N - 1}`, header: '1' })
  // each row has as many cells before its first column as the header has: that is how a reader finds the header of a cell
  expect(await grid.evaluate((g) => [...g.querySelectorAll('[role=row]')].every((r) => r.children.length === g.querySelector('[role=row]')!.children.length))).toBe(true)
  await expect(grid).toHaveAttribute('aria-rowcount', '41')
  await grid.evaluate((g) => { g.scrollTop = 1e6 }) // the cursor's row leaves the page: no name of a cell that is not there
  await expect(grid).not.toHaveAttribute('aria-activedescendant')
  await page.keyboard.press('ArrowDown')
  await expect.poll(named).toMatchObject({ text: `3_${N - 1}`, row: '4' })
})

test('rows copied as CSV with Header are pasted without the line of names', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  await grid.getByRole('gridcell', { name: 'Ann', exact: true }).click()
  await grid.getByRole('gridcell', { name: 'Bob', exact: true }).click({ modifiers: ['Shift'] })
  await page.keyboard.press('Control+d'); await page.keyboard.press('Alt+c') // copy rows as…
  await page.getByRole('dialog', { name: 'Copy as' }).getByRole('button', { name: 'CSV with Header', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^id,name,email,city\n1,.*\n2,/)
  await expect(grid).toBeFocused()
  await page.keyboard.press('Control+d'); await page.keyboard.press('v') // paste rows
  await expect(staged).toBeVisible()
  await expect(grid.getByRole('gridcell', { name: 'Ann', exact: true })).toHaveCount(2)
  await expect(grid.getByRole('gridcell', { name: 'Bob', exact: true })).toHaveCount(2)
  await expect(grid.getByRole('gridcell', { name: 'name', exact: true })).toHaveCount(0)
})

test('the Json view of a page of large documents colours only what is near the view, and holds the text of all', async ({ page }) => {
  const doc = (i: number) => JSON.stringify({ _id: i, mark: `document-${i}`, items: Array.from({ length: 170 }, (_, n) => ({ n, text: 'item <b>', ok: true, none: null })) })
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) { s.caps.Document = true; delete s.refused?.show_json; delete s.refused?.show_tree }; await r.fulfill({ response: a, json: s }) })
  await page.route(/\/rows$/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), docs: Array.from({ length: 300 }, (_, i) => doc(i)) } }) })
  await connect(page)
  await item(page, 'customers').dblclick()
  await page.getByRole('button', { name: 'View', exact: true }).last().click()
  await page.getByRole('menuitemradio', { name: 'JSON' }).click()
  const view = page.locator('[data-ctx=json]'), docs = view.locator('pre')
  await expect(docs).toHaveCount(300)
  await expect(docs.first().locator('span').first()).toBeVisible()
  expect(await view.locator('span').count()).toBeLessThan(20_000) // all of them: 408,000
  expect(await view.evaluate((v) => v.textContent!.includes('"document-299"'))).toBe(true)

  await view.evaluate((v) => { v.scrollTop = v.scrollHeight })
  await expect(docs.last().locator('span').first()).toBeAttached()
  await expect(docs.first().locator('span')).toHaveCount(0) // the ones left behind go back to plain text
  // a selection that starts here keeps its ends while the page scrolls on
  await docs.last().evaluate((el) => { const s = getSelection()!; s.removeAllRanges(); s.setBaseAndExtent(el.querySelector('span')!.firstChild!, 1, el.previousElementSibling!.lastChild!, 0) })
  const text = () => page.evaluate(() => getSelection()!.toString())
  const before = await text()
  await view.evaluate((v) => { v.scrollTop = 0 })
  await expect(docs.first().locator('span').first()).toBeVisible()
  expect(await text()).toBe(before)
})

test('a sort the server refuses leaves the rows as they were, and a saved one does not lock the table', async ({ page }) => {
  // stands for InfluxQL, which sorts by time only, and CQL
  await page.route(/\/rows$/, (r) => (r.request().postDataJSON().sort.some((s: { Column: string }) => s.Column === 'city') ? r.fulfill({ status: 400, json: { error: 'this server cannot sort by city' } }) : r.fallback()))
  await connect(page)
  await item(page, 'customers').dblclick()
  const grid = page.getByRole('grid').last(), head = (name: string) => grid.getByRole('columnheader', { name })
  try {
    await expect(head('name')).not.toHaveAttribute('aria-sort')
    await head('name').click(); await expect(head('name')).toHaveAttribute('aria-sort', 'ascending')
    await head('name').click(); await expect(head('name')).toHaveAttribute('aria-sort', 'descending')
    await expect(cell(grid, 0, 1)).toHaveText('Dee <b>')
    await head('city').click()
    await expect(page.getByText('Not sorted by city: this server cannot sort by city')).toBeVisible()
    await expect(cell(grid, 0, 1)).toHaveText('Dee <b>')
    await expect(head('name')).toHaveAttribute('aria-sort', 'descending')

    const state = page.waitForRequest((r) => r.url().includes('/state/table') && r.method() === 'GET')
    await page.route(/\/state\/table\?/, async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), sort: [{ Column: 'city', Desc: false }] } }) })
    await page.reload(); await state
    const put = page.waitForRequest((r) => r.url().includes('/state/table') && r.method() === 'PUT' && Array.isArray(r.postDataJSON().sort))
    await expect(page.getByText('Not sorted by city: this server cannot sort by city')).toBeVisible()
    await expect(cell(grid, 0, 1)).toHaveText('Ann')
    expect((await put).postDataJSON().sort).toEqual([])
  } finally { // the next test finds the table without a sort
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  }
})

test('in forced colours the cursor, a changed cell, the open tab and table, and the highlighted entry can be told apart', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' })
  const line = (l: Locator) => l.evaluate((el) => { const s = getComputedStyle(el); return s.outlineStyle + ' ' + s.outlineWidth })
  await cell(grid, 0, 1).click()
  await page.keyboard.press('ArrowRight')
  expect(await line(cell(grid, 0, 2))).toBe('solid 3px') // the cursor
  expect(await line(cell(grid, 0, 1))).toBe('dashed 1px') // its row
  expect(await line(cell(grid, 1, 2))).toMatch(/^none/)
  await cell(grid, 2, 3).dblclick()
  await page.getByRole('dialog').getByRole('textbox').fill('Bergen')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cell(grid, 2, 3)).toHaveCSS('text-decoration-line', 'underline')
  await expect(cell(grid, 1, 3)).toHaveCSS('text-decoration-line', 'none')
  expect(await line(page.locator('[data-tabbar] > [aria-selected=true]'))).toBe('solid 2px')
  expect(await line(item(page, 'customers'))).toBe('solid 2px')
  expect(await line(item(page, 'orders'))).toMatch(/^none/)
  await page.getByRole('button', { name: /Open anything/ }).first().click()
  await page.keyboard.press('ArrowDown')
  expect(await line(page.getByRole('option', { selected: true }))).toBe('solid 2px')
  expect(await line(page.getByRole('option', { selected: false }).first())).toMatch(/^none/)
  await page.keyboard.press('Escape')
  await staged.getByRole('button', { name: 'Undo' }).click()
})

test('the documents of a page of large values are read when the JSON view or a copy of a row needs them', async ({ page }) => {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) { s.caps.Document = true; delete s.refused?.show_json; delete s.refused?.show_tree }; await r.fulfill({ response: a, json: s }) })
  const asked: string[] = []
  await page.route(/\/rows$/, async (r) => { // SQLite has no documents: they are played
    const q = r.request().postDataJSON(), a = await r.fetch(), page = await a.json()
    const docs = page.cells.map((c: (string | null)[]) => JSON.stringify({ id: Number(c[0]), name: c[1] })) // no email and no city: they only read as NULL
    asked.push(q.onlyDocs ? 'docs' : q.leaveLargeDocs ? 'page' : 'whole')
    await r.fulfill({ response: a, json: q.onlyDocs ? { docs: ['{"only":"docs"}'], cells: [], columns: [] } : q.leaveLargeDocs ? { ...page, docsLeft: true } : { ...page, docs } })
  })
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' })
  await expect(cell(grid, 1, 1)).toHaveText('Bob')
  expect(asked).toEqual(['page'])
  await cell(grid, 1, 1).click()
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Staged changes' })).toContainText('name = Bob')
  await expect(page.getByRole('region', { name: 'Staged changes' })).not.toContainText('email') // the document does not have the field
  expect(asked).toEqual(['page', 'whole'])
  await page.keyboard.press('Control+d'); await page.keyboard.press('Shift+J')
  await expect(page.locator('[data-ctx=json]')).toContainText('"only": "docs"')
  expect(asked).toEqual(['page', 'whole', 'docs'])
})

test('Delete stages the rows that show as selected, after every key and click that moves the cursor', async ({ page }) => {
  test.setTimeout(90_000)
  await connect(page)
  await runSQL(page, "drop table if exists moves; create table moves (id integer primary key, v text); insert into moves with recursive n(i) as (select 1 union all select i + 1 from n where i < 300) select i, 'v' || i from n")
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'moves').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), tray = page.getByRole('region', { name: 'Staged changes' })
  const at = (id: number) => grid.locator(`[data-rk='r["${id}"]']`), prefix = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  const start = async () => { // rows 67 to 69, with the cursor on 69
    await grid.evaluate((g) => { g.scrollTop = 26 * 60 })
    await at(67).locator('[data-c="1"]').click()
    await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowDown')
    await expect(grid.locator('[data-rk]:has([data-selected])')).toHaveCount(3)
  }
  const moves: [string, () => Promise<void>, number, number][] = [ // what moves the cursor, the row it is on then, and how many rows are selected
    ...([['ArrowDown', 70], ['j', 70], ['ArrowUp', 68], ['k', 68], ['ArrowLeft', 69], ['h', 69], ['ArrowRight', 69], ['l', 69], ['Home', 69], ['End', 69], ['PageDown', 89], ['PageUp', 49]] as const).map(([k, row]): [string, () => Promise<void>, number, number] => [k, () => page.keyboard.press(k), row, 1]),
    ['first row', () => prefix('ArrowUp'), 1, 1], ['last row', () => prefix('ArrowDown'), 300, 1],
    ['Shift+ArrowDown', () => page.keyboard.press('Shift+ArrowDown'), 70, 4], ['Shift+ArrowUp', () => page.keyboard.press('Shift+ArrowUp'), 68, 2], ['Shift+PageDown', () => page.keyboard.press('Shift+PageDown'), 89, 23],
    ['a click on a cell', () => at(72).locator('[data-c="1"]').click(), 72, 1], ['a click on a row number', () => at(72).getByRole('rowheader').click(), 72, 1],
  ]
  for (const [name, move, row, n] of moves) await test.step(name, async () => {
    await start()
    await move()
    await expect(at(row)).toHaveAttribute('aria-selected', 'true') // drawn, and
    await expect(at(row)).toBeInViewport({ ratio: 0.9 })
    await prefix('Delete')
    await expect(tray.locator('strong')).toHaveText(`${n}staged change${n === 1 ? '' : 's'}`)
    await expect(tray).toContainText(`remove id ${row}`)
    await prefix('z')
    await expect(tray).toHaveCount(0)
  })
  await test.step('the rows sent are gone, and no other', async () => {
    await start()
    await prefix('ArrowUp')
    await prefix('Delete')
    await tray.getByRole('button', { name: 'Send changes' }).click()
    await expect(tray).toHaveCount(0)
    await expect(at(1)).toHaveCount(0)
    await runSQL(page, "select count(*) || ' from ' || min(id) from moves")
    await expect(page.getByRole('grid', { name: 'Query result' }).last().getByRole('gridcell').first()).toHaveText('299 from 2')
  })
})

test('a row that is duplicated, pasted or added is shown, in a table and in a result', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await connect(page)
  await runSQL(page, "drop table if exists fresh; create table fresh (id integer primary key, v text); insert into fresh with recursive n(i) as (select 1 union all select i + 1 from n where i < 300) select i, 'v' || i from n; select id, v from fresh")
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  const prefix = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  const check = async (grid: Locator, keys: string[]) => {
    for (const k of keys) await test.step(k, async () => {
      await grid.evaluate((g) => { g.scrollTop = 0 })
      await cell(grid, 1, 1).click()
      await page.keyboard.press('Shift+ArrowDown')
      if (k === 'v') await page.evaluate(() => navigator.clipboard.writeText('901\tpasted\n902\tpasted too'))
      await prefix(k)
      const added = grid.locator('[data-rk^=n][aria-selected=true]')
      await expect(added).toHaveCount(1)
      await expect(added).toBeInViewport({ ratio: 0.9 })
      await expect(grid.locator('[data-rk^=r] [data-selected]')).toHaveCount(0) // the rows that were selected before are not any more
      await prefix('z')
      await expect(grid.locator('[data-rk^=n]')).toHaveCount(0)
    })
  }
  const result = page.getByRole('grid', { name: 'Query result' }).last()
  await page.getByRole('tab', { name: /select id, v from fresh/ }).click()
  await check(result, ['Shift+D', 'i'])
  await item(page, 'fresh').click()
  await check(page.getByRole('grid', { name: 'Table data' }), ['Shift+D', 'v', 'i'])
})

test('a new row stands under the row it was made on until it is sent, then where the order puts it, and the cursor goes with it', async ({ page }) => {
  await connect(page)
  await runSQL(page, "drop table if exists placed; create table placed (id text primary key, v text); insert into placed values ('a', 'one'), ('c', 'two'), ('e', 'three'); select id, v from placed order by id desc")
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  const prefix = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  const check = async (grid: Locator, order: (ids: string[]) => string[], key: string) => {
    const ids = () => grid.locator('[data-rk]').evaluateAll((l) => l.map((r) => (r.getAttribute('data-rk')![0] === 'n' ? '+' : '') + r.querySelector('[data-c="0"]')!.textContent))
    const on = grid.locator('[data-rk][aria-selected=true] [data-c="0"]'), [first, mid, last] = order(['a', 'c', 'e'])
    await expect.poll(ids).toEqual([first, mid, last])
    await cell(grid, 1, 0).click()
    await prefix('Shift+D'); await prefix('Shift+D') // and a copy of the copy
    await expect.poll(ids).toEqual([first, mid, `+${mid}`, `+${mid}`, last])
    await prefix('z')
    await expect.poll(ids).toEqual([first, mid, `+${mid}`, last])
    await expect(on).toHaveText(mid) // the cursor is back on the row above
    await cell(grid, 3, 0).click()
    await prefix('Shift+D') // the last row
    await expect.poll(ids).toEqual([first, mid, `+${mid}`, last, `+${last}`])
    await prefix('z')
    await cell(grid, 2, 0).dblclick()
    await page.getByRole('dialog').getByRole('textbox', { name: 'Value of id' }).fill(key)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await cell(grid, 2, 0).click()
    await page.getByRole('button', { name: /^Send changes/ }).and(page.locator(':visible')).last().click()
    await expect.poll(ids).toEqual(order(['a', 'c', 'e', key]))
    await expect(on).toHaveText(key)
  }
  await page.getByRole('tab', { name: /select id, v from placed/ }).click()
  await check(page.getByRole('grid', { name: 'Query result' }).last(), (l) => l.sort().reverse(), 'z')
  await runSQL(page, "delete from placed where id = 'z'")
  await item(page, 'placed').click()
  const table = page.getByRole('grid', { name: 'Table data' })
  await expect(cell(table, 2, 0)).toHaveText('e')
  await check(table, (l) => l.sort(), '0')
})

test('a theme with a colour for the selected cell: only the cursor\'s cell has it, with a ring in the text colour, and the rest of the row its tint', async ({ page }) => {
  await page.route('**/api/meta', async (r) => {
    const res = await r.fetch(), meta = await res.json(), theme = await (await page.request.get('/api/theme?name=Rose%20Pine%20Dawn')).json()
    await r.fulfill({ response: res, json: { ...meta, theme } })
  })
  await connect(page)
  await runSQL(page, "select 1 as a, null as b, 'x' as c")
  const grid = page.getByRole('grid', { name: 'Query result' }).last()
  const look = (c: number) => cell(grid, 0, c).evaluate((el) => { const s = getComputedStyle(el); return { ground: s.backgroundColor, text: s.color, ring: s.boxShadow.match(/([a-z]+\([^)]*\)) 0px 0px 0px 1\.5px inset/)?.[1] } })
  await cell(grid, 0, 0).click()
  await page.keyboard.press('ArrowRight')
  const accent = 'rgb(86, 148, 159)', ink = await page.locator('body').evaluate((b) => getComputedStyle(b).color)
  await expect.poll(() => look(1)).toEqual({ ground: accent, text: 'rgb(0, 0, 0)', ring: ink })
  for (const c of [0, 2]) {
    const l = await look(c)
    expect(l.ring).toBeUndefined()
    expect(l.text).toBe(ink)
    expect(l.ground).not.toBe(accent)
    expect(l.ground).not.toBe('rgba(0, 0, 0, 0)') // the row is marked
  }
})

test('the focus stays in the table when Undo, Discard all and Send changes go away', async ({ page }) => {
  await connect(page)
  await runSQL(page, "drop table if exists stay; create table stay (id integer primary key, v text); insert into stay values (1, 'one'), (2, 'two'), (3, 'three')")
  await page.getByRole('button', { name: 'Refresh the list' }).click()
  await item(page, 'stay').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), tray = page.getByRole('region', { name: 'Staged changes' }), undo = tray.getByRole('button', { name: /^Undo change/ })
  const prefix = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  const stage = async (n: number) => { await cell(grid, 0, 1).click(); for (let i = 0; i < n; i++) { await prefix('Delete'); await page.keyboard.press('ArrowDown') } await expect(undo).toHaveCount(n) }
  await grid.getByRole('gridcell', { name: 'one', exact: true }).click()
  await stage(3)
  await undo.nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(undo).toHaveCount(2)
  await expect(undo.nth(1)).toBeFocused() // the one that took its place
  await page.keyboard.press('Enter')
  await expect(undo).toHaveCount(1)
  await expect(undo.first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)
  await expect(grid).toBeFocused()
  await prefix('i') // a key of the grid
  await expect(undo).toHaveCount(1)
  await prefix('i')
  await tray.getByRole('button', { name: 'Discard all' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)
  await expect(grid).toBeFocused()

  await stage(1)
  await tray.getByRole('button', { name: 'Send changes' }).focus()
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)
  await expect(cell(grid, 0, 1)).toHaveText('two')
  await expect(grid).toBeFocused()
  await stage(1) // sent from the preview
  await tray.getByRole('button', { name: 'Preview SQL' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Send changes' }).focus()
  await page.keyboard.press('Enter')
  await expect(tray).toHaveCount(0)
  await expect(cell(grid, 0, 1)).toHaveText('three')
  await expect(grid).toBeFocused()
  await prefix('i')
  await expect(undo).toHaveCount(1)
  await prefix('z')

  // a control that is still there keeps the focus, and so does what the user went to
  await stage(1)
  await tray.getByRole('button', { name: 'Hide list' }).focus()
  await page.keyboard.press('Enter')
  await expect(tray.getByRole('button', { name: 'Show list' })).toBeFocused()
})

test('the chart key shows the chart and brings the rows back, with the focus; no key changes rows behind the chart', async ({ page }) => {
  await connect(page)
  await runSQL(page, "drop table if exists drawn; create table drawn (id integer primary key, v integer); insert into drawn values (1, 10), (2, 20); select id, v from drawn")
  await page.getByRole('tab', { name: /select id, v from drawn/ }).click()
  const grid = page.getByRole('grid', { name: 'Query result' }).last(), chart = page.getByRole('group', { name: 'Chart', exact: true }), bar = page.getByRole('toolbar', { name: 'Edit the result' })
  const prefix = async (k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
  await cell(grid, 0, 1).click()
  await prefix('g')
  await expect(chart).toBeFocused()
  await expect(chart.getByRole('img', { name: 'Bar chart' })).toBeVisible()
  for (const k of ['Delete', 'i', 'Shift+D', 'f']) await prefix(k)
  await expect(chart).toBeFocused()
  await prefix('g')
  await expect(chart).toHaveCount(0)
  await expect(grid).toBeFocused()
  await expect(bar.getByRole('button', { name: 'Send changes' })).toHaveText('Send changes') // nothing pending
  await expect(grid.locator('[data-rk]')).toHaveCount(2)

  await cell(grid, 1, 1).click()
  await prefix('Delete')
  await expect(bar).toContainText('(1 pending)')
  await bar.getByRole('button', { name: 'Undo' }).focus()
  await page.keyboard.press('Enter')
  await expect(grid).toBeFocused()
  await prefix('Delete')
  await bar.getByRole('button', { name: /^Send changes/ }).focus()
  await page.keyboard.press('Enter')
  await expect(grid.locator('[data-rk]')).toHaveCount(1)
  await expect(grid).toBeFocused()
})

test('a cancelled load leaves the rows of before, and what was asked for can be loaded again', async ({ page }) => {
  const asked: string[] = []
  let hold = false
  await page.route(/\/rows$/, async (r) => {
    asked.push(JSON.stringify(r.request().postDataJSON().filters.Filters.map((f: { Value: string }) => f.Value)))
    if (!hold) return r.continue()
  })
  await page.route(/\/processes$/, (r) => r.fulfill({ json: { supported: false } }))
  const cancel = async () => { await page.keyboard.press('Control+d'); await page.keyboard.press('Alt+x') }
  const grid = page.getByRole('grid').last(), note = page.getByText('The load was cancelled.')
  await connect(page)
  // the first load of a table: nothing to go back to
  hold = true
  await item(page, 'customers').click()
  await expect.poll(() => asked.length).toBe(1)
  await cancel()
  await expect(note).toBeVisible()
  await expect(page.getByText(/signal is aborted/)).toHaveCount(0)
  hold = false
  await page.getByRole('button', { name: 'Load again' }).click()
  await expect(grid.locator('[data-rk]')).toHaveCount(4)
  await expect(note).toHaveCount(0)
  // a filter: the rows stay and can be edited, the typed filter stays in the bar
  if (!(await page.getByRole('group', { name: 'Filters' }).count())) await page.getByRole('button', { name: /^Filter/ }).first().click()
  const value = page.getByRole('textbox', { name: 'Filter value' })
  hold = true
  await value.fill('3'); await value.press('Enter')
  await expect.poll(() => asked.at(-1)).toBe('["3"]')
  await cancel()
  await expect(note).toBeVisible()
  await expect(grid.locator('[data-rk]')).toHaveCount(4)
  await expect(value).toHaveValue('3')
  const n = asked.length
  await page.waitForTimeout(300)
  expect(asked.length).toBe(n) // going back reads nothing
  await cell(grid, 0, 1).dblclick()
  await expect(grid.locator('input, textarea').first()).toBeVisible()
  await page.keyboard.press('Escape')
  hold = false
  await value.press('Enter') // Apply, with the filter as it is
  await expect(grid.locator('[data-rk]')).toHaveCount(1)
  await expect(note).toHaveCount(0)
  // a reload that is cancelled: the same filter, applied again
  hold = true
  await page.keyboard.press('Control+d'); await page.keyboard.press('r')
  await expect.poll(() => asked.length).toBe(n + 2)
  await cancel()
  await expect(note).toBeVisible()
  await expect(grid.locator('[data-rk]')).toHaveCount(1)
  hold = false
  await page.getByRole('button', { name: 'Load again' }).click()
  await expect.poll(() => asked.length).toBe(n + 3)
  await expect(note).toHaveCount(0)
  await expect(grid.locator('[data-rk]')).toHaveCount(1)
})

test('a cell opened while the rows are read again says so, and can be edited when they are there', async ({ page }) => {
  await connect(page)
  await item(page, 'customers').click()
  const grid = page.getByRole('grid', { name: 'Table data' }), dialog = page.getByRole('dialog'), value = dialog.getByRole('textbox', { name: 'Value of name' })
  const name = (n: string) => grid.getByRole('gridcell', { name: n, exact: true })
  await expect(name('Bob')).toBeVisible()
  let change = (_: { cells: string[][] }) => {}, go = () => {}
  await page.route(/\/sessions\/[^/]+\/rows$/, async (r) => { const a = await r.fetch(), json = await a.json(); change(json); await new Promise<void>((ok) => { go = ok }); await r.fulfill({ response: a, json }) })
  const reload = async () => { const asked = page.waitForRequest(/\/rows$/); await page.getByRole('button', { name: 'Reload', exact: true }).first().click(); await asked }

  change = (j) => { j.cells.find((c) => c[1] === 'Bob')![1] = 'Bobby' } // somebody else changed it
  await reload()
  await name('Bob').dblclick()
  await expect(dialog.getByText('The rows are being read again.')).toBeVisible()
  await expect(value).toHaveValue('Bob')
  await expect(value).not.toBeEditable()
  await expect.poll(async () => { go(); return page.getByRole('dialog', { name: 'Edit name' }).count() }).toBe(1)
  await expect(value).toHaveValue('Bobby')
  await expect(value).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(grid).toBeFocused()

  // closed before the rows are there: it stays closed; asked for to look at only: it stays read only
  await reload()
  await name('Bobby').dblclick()
  await page.keyboard.press('Escape')
  await name('Ann').click({ modifiers: ['ControlOrMeta'] })
  await expect(value).toHaveValue('Ann')
  await expect(dialog.getByText('The rows are being read again.')).toHaveCount(0)
  await expect.poll(async () => { go(); return page.getByRole('button', { name: 'Add row', exact: true }).count() }).toBe(1)
  await expect(value).not.toBeEditable()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  change = (j) => { j.cells = j.cells.filter((c) => c[1] !== 'Bob') }
  await reload()
  await name('Bobby').dblclick()
  await expect(dialog.getByText('The rows are being read again.')).toBeVisible()
  await expect.poll(async () => { go(); return dialog.count() }).toBe(0)
  await expect(page.getByText('The row of that cell is not on the page any more')).toBeVisible()
})

test('the row details show and edit the row of a query result, also with two columns of one name', async ({ page }) => {
  await connect(page)
  await runSQL(page, 'SELECT o.id, c.id, c.name, o.total FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.id')
  const grid = page.getByRole('grid', { name: 'Query result' }).last(), pane = page.getByRole('region', { name: 'Row details' }).last()
  await grid.getByRole('gridcell', { name: 'Cy', exact: true }).click()
  await page.keyboard.press('Space')
  await expect(pane.locator('[data-value]')).toHaveText(['3', '3', 'Cy', '5'])
  await expect(pane.locator('[aria-current]')).toContainText('name')
  await page.keyboard.press('ArrowUp')
  await expect(pane.locator('[data-value]')).toHaveText(['2', '1', 'Ann', '20'])
  await expect(pane.getByRole('button', { name: /^Open / })).toHaveCount(0) // a join is not edited
  if (process.env.QA_SHOT) await page.screenshot({ path: process.env.QA_SHOT })
  await pane.getByRole('button', { name: 'Close' }).click()
  await expect(pane).toHaveCount(0)

  await runSQL(page, 'SELECT id, name FROM customers ORDER BY id')
  await grid.getByRole('gridcell', { name: 'Bob', exact: true }).click()
  await page.keyboard.press('Control+d')
  await page.keyboard.press('Space')
  await pane.getByText('Bob', { exact: true }).click()
  await pane.getByRole('textbox', { name: 'Value of name' }).fill('Bobby')
  await page.keyboard.press('Enter')
  await expect(grid.getByRole('gridcell', { name: 'Bobby', exact: true })).toHaveAttribute('data-edited', '')
  await page.getByRole('button', { name: /^Discard/ }).and(page.locator(':visible')).last().click()
  await expect(pane.locator('[data-value]')).toHaveText(['2', 'Bob'])
})
