import { expect, test, type Page } from '@playwright/test'
async function savedSession(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('browser-os')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    try {
      return await new Promise<
        | {
            revision: number
            value: {
              enabled: boolean
              windows: {
                appId: string
                fileIds: (string | null)[]
                activeIndex: number | null
                status: string
                bounds: { x: number; y: number; width: number; height: number }
                placement: { kind: string }
              }[]
              focusedIndex: number | null
            }
          }
        | undefined
      >((resolve, reject) => {
        const r = db
          .transaction('settings')
          .objectStore('settings')
          .get('workspace-session')
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
    } finally {
      db.close()
    }
  })
}
async function enable(page: Page) {
  await page.getByRole('button', { name: 'Open Settings', exact: true }).focus()
  await page
    .getByRole('button', { name: 'Open Settings', exact: true })
    .press('Enter')
  const settings = page.getByRole('region', { name: 'Settings window' })
  await settings
    .getByRole('checkbox', { name: 'Continue where I left off' })
    .click()
  await expect(
    settings.getByText('Workspace session saved locally.'),
  ).toBeVisible()
  await settings
    .getByRole('button', { name: 'Close Settings', exact: true })
    .click()
}
async function notice(page: Page) {
  const dismiss = page.getByRole('button', {
    name: 'Dismiss session notice',
    exact: true,
  })
  if (await dismiss.count()) await dismiss.click()
}
async function saveAs(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name: 'Save as', exact: true })
  await dialog
    .getByRole('textbox', { name: 'File name', exact: true })
    .fill(name)
  await dialog.getByRole('button', { name: 'Save file', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('session restore reopens saved Notes and Editor tabs, preserves active selection and minimized geometry, and keeps unsaved text in recovery drafts', async ({
  page,
}) => {
  await page.goto('/')
  await enable(page)
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await notes
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('Saved Notes text')
  await notes.getByRole('button', { name: 'Save', exact: true }).click()
  await saveAs(page, 'notes-session.txt')
  await notes
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('Unsaved text stays in recovery')
  await expect(
    notes.getByText('Recovery draft saved locally. The file still needs Save.'),
  ).toBeVisible()
  await notes
    .getByRole('button', { name: 'Maximize Notes', exact: true })
    .click()
  await notes
    .getByRole('button', { name: 'Minimize Notes', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Open Code Editor', exact: true })
    .click()
  const editor = page.getByRole('region', { name: 'Code Editor window' })
  const code = editor.locator('.cm-content[contenteditable="true"]')
  await code.fill('first saved source')
  await code.press('ControlOrMeta+s')
  await saveAs(page, 'first-session.ts')
  await editor.getByRole('button', { name: 'New tab', exact: true }).click()
  await code.fill('second saved source')
  await code.press('ControlOrMeta+s')
  await saveAs(page, 'second-session.ts')
  await editor
    .getByRole('tab', { name: 'first-session.ts', exact: true })
    .click()
  const geometry = await editor.boundingBox()
  const oldArea = await page.locator('#desktop-workspace').boundingBox()
  await expect
    .poll(async () => {
      const saved = await savedSession(page)
      return saved?.value.windows.map((w) => [
        w.appId,
        w.status,
        w.fileIds.length,
        w.activeIndex,
      ])
    })
    .toEqual([
      ['notes', 'minimized', 1, 0],
      ['code-editor', 'visible', 2, 0],
    ])
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Dismiss session notice', exact: true }),
  ).toBeVisible()
  await notice(page)
  await expect(
    editor.getByRole('tab', { name: 'first-session.ts', exact: true }),
  ).toHaveAttribute('aria-selected', 'true')
  await expect(
    editor.getByRole('tab', { name: 'second-session.ts', exact: true }),
  ).toHaveCount(1)
  await expect(code).toHaveText('first saved source')
  await expect
    .poll(async () => {
      const box = await editor.boundingBox(),
        area = await page.locator('#desktop-workspace').boundingBox()
      if (!box || !area || !geometry || !oldArea) return false
      const width = Math.min(geometry.width, area.width),
        height = Math.min(geometry.height, area.height)
      return (
        box.width === width &&
        box.height === height &&
        box.x ===
          area.x + Math.min(geometry.x - oldArea.x, area.width - width) &&
        box.y ===
          area.y + Math.min(geometry.y - oldArea.y, area.height - height)
      )
    })
    .toBe(true)
  await expect(notes).toBeHidden()
  await page.getByRole('button', { name: 'Windows', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Window overview' })
    .getByRole('button', { name: 'Restore Notes', exact: true })
    .click()
  await expect(notes).toHaveAttribute('data-placement', 'maximized')
  await expect(
    notes.getByRole('textbox', { name: 'Text', exact: true }),
  ).toHaveValue('Saved Notes text')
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
  ).toHaveValue('Unsaved text stays in recovery')
})

test('session restore skips deleted documents, fits a smaller screen and can be turned off without deleting saved files', async ({
  page,
}) => {
  await page.goto('/')
  await enable(page)
  await page.getByRole('button', { name: 'Open Notes', exact: true }).click()
  const notes = page.getByRole('region', { name: 'Notes window' })
  await notes
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('Saved and later removed')
  await notes.getByRole('button', { name: 'Save', exact: true }).click()
  await saveAs(page, 'removed-session.txt')
  await page
    .getByRole('navigation', { name: 'Running applications' })
    .getByRole('button', { name: 'Files', exact: true })
    .click()
  const files = page.getByRole('region', { name: 'Files window' })
  await files
    .getByRole('button', {
      name: 'Select file removed-session.txt',
      exact: true,
    })
    .click()
  await files.getByRole('button', { name: 'Delete', exact: true }).click()
  const remove = page.getByRole('dialog', { name: 'Delete item' })
  await remove
    .getByRole('button', { name: 'Delete permanently', exact: true })
    .click()
  await expect(remove).toHaveCount(0)
  await expect
    .poll(async () => (await savedSession(page))?.value.windows.length)
    .toBe(2)
  await page.setViewportSize({ width: 375, height: 667 })
  await page.reload()
  await expect(
    page.getByLabel('Workspace session').getByText(/unavailable/),
  ).toBeVisible()
  await notice(page)
  await expect(notes).toHaveCount(0)
  await expect(files).toBeInViewport()
  const box = await files.boundingBox()
  expect(box!.width).toBeLessThanOrEqual(375)
  await page
    .getByRole('navigation', { name: 'Running applications' })
    .getByRole('button', { name: 'Settings', exact: true })
    .click()
  const settings = page.getByRole('region', { name: 'Settings window' })
  await settings
    .getByRole('checkbox', { name: 'Continue where I left off' })
    .click()
  await expect
    .poll(async () => (await savedSession(page))?.value.enabled)
    .toBe(false)
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Open Files', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: / window$/ })).toHaveCount(0)
})

test('session storage rejects aborted and stale two-tab writes and retries only after explicitly choosing the current workspace', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await enable(page)
  const previous = await savedSession(page)
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    let failed = false
    IDBObjectStore.prototype.put = function (value, ...keys) {
      const request = keys.length
        ? put.call(this, value, keys[0])
        : put.call(this, value)
      if (
        !failed &&
        this.name === 'settings' &&
        value.key === 'workspace-session'
      ) {
        failed = true
        const tx = this.transaction
        request.addEventListener('success', () => tx.abort(), { once: true })
      }
      return request
    }
  })
  await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('previous saved layout')
  expect(await savedSession(page)).toEqual(previous)
  await page
    .getByRole('navigation', { name: 'Running applications' })
    .getByRole('button', { name: 'Settings', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Save this workspace instead', exact: true })
    .click()
  await expect(page.getByText('Workspace session saved locally.')).toBeVisible()
  const other = await context.newPage()
  try {
    await other.goto('/')
    await expect(
      other.getByRole('button', {
        name: 'Dismiss session notice',
        exact: true,
      }),
    ).toBeVisible()
    await notice(other)
    const stale = await savedSession(page)
    await page
      .getByRole('button', { name: 'Open Terminal', exact: true })
      .focus()
    await page
      .getByRole('button', { name: 'Open Terminal', exact: true })
      .press('Enter')
    await expect
      .poll(async () => (await savedSession(page))?.revision)
      .toBeGreaterThan(stale!.revision)
    const current = await savedSession(page)
    const otherFiles = other.getByRole('region', { name: 'Files window' })
    await otherFiles
      .getByRole('button', { name: 'Minimize Files', exact: true })
      .focus()
    await otherFiles
      .getByRole('button', { name: 'Minimize Files', exact: true })
      .press('Enter')
    await expect(other.getByRole('alert')).toContainText('another browser tab')
    expect(await savedSession(page)).toEqual(current)
    await other
      .getByRole('navigation', { name: 'Running applications' })
      .getByRole('button', { name: 'Settings', exact: true })
      .click()
    await other
      .getByRole('button', { name: 'Save this workspace instead', exact: true })
      .click()
    await expect(
      other.getByText('Workspace session saved locally.'),
    ).toBeVisible()
  } finally {
    await other.close()
  }
})
