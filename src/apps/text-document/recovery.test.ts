import { expect, it, vi } from 'vitest'
import { temporaryWorkspace } from '../../app/workspace'
import { createTextDocumentSession } from './session'
import { createEditorWorkspace } from '../editor/workspace'
import { ROOT_NODE_ID } from '../../core/filesystem/policy'
it('keeps unsaved text separate from the saved file, clears a committed Save, and preserves drafts after an interrupted close', async () => {
  const workspace = temporaryWorkspace()
  const home = await workspace.vfs.resolve('/home/user', ROOT_NODE_ID)
  if (!home.ok) throw new Error('Home')
  const created = await workspace.vfs.createFile(home.value, 'original.txt', {
    kind: 'text',
    encoding: 'utf-8',
    text: 'saved original',
  })
  if (!created.ok) throw new Error('File')
  const session = createTextDocumentSession(
    workspace.vfs,
    workspace.refresh,
    created.value,
    undefined,
    { drafts: workspace.drafts, app: 'notes' },
  )
  session.start()
  await vi.waitFor(() => expect(session.getSnapshot().status).toBe('ready'))
  session.edit('draft text')
  await workspace.drafts.flush()
  const file = await workspace.vfs.readFile(created.value)
  expect(file.ok && file.value.content.text).toBe('saved original')
  const closing = session.requestClose()
  session.cancelClose()
  expect(await closing).toBe(false)
  expect(await session.save()).toBe(true)
  await workspace.drafts.flush()
  expect(session.getRecoverySnapshot().phase).toBe('idle')
  session.edit('new unsaved text')
  session.stop()
  await vi.waitFor(() =>
    expect(workspace.drafts.getSnapshot().items).toHaveLength(1),
  )
  expect(workspace.drafts.getSnapshot().items[0]).toMatchObject({
    fileId: created.value,
    text: 'new unsaved text',
    baseRevision: 2,
  })
  workspace.dispose()
})
it('retains all Editor tab drafts if aggregate close is cancelled, and deletes only a finally discarded tab', async () => {
  const workspace = temporaryWorkspace()
  const editor = createEditorWorkspace(
    workspace.vfs,
    workspace.refresh,
    null,
    workspace.drafts,
  )
  editor.start()
  const first = editor.getSnapshot().tabs[0]
  first.session.edit('first draft')
  editor.newDocument()
  const second = editor.getSnapshot().tabs[1]
  second.session.edit('second draft')
  await workspace.drafts.flush()
  const closing = editor.requestCloseWindow()
  await vi.waitFor(() =>
    expect(first.session.getSnapshot()).toMatchObject({ closing: true }),
  )
  first.session.discardClose()
  await vi.waitFor(() =>
    expect(second.session.getSnapshot()).toMatchObject({ closing: true }),
  )
  second.session.cancelClose()
  expect(await closing).toBe(false)
  await workspace.drafts.flush()
  expect(first.session.getRecoverySnapshot().phase).toBe('saved')
  expect(second.session.getRecoverySnapshot().phase).toBe('saved')
  const closeFirst = editor.requestCloseTab(first.id)
  await vi.waitFor(() =>
    expect(first.session.getSnapshot()).toMatchObject({ closing: true }),
  )
  first.session.discardClose()
  expect(await closeFirst).toBe(true)
  editor.stop()
  await vi.waitFor(() =>
    expect(workspace.drafts.getSnapshot().items).toHaveLength(1),
  )
  expect(workspace.drafts.getSnapshot().items[0].text).toBe('second draft')
  workspace.dispose()
})
