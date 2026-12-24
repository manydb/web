import { expect, test, type Page } from '@playwright/test'

// Lists that the arrow keys and the pointer both move through: a resting pointer does not take the highlight back when the list scrolls under it.

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

const at = (page: Page, list: string) => page.getByRole('listbox', { name: list }).getByRole('option').evaluateAll((l) => l.findIndex((o) => o.getAttribute('aria-selected') === 'true'))

async function walk(page: Page, list: string) {
  const options = page.getByRole('listbox', { name: list }).getByRole('option'), from = await at(page, list)
  for (let i = 1; i <= 30; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(40) // the browser tells the page about what scrolled under the pointer a little later
    expect(await at(page, list)).toBe(from + i)
  }
  // moved, the pointer takes the highlight, and the keys go on from there
  const seen = await options.evaluateAll((l) => { const b = l[0].parentElement!.getBoundingClientRect(); return l.findIndex((o) => o.getBoundingClientRect().top > b.top + 40) })
  const b = (await options.nth(seen).boundingBox())!
  await page.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 3 })
  await expect.poll(() => at(page, list)).toBe(seen)
  await page.keyboard.press('ArrowDown')
  expect(await at(page, list)).toBe(seen + 1)
}

test('Open anything: the arrow keys go on while the pointer rests on the list', async ({ page }) => {
  await page.route(/\/api\/sessions\/[^/]+\/objects(\?|$)/, (r) => r.fulfill({ json: Array.from({ length: 80 }, (_, i) => ({ Schema: '', Name: 't_' + i, Kind: 'table', Detail: '' })) }))
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem').first()).toBeVisible()
  await page.mouse.move(640, 400)
  await page.keyboard.press('Control+d'); await page.keyboard.press('p')
  await expect(page.getByRole('option').first()).toBeVisible()
  await walk(page, 'Results')
})

test('the theme browser: the arrow keys go on while the pointer rests on the list', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem').first()).toBeVisible()
  await page.keyboard.press('Control+d'); await page.keyboard.press(',')
  await page.getByRole('dialog').getByRole('button', { name: /^theme$/i }).click()
  await page.getByText('Browse…').click()
  const b = (await page.getByRole('listbox', { name: 'Themes' }).boundingBox())!
  await page.mouse.move(b.x + 60, b.y + b.height / 2)
  await walk(page, 'Themes')
})
