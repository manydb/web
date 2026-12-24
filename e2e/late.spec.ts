// Answers that come late: what the user did since is not undone by the answer to an older question.
import { expect, test, type Page, type Route } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(3).click()
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
})
test.afterEach(async ({ page }) => { // the server holds a limited number of sessions
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.evaluate(async () => {
    const open: Record<string, string> = JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}')
    for (const sid of Object.values(open)) await fetch('/api/sessions/' + sid, { method: 'DELETE', headers: { Authorization: 'Bearer ' + (sessionStorage.getItem('manydb-token') ?? '') } }).catch(() => {})
  }).catch(() => {})
})
const press = async (page: Page, key: string) => { await page.keyboard.press('Control+d'); await page.keyboard.press(key) }

test('import: the preview of the file picked first does not stand under the name of the second', async ({ page }) => {
  await page.getByRole('treeitem', { name: 'customers', exact: true }).last().click()
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Import/ }).click()
  const dlg = page.getByRole('dialog', { name: 'Import into customers' }), field = dlg.getByLabel('File', { exact: true })
  let first: Route | undefined
  await page.route('**/import/preview', (r) => { if (first) return r.continue(); first = r })
  const pick = (name: string, who: string) => field.setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(`id,name\n9,${who}\n`) })
  await pick('a.csv', 'from a')
  await expect.poll(() => !!first).toBe(true)
  await pick('b.csv', 'from b')
  await expect(dlg.getByText('from b')).toBeVisible()
  const answered = page.waitForResponse('**/import/preview')
  await first!.continue(); await answered
  await page.waitForTimeout(200)
  await expect(dlg.getByText('from b')).toBeVisible()
  await expect(dlg.getByText('from a')).toHaveCount(0)
})

test('Beautify leaves a text alone that was changed before its answer came', async ({ page }) => {
  await page.getByRole('button', { name: 'New query', exact: true }).first().click()
  const editor = page.locator('.cm-content').last()
  await editor.click()
  await page.keyboard.insertText('select id,name from customers')
  let held: Route | undefined
  await page.route(/\/format$/, (r) => { held = r })
  await page.getByRole('button', { name: 'Beautify', exact: true }).click()
  await expect.poll(() => !!held).toBe(true)
  await editor.click()
  await page.keyboard.press('Home')
  await page.keyboard.insertText('explain ')
  await held!.continue()
  await expect(page.getByText('The text was changed meanwhile')).toBeVisible()
  await expect(editor).toHaveText('explain select id,name from customers')
})

test('a new chat is not written over the one that was still being saved', async ({ page }) => {
  // the provider and the store of the chats are played
  const chats: Record<string, string[]> = {}
  let n = 0, first: (() => void) | undefined
  await page.route(/\/assistant\/stream$/, (r) => { const said = r.request().postDataJSON().messages.at(-1).content; return r.fulfill({ contentType: 'text/event-stream', body: `event: done\ndata: ${JSON.stringify({ reply: `answer to ${said}`, blocks: [] })}\n\n` }) })
  await page.route(/\/chats$/, async (r) => { if (r.request().method() !== 'POST') return r.fulfill({ json: [] }); const ID = `c${++n}`; if (n === 1) await new Promise<void>((ok) => { first = ok }); await r.fulfill({ json: { ID } }) })
  await page.route(/\/chats\/c\d$/, (r) => { const b = r.request().postDataJSON(); chats[b.ID] = b.Messages.map((m: { Content: string }) => m.Content); return r.fulfill({ json: {} }) })
  await press(page, 'Shift+A')
  const box = page.getByRole('textbox', { name: 'Message' })
  const ask = async (t: string) => { await box.fill(t); await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect(page.getByText(`answer to ${t}`)).toBeVisible() }
  await ask('one')
  await expect.poll(() => !!first).toBe(true)
  await page.getByRole('button', { name: 'New chat' }).click()
  first!()
  await expect.poll(() => chats.c1).toEqual(['one', 'answer to one'])
  await ask('two')
  await expect.poll(() => chats.c2).toEqual(['two', 'answer to two'])
  expect(chats.c1).toEqual(['one', 'answer to one'])
})
