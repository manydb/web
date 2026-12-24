import { expect, test } from '@playwright/test'

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

test('Run all runs the selection when there is one, and says so first', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect to locked' }).click()
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const bar = page.getByRole('toolbar', { name: 'Query toolbar' }), results = page.getByRole('grid', { name: 'Query result' })
  const sent: string[] = []
  page.on('request', (r) => { if (/\/exec(\/stream)?$/.test(new URL(r.url()).pathname)) sent.push(r.postDataJSON().text) })
  await page.locator('.cm-content:visible').click()
  await page.keyboard.insertText('select 11;\nselect 22;')
  await expect(bar.getByRole('button', { name: 'Run all', exact: true })).toBeVisible()
  await page.keyboard.press('Shift+Home')
  await expect(bar.getByRole('button', { name: 'Run', exact: true })).toHaveAttribute('title', /^Run the selection/)
  await bar.getByRole('button', { name: 'Run selection', exact: true }).click()
  await expect(results.getByRole('gridcell')).toHaveText('22')
  // the button is used without losing the selection, and goes back with it
  await page.locator('.cm-content:visible').focus()
  await page.keyboard.press('End')
  await bar.getByRole('button', { name: 'Run all', exact: true }).click()
  await expect(results.getByRole('gridcell').first()).toBeVisible()
  await expect.poll(() => sent).toEqual(['select 22;', 'select 11;\nselect 22;'])
})
