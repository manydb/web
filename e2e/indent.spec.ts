import { expect, test } from '@playwright/test'

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => { for (const sid of Object.values(JSON.parse(sessionStorage.getItem('manydb-open') ?? '{}'))) await fetch('/api/sessions/' + sid, { method: 'DELETE' }) }).catch(() => {})
})

for (const [indent, width, unit] of [['spaces', 4, '    '], ['spaces', 3, '   '], ['tabs', 2, '\t']] as const) {
  test(`Tab and a new line after a bracket write the indent of the settings: ${indent} ${width}`, async ({ page }) => {
    await page.route('**/api/meta', async (route) => {
      const r = await route.fetch(), m = await r.json()
      m.editor = { ...m.editor, indent, indentWidth: width }
      await route.fulfill({ response: r, json: m })
    })
    await page.goto('/')
    await page.getByRole('button', { name: /^Connect to / }).first().click()
    await page.getByRole('button', { name: 'New query', exact: true }).first().click()
    const editor = page.locator('.cm-content:visible'), text = () => editor.evaluate((e) => [...e.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'))
    await editor.click()
    await page.keyboard.press('Tab')
    await page.keyboard.type('x (')
    await page.keyboard.press('Enter')
    await page.keyboard.type('y')
    expect(await text()).toBe(`${unit}x (\n${unit}${unit}y\n${unit})`)
    expect(await editor.evaluate((e) => getComputedStyle(e).tabSize)).toBe(String(width))
  })
}
