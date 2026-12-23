import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 375, height: 760 } })

test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})

test('on a phone the header stays on one line, tabs show their numbers and the last one can be closed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
  const add = page.getByRole('button', { name: 'New query tab' })
  await expect(add).toBeVisible()
  // the test server's names are short: the page is given a long one
  await page.locator('[title$=": switch connection"] .truncate').evaluate((el) => { el.textContent = 'analytics-warehouse-production-eu' })
  const menu = (await page.getByRole('button', { name: 'Menu', exact: true }).boundingBox())!
  expect(menu.y).toBeLessThan(40)
  expect(menu.x + menu.width).toBeLessThanOrEqual(375)
  for (let i = 0; i < 4; i++) await add.click()
  const names = page.locator('[data-tabbar] [role=tab] > span:first-child')
  expect(await names.evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).length)).toBe(0)
  const n = await names.count() // the workspace may have restored tabs of an earlier test
  await page.locator('[data-tabbar] [role=tab]').last().getByRole('button', { name: /^Close/ }).click()
  await expect(names).toHaveCount(n - 1)
})
