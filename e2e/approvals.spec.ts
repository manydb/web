// The MCP approval sheet. The requests are played: a waiting one is an entry of GET /api/mcp/approvals, as internal/web/mcp.go lists it.
import { expect, test, type Page } from '@playwright/test'

type Waiting = { id: string; token: string; connection: string; sql: string }
async function played(page: Page) {
  const waiting: Waiting[] = [], answers: { id: string; approve: boolean }[] = []
  await page.route('**/api/mcp/approvals', (r) => r.fulfill({ json: waiting }))
  await page.route('**/api/mcp/approvals/*', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').pop()!, i = waiting.findIndex((w) => w.id === id)
    if (i < 0) return r.fulfill({ status: 400, json: { error: 'no such pending approval (answered or timed out)' } })
    waiting.splice(i, 1)
    answers.push({ id, approve: r.request().postDataJSON().approve })
    return r.fulfill({ json: null })
  })
  return { answers, ask: (id: string, sql: string) => { waiting.push({ id, token: 'agent', connection: 'shop', sql }) }, forget: () => { waiting.length = 0 } }
}
const sheet = (page: Page) => page.getByRole('dialog', { name: 'MCP client wants to run a statement' })

test('the connections page and the SQL viewer show a waiting request, which can be answered there', async ({ page }) => {
  const mcp = await played(page)
  await page.goto('/')
  await expect(page.getByText('4 connections')).toBeVisible()
  mcp.ask('a', 'update customers set name = 1')
  await expect(sheet(page)).toContainText('update customers set name = 1')
  await page.waitForTimeout(800) // answers are taken once the sheet has been there for a moment
  await sheet(page).getByRole('button', { name: 'Approve' }).click()
  await expect(sheet(page)).toBeHidden()
  await page.goto('/sql')
  mcp.ask('b', 'delete from customers')
  await expect(sheet(page)).toContainText('delete from customers')
  await page.waitForTimeout(800)
  await sheet(page).getByRole('button', { name: 'Deny' }).click()
  await expect(sheet(page)).toBeHidden()
  expect(mcp.answers).toEqual([{ id: 'a', approve: true }, { id: 'b', approve: false }])
})

test('an answer that comes too late says so', async ({ page }) => {
  const mcp = await played(page)
  await page.goto('/')
  mcp.ask('a', 'update customers set name = 1')
  await expect(sheet(page)).toBeVisible()
  await page.waitForTimeout(800)
  mcp.forget()
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Deny')?.click()) // at once: the sheet goes with the next look at the list
  await expect(page.getByRole('dialog', { name: 'Your answer was not used' })).toContainText('no such pending approval')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a sheet that opens while the user types takes none of the keys as an answer', async ({ page }) => {
  const mcp = await played(page)
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
  await page.keyboard.press('Control+d'); await page.keyboard.press('e')
  const editor = page.locator('.cm-content').last()
  await editor.click()
  mcp.ask('a', 'update customers set name = 1')
  // on past the 700 ms after the sheet opened: Space, Enter, Escape and Tab are all keys of the editor
  for (let n = 0, seen = 0; seen < 24 && n < 200; n++) {
    await page.keyboard.press(['a', 'Space', 'b', 'Enter', 'c', 'Escape', 'd', 'Tab', 'Space'][n % 9])
    await page.waitForTimeout(60)
    if (await sheet(page).isVisible()) seen++
  }
  await expect(sheet(page)).toBeVisible()
  expect(mcp.answers).toEqual([])
  // the typing has stopped: Esc denies, and the focus goes back to where it was
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toBeHidden()
  expect(mcp.answers).toEqual([{ id: 'a', approve: false }])
  await expect(editor).toBeFocused()
  // nobody types: still no button has the focus, so Space and Enter answer nothing; Tab goes to Close, then Deny, then Approve
  mcp.ask('b', 'delete from customers')
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page)).toBeFocused()
  await page.waitForTimeout(800)
  await page.keyboard.press('Space'); await page.keyboard.press('Enter')
  await expect(sheet(page)).toBeVisible()
  expect(mcp.answers).toHaveLength(1)
  await sheet(page).getByRole('button', { name: 'Approve' }).press('Enter')
  await expect(sheet(page)).toBeHidden()
  expect(mcp.answers[1]).toEqual({ id: 'b', approve: true })
})
