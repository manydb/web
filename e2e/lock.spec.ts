import { expect, test } from '@playwright/test'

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
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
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
  await page.getByRole('button', { name: 'Connect', exact: true }).nth(3).click()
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
