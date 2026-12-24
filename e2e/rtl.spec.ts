import { expect, test, type Locator, type Page } from '@playwright/test'

// Right-to-left text: values and names keep their places in the statement around them, wherever a statement is read.

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

// inOrder: the texts stand from left to right in el, as they do in the text
const inOrder = async (el: Locator, texts: string[]) => {
  const xs = await el.evaluate((el, texts) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), at: { n: Text; i: number }[] = []
    let all = ''
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) for (let i = 0; i < n.length; i++) { at.push({ n, i }); all += n.data[i] }
    let from = 0
    return texts.map((t) => {
      const i = all.indexOf(t, from); if (i < 0) return -1
      from = i + t.length
      return Math.min(...at.slice(i, from).map(({ n, i }) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return r.getBoundingClientRect().left }))
    })
  }, texts)
  expect(xs).not.toContain(-1)
  expect(xs).toEqual([...xs].sort((a, b) => a - b))
}

const type = async (page: Page, sql: string) => {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  await page.locator('.cm-content').last().click()
  await page.keyboard.insertText(sql)
}
const run = (page: Page) => page.getByRole('toolbar', { name: 'Query toolbar' }).last().getByRole('button', { name: 'Run all' }).click()

test('right-to-left values and names keep their places in the editor, the staged changes and the preview', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click() // frozen, locked, masked, shop
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()

  await type(page, `insert into t values ('אמא', 'אבא'); select שם, גיל from t where שם = 5 and "الاسم" = 'דוד'`)
  const line = page.locator('.cm-line').last()
  await inOrder(line, ['אמא', 'אבא', 'שם', 'גיל', 'from', 'שם', '= 5', 'الاسم', 'דוד'])

  await type(page, `create table people_rtl (id integer primary key, "שם" text, "الاسم" text); insert into people_rtl values (1, 'דוד', 'علي 12, 5!')`)
  await run(page)
  await page.getByRole('treeitem', { name: 'people_rtl', exact: true }).last().click()
  const grid = page.getByRole('grid', { name: 'Table data' }), staged = page.getByRole('region', { name: 'Staged changes' }), editor = page.getByRole('dialog').getByRole('textbox')
  await grid.getByText('דוד', { exact: true }).dblclick()
  await editor.fill('משה \u202e7')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  for (const [c, v] of [[1, 'אמא'], [2, 'אבא']] as const) {
    await grid.locator('[data-rk^=n]').locator(`[data-c="${c}"]`).dblclick()
    await editor.fill(v)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  }
  const list = staged.locator('[title]').filter({ hasText: /=|on id/ })
  await inOrder(list.first(), ['שם', 'on id 1', 'דוד', 'משה'])
  await expect(list.first()).toContainText('<U+202E>') // drawn, not obeyed
  await inOrder(list.last(), ['שם', '=', 'אמא', 'الاسم', '=', 'אבא'])

  await staged.getByRole('button', { name: 'Preview SQL' }).click()
  const sql = page.getByRole('dialog').locator('pre')
  await inOrder(sql, ['UPDATE', 'שם', '=', 'משה', 'WHERE'])
  await expect(sql).toContainText('<U+202E>')
  const insert = (await sql.innerText()).split('\n').find((l) => l.startsWith('INSERT'))!
  expect(insert).toMatch(/שם.*الاسم.*אמא.*אבא/)
  await inOrder(sql, ['INSERT', 'שם', 'الاسم', 'VALUES', 'אמא', 'אבא'])
  await page.getByRole('button', { name: 'Send changes' }).last().click()
  await expect(staged).toHaveCount(0)
  await expect(grid.getByText('אמא', { exact: true })).toBeVisible()
  await grid.locator('[data-c="1"]').first().dblclick()
  await expect(editor).toHaveText('משה •7') // drawn as a dot, not obeyed
})

test('row details, the filter and the cell editor show a value as the grid does', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await type(page, `create table detail_rtl (id integer primary key, v text, "שם" text); insert into detail_rtl values (1, 'pay ' || char(8238) || '001' || char(8236) || ' to bob', '{"שם": "דוד כהן", "גיל": "לוי"}'), (2, 'عربي (1) x', 'a')`)
  await run(page)
  await page.getByRole('treeitem', { name: 'detail_rtl', exact: true }).last().click()
  const grid = page.getByRole('grid', { name: 'Table data' }), details = page.getByRole('region', { name: 'Row details' }), dialog = page.getByRole('dialog')
  const cell = (row: number, col: number) => grid.locator(`[data-c="${col}"]`).nth(row)
  await cell(0, 1).click()
  await page.keyboard.press('Control+d'); await page.keyboard.press('Space')
  const field = (n: number) => details.locator('[data-value]').nth(n)
  await expect(field(1)).toHaveText('pay <U+202E>001<U+202C> to bob')
  await inOrder(field(1), ['pay', '001', 'to bob'])
  await inOrder(field(2), ['שם', 'דוד', 'גיל', 'לוי'])
  await expect(details.locator('[aria-current=true]')).toContainText('pay')

  // it is not edited in the panel, whose text box would show 100
  await field(1).click()
  await expect(dialog.getByRole('textbox')).toHaveText('pay •001• to bob')
  await inOrder(dialog.getByRole('textbox'), ['pay', '001', 'to bob'])
  await dialog.getByRole('textbox').press('ControlOrMeta+End')
  await page.keyboard.type('!')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(field(1)).toHaveText('pay <U+202E>001<U+202C> to bob!') // the characters are still there
  await expect(details.locator('[data-edited]')).toHaveCount(1)

  await cell(0, 2).dblclick() // the raw view of a JSON text
  for (const line of [['שם', 'דוד'], ['גיל', 'לוי']]) await inOrder(dialog.getByRole('textbox'), line)
  await page.keyboard.press('Escape')

  await cell(1, 1).click()
  const at = (l: Locator) => l.evaluate((el) => { const n = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text, x = (i: number) => { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); return r.getBoundingClientRect().left }; return x(n.length - 1) < x(0) })
  expect([await at(cell(1, 1)), await at(field(1))]).toEqual([true, true]) // x, the last letter, stands left of the first
  await page.getByRole('button', { name: /^Filter/ }).first().click()
  await expect(page.getByLabel('Filter value')).toHaveAttribute('dir', 'auto')
})
