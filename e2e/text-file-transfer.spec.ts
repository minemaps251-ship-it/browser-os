import { expect, test, type Page, type Download } from '@playwright/test'

async function openFiles(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  const files = page.getByRole('region', { name: 'Files window' })
  await expect(
    files.getByRole('button', { name: 'Upload', exact: true }),
  ).toBeEnabled()
  return files
}
async function downloadBytes(download: Download) {
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

test('uploads a text file into the selected folder, edits, saves, downloads and restores it after reload', async ({
  page,
}) => {
  const files = await openFiles(page)
  await files.getByRole('button', { name: 'Open folder Documents' }).click()
  await files.getByRole('button', { name: 'Upload', exact: true }).click()
  const upload = page.getByRole('dialog', { name: 'Upload text file' })
  await expect(upload.getByLabel('File from computer')).toBeFocused()
  await upload.getByLabel('File from computer').setInputFiles({
    name: 'example.ts',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('export const message = "Привет 🌍";\n'),
  })
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload).toHaveCount(0)
  await expect(
    files.getByRole('button', { name: 'Select file example.ts', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    files.getByRole('button', { name: 'Upload', exact: true }),
  ).toBeFocused()
  await files.getByRole('button', { name: 'Open in Code Editor' }).click()
  const editor = page.getByRole('region', { name: 'Code Editor window' })
  const code = editor.locator('.cm-content[contenteditable="true"]')
  await expect(code).toContainText('Привет 🌍')
  const saved = 'export const message = "Сохранено";\n'
  await code.fill(saved)
  await code.press('ControlOrMeta+s')
  await expect(
    editor.getByRole('status').filter({ hasText: /^Saved$/ }),
  ).toBeVisible()
  await code.fill('unsaved draft must stay in the editor')
  await editor
    .getByRole('button', { name: 'Minimize Code Editor', exact: true })
    .click()
  await files.getByRole('button', { name: 'Download', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Download text file' })
  await expect(dialog).toContainText('Unsaved edits')
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download file' }).click()
  const copy = await downloading
  expect(copy.suggestedFilename()).toBe('example.ts')
  expect(await downloadBytes(copy)).toEqual(Buffer.from(saved))
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(
    files.getByRole('button', { name: 'Download', exact: true }),
  ).toBeFocused()
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  await files.getByRole('button', { name: 'Open folder Documents' }).click()
  await files
    .getByRole('button', { name: 'Select file example.ts', exact: true })
    .click()
  await files.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue(saved)
})

test('text uploads preserve existing files on collisions and preserve BOM and line endings on download', async ({
  page,
}) => {
  const files = await openFiles(page)
  const original = Buffer.from('\ufeffПривет 🌍\r\nsecond\rthird\n')
  await files.getByRole('button', { name: 'Upload', exact: true }).click()
  const upload = page.getByRole('dialog', { name: 'Upload text file' })
  await upload.getByLabel('File from computer').setInputFiles({
    name: 'original.txt',
    mimeType: 'text/plain',
    buffer: original,
  })
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload).toHaveCount(0)
  await files.getByRole('button', { name: 'Upload', exact: true }).click()
  await upload.getByLabel('File from computer').setInputFiles({
    name: 'original.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('second copy'),
  })
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload.getByRole('alert')).toContainText('already exists')
  await upload.getByRole('textbox', { name: 'Save as name' }).fill('copy.txt')
  await upload.getByRole('button', { name: 'Upload file', exact: true }).click()
  await expect(upload).toHaveCount(0)
  await files
    .getByRole('button', { name: 'Select file original.txt', exact: true })
    .click()
  await files.getByRole('button', { name: 'Download', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Download text file' })
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download file' }).click()
  expect(await downloadBytes(await downloading)).toEqual(original)
  await page.keyboard.press('Escape')
  await expect(
    files.getByRole('button', { name: 'Download', exact: true }),
  ).toBeFocused()
  await files
    .getByRole('button', { name: 'Select file copy.txt', exact: true })
    .click()
  await files.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue('second copy')
})

test('rejects invalid UTF-8, binary, unsupported and oversized uploads and permits a valid retry on a compact viewport', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 })
  const files = await openFiles(page)
  await files.getByRole('button', { name: 'Upload', exact: true }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Upload text file' })
  for (const [name, bytes, message] of [
    ['invalid.txt', Buffer.from([0xff, 0xfe]), 'not valid UTF-8'],
    ['binary.txt', Buffer.from([65, 0, 66]), 'binary'],
    ['image.png', Buffer.from('text'), 'Choose a .txt'],
    ['large.txt', Buffer.alloc(1024 * 1024 + 1, 65), '1 MiB'],
  ] as const) {
    await dialog
      .getByLabel('File from computer')
      .setInputFiles({ name, mimeType: 'text/plain', buffer: bytes })
    await dialog
      .getByRole('button', { name: 'Upload file', exact: true })
      .click()
    await expect(dialog.getByRole('alert')).toContainText(message)
    await expect(
      files.getByRole('button', {
        name: `Select file ${name}`,
        includeHidden: true,
      }),
    ).toHaveCount(0)
  }
  await dialog.getByLabel('File from computer').setInputFiles({
    name: 'valid.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Hello'),
  })
  await expect(
    dialog.getByRole('button', { name: 'Upload file', exact: true }),
  ).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('upload-compact.png') })
  await dialog.getByRole('textbox', { name: 'Save as name' }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(
    files.getByRole('button', { name: 'Upload', exact: true }),
  ).toBeFocused()
  await files.getByRole('button', { name: 'Download', exact: true }).click()
  const copy = page.getByRole('dialog', { name: 'Download text file' })
  await expect(
    copy.getByRole('link', { name: 'Download file' }),
  ).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('download-compact.png') })
  await page.keyboard.press('Escape')
  await expect(
    files.getByRole('button', { name: 'Download', exact: true }),
  ).toBeFocused()
})
