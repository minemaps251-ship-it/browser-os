import { expect, test } from '@playwright/test'

test('Notes persists a separate recovery draft after reload and restores a new copy without replacing the saved file', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  const files = page.getByRole('region', { name: 'Files window' })
  await files.getByRole('button', { name: 'Upload', exact: true }).click()
  const upload = page.getByRole('dialog', { name: 'Upload text file' })
  await upload.getByLabel('File from computer').setInputFiles({
    name: 'original.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('saved original'),
  })
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload).toHaveCount(0)
  await files.getByRole('button', { name: 'Open', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await notes
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('Несохранённый черновик 🌍\nsecond line')
  await expect(
    notes.getByText('Recovery draft saved locally. The file still needs Save.'),
  ).toBeVisible()
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page
    .getByRole('button', { name: 'Review saved drafts', exact: true })
    .click()
  const recovery = page.getByRole('dialog', { name: 'Saved recovery drafts' })
  await recovery
    .getByRole('list', { name: 'Saved drafts' })
    .getByRole('button')
    .first()
    .click()
  await expect(
    recovery.getByRole('textbox', { name: 'Recovery draft', exact: true }),
  ).toHaveValue('Несохранённый черновик 🌍\nsecond line')
  await expect(
    recovery.getByRole('textbox', { name: 'Current saved file', exact: true }),
  ).toHaveValue('saved original')
  await recovery
    .getByRole('button', { name: 'Save recovered copy…', exact: true })
    .click()
  const save = page.getByRole('dialog', { name: 'Save as', exact: true })
  await expect(save.getByRole('textbox', { name: 'File name' })).toHaveValue(
    'original.recovered.txt',
  )
  await save.getByRole('button', { name: 'Save file', exact: true }).click()
  await expect(recovery).toHaveCount(0)
  const restored = page.getByRole('region', { name: 'Notes window' })
  await expect(
    restored.getByRole('heading', { name: 'original.recovered.txt' }),
  ).toBeVisible()
  await expect(
    restored.getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue('Несохранённый черновик 🌍\nsecond line')
  await restored
    .getByRole('button', { name: 'Close Notes', exact: true })
    .click()
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  await files
    .getByRole('button', { name: 'Select file original.txt', exact: true })
    .click()
  await files.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue('saved original')
  await page
    .getByRole('button', { name: 'Review saved drafts', exact: true })
    .click()
  await expect(
    recovery.getByRole('list', { name: 'Saved drafts' }).getByRole('button'),
  ).toHaveCount(1)
})

test('inactive Editor tab drafts survive reload and can be inspected and deleted explicitly on a compact viewport', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/')
  await page
    .getByRole('button', { name: 'Open Code Editor', exact: true })
    .click()
  const editor = page.getByRole('region', { name: 'Code Editor window' })
  const code = editor.locator('.cm-content[contenteditable="true"]')
  await code.fill('first inactive draft')
  await editor.getByRole('button', { name: 'New tab', exact: true }).click()
  await code.fill('second active draft')
  await expect(
    editor.getByText(
      'Recovery draft saved locally. The file still needs Save.',
    ),
  ).toBeVisible()
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page
    .getByRole('button', { name: 'Review saved drafts', exact: true })
    .click()
  const recovery = page.getByRole('dialog', { name: 'Saved recovery drafts' })
  const drafts = recovery
    .getByRole('list', { name: 'Saved drafts' })
    .getByRole('button')
  await expect(drafts).toHaveCount(2)
  const seen: string[] = []
  for (let index = 0; index < 2; index++) {
    await drafts.nth(index).click()
    seen.push(
      await recovery
        .getByRole('textbox', { name: 'Recovery draft', exact: true })
        .inputValue(),
    )
  }
  expect(seen.sort()).toEqual(['first inactive draft', 'second active draft'])
  await recovery
    .getByRole('button', { name: 'Save recovered copy…', exact: true })
    .scrollIntoViewIfNeeded()
  await page.screenshot({
    path: testInfo.outputPath('draft-recovery-compact.png'),
  })
  await recovery
    .getByRole('button', { name: 'Delete draft', exact: true })
    .click()
  await recovery
    .getByRole('button', { name: 'Keep draft', exact: true })
    .click()
  await expect(drafts).toHaveCount(2)
  await recovery
    .getByRole('button', { name: 'Delete draft', exact: true })
    .click()
  await recovery
    .getByRole('button', { name: 'Confirm delete draft', exact: true })
    .click()
  await expect(drafts).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.reload()
  await page
    .getByRole('button', { name: 'Review saved drafts', exact: true })
    .click()
  await expect(drafts).toHaveCount(1)
})

test('aborted draft writes report failure, retry commits, and stale deletion cannot erase a newer draft from another tab', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      const request =
        key === undefined
          ? original.call(this, value)
          : original.call(this, value, key)
      if (
        this.name === 'settings' &&
        typeof value?.key === 'string' &&
        value.key.startsWith('draft:')
      ) {
        IDBObjectStore.prototype.put = original
        const transaction = this.transaction
        request.addEventListener('success', () => transaction.abort(), {
          once: true,
        })
      }
      return request
    }
  })
  const input = notes.getByRole('textbox', { name: 'Text', exact: true })
  await input.fill('first draft')
  await expect(notes.getByRole('alert')).toContainText(
    'storage was interrupted',
  )
  await expect(input).toHaveValue('first draft')
  await notes
    .getByRole('button', { name: 'Retry recovery draft', exact: true })
    .click()
  await expect(
    notes.getByText('Recovery draft saved locally. The file still needs Save.'),
  ).toBeVisible()
  const other = await context.newPage()
  try {
    await other.goto('/')
    await other
      .getByRole('button', { name: 'Review saved drafts', exact: true })
      .click()
    const recovery = other.getByRole('dialog', {
      name: 'Saved recovery drafts',
    })
    const drafts = recovery
      .getByRole('list', { name: 'Saved drafts' })
      .getByRole('button')
    await drafts.first().click()
    await expect(
      recovery.getByRole('textbox', { name: 'Recovery draft', exact: true }),
    ).toHaveValue('first draft')
    await input.fill('newer draft kept safely')
    await expect(
      notes.getByText(
        'Recovery draft saved locally. The file still needs Save.',
      ),
    ).toBeVisible()
    await recovery
      .getByRole('button', { name: 'Delete draft', exact: true })
      .click()
    await recovery
      .getByRole('button', { name: 'Confirm delete draft', exact: true })
      .click()
    await expect(recovery.getByRole('alert')).toContainText(
      'changed or was removed',
    )
    await recovery.getByRole('button', { name: 'Reload draft list' }).click()
    await expect(
      recovery.getByRole('button', { name: 'Reload draft list' }),
    ).toBeEnabled()
    await expect(drafts).toHaveCount(1)
    await drafts.first().click()
    await expect(
      recovery.getByRole('textbox', { name: 'Recovery draft', exact: true }),
    ).toHaveValue('newer draft kept safely')
  } finally {
    await other.close()
  }
})
