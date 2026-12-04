import { expect, test } from '@playwright/test'

test('window overview preserves editor history, restores minimized notes and returns focus without duplicating applications', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  const text = notes.getByRole('textbox', { name: 'Text', exact: true })
  await text.fill('A draft that stays here')
  await notes
    .getByRole('button', { name: 'Minimize Notes', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Open Code Editor', exact: true })
    .click()
  const editor = page.getByRole('region', { name: 'Code Editor window' })
  const code = editor.locator('.cm-content[contenteditable="true"]')
  await code.fill('const answer = 42')
  await code.press('End')
  await code.pressSequentially(';')
  await page.keyboard.press('Control+Alt+KeyO')
  const overview = page.getByRole('dialog', { name: 'Window overview' })
  await expect(overview).toBeVisible()
  await expect(
    overview.getByRole('group', { name: 'Open windows' }).getByRole('button'),
  ).toHaveCount(2)
  const restore = overview.getByRole('button', {
    name: 'Restore Notes',
    exact: true,
  })
  await restore.focus()
  await restore.press('Enter')
  await expect(overview).toHaveCount(0)
  await expect(text).toBeFocused()
  await expect(text).toHaveValue('A draft that stays here')
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Windows', exact: true }).click()
    await overview
      .getByRole('button', { name: 'Switch to Code Editor', exact: true })
      .click()
    await expect(code).toBeFocused()
  }
  await code.press('ControlOrMeta+z')
  await expect(code).toHaveText('')
  await code.press('ControlOrMeta+Shift+z')
  await expect(code).toHaveText('const answer = 42;')
  await expect(
    page.getByRole('region', { name: 'Code Editor window' }),
  ).toHaveCount(1)
  await page.keyboard.press('Control+Alt+Backquote')
  await expect(text).toBeFocused()
})

test('show desktop returns the original visible group and geometry while leaving previously minimized windows hidden', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await notes
    .getByRole('button', { name: 'Minimize Notes', exact: true })
    .click()
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  const files = page.getByRole('region', { name: 'Files window' })
  const original = await files.boundingBox()
  await page.getByRole('button', { name: 'Open Terminal', exact: true }).click()
  const terminal = page.getByRole('region', { name: 'Terminal window' })
  const command = terminal.getByRole('textbox', {
    name: 'Command',
    exact: true,
  })
  await command.fill('echo unfinished')
  await page.keyboard.press('Control+Alt+KeyD')
  await expect(files).toBeHidden()
  await expect(terminal).toBeHidden()
  await expect(notes).toBeHidden()
  await page
    .getByRole('button', { name: 'Restore windows', exact: true })
    .click()
  await expect(command).toBeFocused()
  await expect(command).toHaveValue('echo unfinished')
  await expect(files).toBeVisible()
  expect(await files.boundingBox()).toEqual(original)
  await expect(notes).toBeHidden()
  await page.getByRole('button', { name: 'Show desktop', exact: true }).click()
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Restore windows', exact: true }),
  ).toHaveCount(0)
  await expect(terminal).toBeHidden()
})

test('compact overview supports keyboard selection, scroll and modal protection in both themes', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Windows', exact: true }).click()
  const overview = page.getByRole('dialog', { name: 'Window overview' })
  await expect(overview.getByText('A clear workspace')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Windows', exact: true }),
  ).toBeFocused()
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await notes
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('protected draft')
  await notes.getByRole('button', { name: 'Save', exact: true }).click()
  const save = page.getByRole('dialog', { name: 'Save as', exact: true })
  await page.keyboard.press('Control+Alt+KeyO')
  await page.keyboard.press('Control+Alt+KeyD')
  await expect(overview).toHaveCount(0)
  await expect(save).toBeVisible()
  await save.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'KeyO',
        ctrlKey: true,
        altKey: true,
        isComposing: true,
        bubbles: true,
      }),
    ),
  )
  await expect(overview).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Running applications' })
    .getByRole('button', { name: 'Files', exact: true })
    .click()
  for (const theme of ['light', 'dark']) {
    await page
      .getByRole('combobox', { name: 'Appearance', exact: true })
      .selectOption(theme)
    await page.getByRole('button', { name: 'Windows', exact: true }).click()
    await expect(overview).toBeVisible()
    const first = overview.getByRole('button', {
      name: 'Switch to Files',
      exact: true,
    })
    await expect(first).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(
      overview.getByRole('button', { name: 'Switch to Notes', exact: true }),
    ).toBeFocused()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
    expect(
      await overview.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath(`overview-${theme}-compact.png`),
    })
    await page.keyboard.press('Escape')
  }
})

test('overview handles ten windows with keyboard navigation and a minimized draft without extra app instances', async ({
  page,
}) => {
  await page.goto('/')
  const launcher = page.getByRole('button', { name: 'Open Notes', exact: true })
  const windows = page.getByRole('region', { name: 'Notes window' })
  for (let index = 0; index < 10; index++) {
    await launcher.focus()
    await launcher.press('Enter')
    await expect(windows).toHaveCount(index + 1)
  }
  await windows
    .first()
    .getByRole('textbox', { name: 'Text', exact: true })
    .focus()
  await windows
    .first()
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('Ten-window draft')
  const minimize = windows
    .first()
    .getByRole('button', { name: 'Minimize Notes', exact: true })
  await minimize.focus()
  await minimize.press('Enter')
  await page.getByRole('button', { name: 'Windows', exact: true }).click()
  const overview = page.getByRole('dialog', { name: 'Window overview' })
  const cards = overview
    .getByRole('group', { name: 'Open windows' })
    .getByRole('button')
  await expect(cards).toHaveCount(10)
  await page.keyboard.press('End')
  await expect(cards.last()).toBeFocused()
  await page.keyboard.press('Home')
  await expect(cards.first()).toBeFocused()
  await overview
    .getByRole('button', { name: 'Restore Notes', exact: true })
    .click()
  await expect(windows).toHaveCount(10)
  await expect(
    windows.first().getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue('Ten-window draft')
  await expect(
    windows.first().getByRole('textbox', { name: 'Text', exact: true }),
  ).toBeFocused()
})
