import { expect, test, type Page } from '@playwright/test'

const editors = (page: Page) => page.locator('.cm-content')
const stored = (page: Page) => page.evaluate(async () => ((await (await fetch('/api/state/tabs?conn=masked')).json()) as { text?: string }[]).map((t) => t.text ?? ''))
const open = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Connect to / }).nth(2).click() // masked
  await expect(page.getByRole('treeitem', { name: 'customers', exact: true }).last()).toBeVisible()
}

test('two browsers on one connection keep the SQL of both for the next session', async ({ browser }) => {
  const [a, b, c] = await Promise.all([0, 1, 2].map(async () => (await browser.newContext()).newPage()))
  await a.goto('/')
  await a.evaluate(() => fetch('/api/state/tabs?conn=masked', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ kind: 'sql', text: 'select 1 -- draft' }]) }))
  for (const p of [a, b]) { await open(p); await expect(editors(p)).toHaveText('select 1 -- draft') }
  const add = async (p: Page, text: string) => { await editors(p).first().click(); await p.keyboard.press('ControlOrMeta+End'); await p.keyboard.insertText(text) }
  await add(a, ' finished')
  await expect.poll(() => stored(a)).toEqual(['select 1 -- draft finished'])
  await b.getByRole('button', { name: 'New query', exact: true }).first().click() // its editors are saved, and the first one did not change
  await b.waitForTimeout(1500)
  expect(await stored(a)).toEqual(['select 1 -- draft finished'])
  await b.getByRole('tab', { name: /Query 1/ }).click()
  await add(b, ' of b')
  await expect.poll(() => stored(a)).toEqual(['select 1 -- draft finished', 'select 1 -- draft of b'])
  await a.reload()
  await add(a, ' again')
  await expect.poll(() => stored(a)).toEqual(['select 1 -- draft finished again', 'select 1 -- draft of b'])
  await open(c)
  await expect(editors(c)).toHaveCount(2)
  for (const p of [a, b, c]) await p.context().close()
})
