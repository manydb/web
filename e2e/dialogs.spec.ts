// The dialogs as they stand on the page: what is said is not covered by the button row, and at phone width nothing is cut off.
import { expect, test, type Page } from '@playwright/test'

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

async function connect(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
}
const key = async (page: Page, k: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(k) }
const anything = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Open anything', exact: true }).first().click()
  await page.keyboard.insertText(label)
  await page.getByRole('option', { name: label }).first().click()
}
// a server with accounts and processes is played: the test server is SQLite, which has neither
async function played(page: Page) {
  await page.route(/\/api\/sessions(\/[^/?]+)?$/, async (r) => { const a = await r.fetch(); if (r.request().method() === 'DELETE' || !a.ok()) return r.fulfill({ response: a }); const s = await a.json(); if (s.caps) Object.assign(s.caps, { Users: true, ProcessList: true }); await r.fulfill({ response: a, json: s }) })
  await page.route(/\/users$/, (r) => r.fulfill({ json: { supported: true, users: [{ Name: 'reporting_readonly', Host: '%', Attrs: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'], Grants: [{ Object: 'shop.customers', Privs: ['SELECT', 'INSERT', 'UPDATE'] }] }] } }))
  await page.route(/\/processes$/, (r) => r.fulfill({ json: { supported: true, processes: [{ id: '4711', user: 'reporting_readonly', db: 'warehouse', state: 'idle in transaction', elapsedMs: 1200, query: 'SELECT country, count(*) FROM orders JOIN customers ON customers.id = orders.customer_id GROUP BY country' }] } }))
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
  await page.getByRole('dialog', { name: 'Kill process 4711?' }).getByRole('button', { name: 'Kill', exact: true }).click()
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
