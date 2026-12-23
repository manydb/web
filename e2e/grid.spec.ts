import { expect, test, type Locator, type Page } from '@playwright/test'

// Wide results and tables: the grid draws only the columns near the view, and everything it does with columns has to work for the others too.

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

const item = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: true }).last()

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click() // frozen, locked, masked, shop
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
