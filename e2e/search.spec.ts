import { expect, test, type Page } from '@playwright/test'
async function openSearch(page: Page) {
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Search workspace' })
  await expect(
    dialog.getByRole('combobox', { name: 'Search', exact: true }),
  ).toBeFocused()
  return dialog
}

test('search finds an uploaded document without Files, opens it, executes Save and keeps app reuse', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  const files = page.getByRole('region', { name: 'Files window' })
  await files.getByRole('button', { name: 'Upload', exact: true }).click()
  const upload = page.getByRole('dialog', { name: 'Upload text file' })
  await upload.getByLabel('File from computer').setInputFiles({
    name: 'search-example.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Hello search'),
  })
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload).toHaveCount(0)
  await files.getByRole('button', { name: 'Close Files', exact: true }).click()
  let dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('SEARCH-EXAMPLE')
  await expect(
    dialog.getByRole('option', { name: /search-example.txt/ }),
  ).toContainText('/home/user/search-example.txt')
  await dialog.getByRole('combobox').press('Enter')
  const notes = page.getByRole('region', { name: 'Notes window' })
  const text = notes.getByRole('textbox', { name: 'Text', exact: true })
  await expect(text).toHaveValue('Hello search')
  await text.fill('Saved through workspace search')
  dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('Save')
  await expect(dialog.getByRole('group', { name: 'Actions' })).toContainText(
    'Notes',
  )
  await dialog
    .getByRole('option')
    .filter({ has: page.getByText('Save', { exact: true }) })
    .click()
  await expect(notes.getByText('Saved', { exact: true })).toBeVisible()
  dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('Save as')
  await dialog.getByRole('combobox').press('Enter')
  const save = page.getByRole('dialog', { name: 'Save as', exact: true })
  await expect(save.getByRole('textbox', { name: 'File name' })).toBeFocused()
  await page.keyboard.press('Escape')
  dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('Settings')
  await dialog.getByRole('combobox').press('Enter')
  await expect(
    page.getByRole('region', { name: 'Settings window' }),
  ).toHaveCount(1)
  dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('Settings')
  await dialog.getByRole('combobox').press('Enter')
  await expect(
    page.getByRole('region', { name: 'Settings window' }),
  ).toHaveCount(1)
  await page.reload()
  dialog = await openSearch(page)
  await dialog.getByRole('combobox').fill('search-example')
  await expect(
    dialog.getByRole('option', { name: /search-example.txt/ }),
  ).toBeVisible()
  await dialog.getByRole('combobox').press('Enter')
  await expect(text).toHaveValue('Saved through workspace search')
})

test('search filters locally without content reads and refreshes renamed, moved and deleted results', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  const files = page.getByRole('region', { name: 'Files window' })
  await files.getByRole('button', { name: 'New file', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'New file', exact: true })
  await create.getByRole('textbox').fill('old-search-name.txt')
  await create.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(create).toHaveCount(0)
  await page.evaluate(() => {
    const db = IDBDatabase.prototype
    const original = db.transaction
    const counts = { metadata: 0, content: 0 }
    Object.assign(window, { searchReads: counts })
    db.transaction = function (stores, mode, options) {
      const names = typeof stores === 'string' ? [stores] : Array.from(stores)
      if (
        mode === 'readonly' &&
        names.includes('nodes') &&
        names.includes('meta')
      )
        counts.metadata++
      if (names.includes('contents')) counts.content++
      return original.call(this, stores, mode, options)
    }
  })
  const dialog = await openSearch(page)
  const query = dialog.getByRole('combobox')
  await query.fill('old-search-name')
  await expect(
    dialog.getByRole('option', { name: /old-search-name.txt/ }),
  ).toBeVisible()
  await query.fill('missing')
  await query.fill('old-search-name')
  expect(
    await page.evaluate(
      () =>
        (
          window as Window & {
            searchReads?: { metadata: number; content: number }
          }
        ).searchReads,
    ),
  ).toEqual({ metadata: 1, content: 0 })
  const second = await context.newPage()
  try {
    await second.goto('/')
    await second
      .getByRole('button', { name: 'Open Files', exact: true })
      .click()
    const other = second.getByRole('region', { name: 'Files window' })
    await other
      .getByRole('button', {
        name: 'Select file old-search-name.txt',
        exact: true,
      })
      .click()
    await other.getByRole('button', { name: 'Rename', exact: true }).click()
    await other
      .getByRole('textbox', { name: 'Rename old-search-name.txt' })
      .fill('renamed-search.txt')
    await other.getByRole('button', { name: 'Save name', exact: true }).click()
    await second.getByRole('button', { name: 'Refresh workspace' }).click()
    // Use the existing visibility refresh signal while the palette is open.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await query.fill('renamed-search')
    await expect(
      dialog.getByRole('option', { name: /renamed-search.txt/ }),
    ).toBeVisible()
    await other.getByRole('button', { name: 'Move', exact: true }).click()
    const move = second.getByRole('dialog', { name: 'Move item', exact: true })
    await move
      .getByRole('button', { name: 'Open destination Documents' })
      .click()
    await move.getByRole('button', { name: 'Move here', exact: true }).click()
    await expect(move).toHaveCount(0)
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    )
    await expect(
      dialog.getByRole('option', { name: /renamed-search.txt/ }),
    ).toContainText('/home/user/Documents/renamed-search.txt')
    await other.getByRole('button', { name: 'Open folder Documents' }).click()
    await other
      .getByRole('button', {
        name: 'Select file renamed-search.txt',
        exact: true,
      })
      .click()
    await other.getByRole('button', { name: 'Delete', exact: true }).click()
    await second
      .getByRole('dialog', { name: 'Delete item', exact: true })
      .getByRole('button', { name: 'Delete permanently', exact: true })
      .click()
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    )
    await expect(
      dialog.getByRole('option', { name: /renamed-search.txt/ }),
    ).toHaveCount(0)
    await query.press('Escape')
    await expect(
      page.getByRole('button', { name: 'Search', exact: true }),
    ).toBeFocused()
  } finally {
    await second.close()
  }
})

test('compact search supports keyboard selection, Escape, IME and app launch after a file-provider error', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/')
  await expect(
    page.getByRole('button', { name: 'Search', exact: true }),
  ).toBeVisible()
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const names = typeof stores === 'string' ? [stores] : Array.from(stores)
      if (
        mode === 'readonly' &&
        names.includes('nodes') &&
        names.includes('meta')
      ) {
        IDBDatabase.prototype.transaction = original
        throw new DOMException('Read denied', 'NotAllowedError')
      }
      return original.call(this, stores, mode, options)
    }
  })
  const dialog = await openSearch(page)
  await expect(dialog.getByRole('alert')).toContainText(
    'Applications and actions are still available',
  )
  await dialog.getByRole('combobox').fill('Settings')
  await expect(
    dialog.getByRole('option', { name: /^Settings/ }),
  ).toBeInViewport()
  await dialog
    .getByRole('combobox')
    .dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Retry file search' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByRole('combobox').fill('')
  await dialog.getByRole('combobox').press('ArrowDown')
  await expect(dialog.getByRole('option', { selected: true })).toContainText(
    'Code Editor',
  )
  await expect(
    dialog.getByRole('button', { name: 'Close search' }),
  ).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('search-compact.png') })
  await dialog.getByRole('combobox').press('Escape')
  await expect(
    page.getByRole('button', { name: 'Search', exact: true }),
  ).toBeFocused()
  await page.getByRole('button', { name: 'Search', exact: true }).press('Enter')
  await page
    .getByRole('combobox', { name: 'Search', exact: true })
    .fill('Settings')
  await page
    .getByRole('combobox', { name: 'Search', exact: true })
    .press('Enter')
  await expect(
    page.getByRole('region', { name: 'Settings window' }),
  ).toBeVisible()
})
