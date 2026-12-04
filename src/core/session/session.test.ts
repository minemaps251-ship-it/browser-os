import { afterEach, expect, it, vi } from 'vitest'
import { createSessionService } from './service'
import {
  createMemorySessionRepository,
  decodeSession,
  decodeSessionRecord,
  emptySession,
  type SessionData,
  type SessionRecord,
  type SessionRepository,
} from './types'
import {
  createTestRuntime,
  deferred,
  firstApp,
  secondApp,
} from '../../test/fixtures'
import { editorManifest } from '../../apps/editor/manifest'
import { notesManifest } from '../../apps/notes/manifest'
import { temporaryWorkspace } from '../../app/workspace'
import { ROOT_NODE_ID } from '../filesystem/policy'
import type { NodeId } from '../filesystem/types'
import { createEditorWorkspace } from '../../apps/editor/workspace'
const cleanups: (() => void)[] = []
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn())
  vi.useRealTimers()
})
function fixture(
  repository: SessionRepository = createMemorySessionRepository(),
) {
  const runtime = createTestRuntime(undefined, [
    firstApp,
    secondApp,
    editorManifest,
    notesManifest,
  ])
  const workspace = temporaryWorkspace()
  const applyLayout = vi.fn(
    (
      id: Parameters<typeof runtime.resizeWindow>[0],
      layout: SessionData['windows'][number],
    ) => {
      runtime.resizeWindow(id, layout.bounds, { width: 500, height: 400 })
      if (layout.status === 'minimized') runtime.minimizeWindow(id)
    },
  )
  const service = createSessionService({
    runtime,
    repository,
    vfs: workspace.vfs,
    applyLayout,
  })
  cleanups.push(() => {
    service.dispose()
    runtime.dispose()
    workspace.dispose()
  })
  return { runtime, workspace, service, repository, applyLayout }
}
it('validates bounded immutable descriptors and rejects corrupt records without accepting content, geometry or revision errors', async () => {
  const f = fixture()
  await f.service.start()
  await f.runtime.launch(firstApp.id)
  await f.service.setEnabled(true)
  const value = (await f.repository.read()).value
  const window = value.windows[0]
  expect(Object.isFrozen(decodeSession(value).windows)).toBe(true)
  for (const raw of [
    {
      ...value,
      windows: [{ ...window, bounds: { ...window.bounds, width: Infinity } }],
    },
    { ...value, windows: Array(21).fill(window) },
    {
      ...value,
      windows: [{ ...window, fileIds: Array(21).fill(null), activeIndex: 0 }],
    },
    {
      ...value,
      windows: [{ ...window, fileIds: ['same', 'same'], activeIndex: 0 }],
    },
    { ...value, focusedIndex: 4 },
    {
      ...value,
      windows: [{ ...window, status: 'minimized' }],
      focusedIndex: 0,
    },
    { ...value, enabled: false },
  ])
    expect(() => decodeSession(raw)).toThrow('invalid')
  expect(() =>
    decodeSessionRecord({
      key: 'workspace-session',
      schemaVersion: 99,
      revision: 1,
      value,
    }),
  ).toThrow('invalid')
  expect(decodeSessionRecord(undefined).value).toBe(emptySession)
})
it('is opt-in, coalesces committed geometry, ignores unchanged notifications, clears descriptors on opt-out and reports failed writes honestly', async () => {
  vi.useFakeTimers()
  const f = fixture()
  const write = vi.spyOn(f.repository, 'write')
  await f.service.start()
  const app = await f.runtime.launch(firstApp.id)
  if (!app.ok) throw new Error('Launch')
  await vi.advanceTimersByTimeAsync(600)
  expect(write).not.toHaveBeenCalled()
  await f.service.setEnabled(true)
  f.service.changed()
  await vi.advanceTimersByTimeAsync(600)
  expect(write).toHaveBeenCalledTimes(1)
  for (let n = 0; n < 10; n++)
    f.runtime.moveWindow(
      app.windowId,
      { x: n * 10, y: 30 },
      { width: 1000, height: 700 },
    )
  expect(write).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(500)
  expect(write).toHaveBeenCalledTimes(2)
  const saved = await f.repository.read()
  write.mockRejectedValueOnce(new Error('Quota full'))
  f.runtime.minimizeWindow(app.windowId)
  await f.service.flush()
  expect(f.service.getSnapshot()).toMatchObject({
    error: 'Quota full',
    saved: false,
  })
  expect(await f.repository.read()).toEqual(saved)
  expect(await f.service.saveThisWorkspace()).toBe(true)
  expect((await f.repository.read()).value.windows[0].status).toBe('minimized')
  expect(await f.service.setEnabled(false)).toBe(true)
  expect((await f.repository.read()).value).toEqual(emptySession)
})
it('restores valid saved documents and active Editor index, skips unavailable files/apps and retains the original saved text', async () => {
  const f = fixture()
  const home = await f.workspace.vfs.resolve('/home/user', ROOT_NODE_ID)
  if (!home.ok) throw new Error('Home')
  const file = await f.workspace.vfs.createFile(home.value, 'source.txt', {
    kind: 'text',
    encoding: 'utf-8',
    text: 'saved',
  })
  if (!file.ok) throw new Error('File')
  const layout = {
    appId: editorManifest.id,
    bounds: { x: 900, y: 900, width: 800, height: 600 },
    placement: { kind: 'normal' as const },
    status: 'visible' as const,
    fileIds: ['missing' as NodeId, null, file.value],
    activeIndex: 2,
  }
  await f.repository.write(
    {
      enabled: true,
      windows: [
        layout,
        { ...layout, appId: 'not-installed' as typeof layout.appId },
      ],
      focusedIndex: 0,
    },
    0,
  )
  await Promise.all([f.service.start(), f.service.start()])
  expect(f.runtime.listProcesses()).toHaveLength(1)
  expect(f.runtime.listProcesses()[0].launchInput).toEqual({
    kind: 'documents',
    fileIds: [null, file.value],
    activeIndex: 1,
  })
  expect(f.service.getSnapshot()).toMatchObject({
    phase: 'ready',
    notice: expect.stringContaining('2 unavailable'),
  })
  const actual = Object.values(f.runtime.windows.getState().byId)[0]!
  expect(actual.bounds).toEqual({ x: 0, y: 0, width: 500, height: 400 })
  const read = await f.workspace.vfs.readFile(file.value)
  expect(read.ok && read.value.content.text).toBe('saved')
  const editor = createEditorWorkspace(
    f.workspace.vfs,
    f.workspace.refresh,
    null,
    undefined,
    { fileIds: [null, file.value], activeIndex: 1 },
  )
  editor.start()
  expect(editor.getSnapshot().tabs.map((t) => t.fileId)).toEqual([
    null,
    file.value,
  ])
  expect(editor.getSnapshot().activeId).toBe(editor.getSnapshot().tabs[1].id)
  editor.stop()
})
it('rejects stale multi-tab layout writes until the user explicitly chooses this workspace', async () => {
  const repository = createMemorySessionRepository()
  const first = fixture(repository)
  await first.service.start()
  await first.runtime.launch(firstApp.id)
  await first.service.setEnabled(true)
  const second = fixture(repository)
  await second.service.start()
  await first.runtime.launch(secondApp.id)
  await first.service.flush()
  const before = await repository.read()
  const app = second.runtime.windows.getState().order[0]
  second.runtime.minimizeWindow(app)
  expect(await second.service.flush()).toBe(false)
  expect(second.service.getSnapshot().error).toContain('another browser tab')
  expect(await repository.read()).toEqual(before)
  expect(await second.service.saveThisWorkspace()).toBe(true)
  expect((await repository.read()).value.windows).toHaveLength(1)
})
it('serializes newer changes behind enabling, and disposal prevents late startup work', async () => {
  const repository = createMemorySessionRepository()
  const f = fixture(repository)
  await f.service.start()
  await f.runtime.launch(firstApp.id)
  const pending = deferred<SessionRecord>()
  const write = repository.write
  vi.spyOn(repository, 'write').mockImplementationOnce(
    async (value, expected) => {
      await pending.promise
      return write(value, expected)
    },
  )
  const enabling = f.service.setEnabled(true)
  await Promise.resolve()
  await f.runtime.launch(secondApp.id)
  pending.resolve({ revision: 1, value: emptySession })
  await enabling
  await f.service.flush()
  expect((await repository.read()).value.windows).toHaveLength(2)
  const loading = deferred<SessionRecord>()
  const other = fixture({ ...repository, read: () => loading.promise })
  const started = other.service.start()
  other.service.dispose()
  loading.resolve(await repository.read())
  await started
  expect(other.runtime.listProcesses()).toHaveLength(0)
})
it('accepts only compatible immutable document-list launches and never replaces an already running editor', async () => {
  const f = fixture()
  const fileIds: (NodeId | null)[] = [null]
  expect(
    (
      await f.runtime.launch(firstApp.id, {
        kind: 'documents',
        fileIds,
        activeIndex: 0,
      })
    ).ok,
  ).toBe(false)
  const result = await f.runtime.launch(editorManifest.id, {
    kind: 'documents',
    fileIds,
    activeIndex: 0,
  })
  expect(result.ok).toBe(true)
  fileIds.push('changed' as NodeId)
  expect(f.runtime.listProcesses()[0].launchInput).toEqual({
    kind: 'documents',
    fileIds: [null],
    activeIndex: 0,
  })
  expect(
    (
      await f.runtime.launch(editorManifest.id, {
        kind: 'documents',
        fileIds: [null],
        activeIndex: 0,
      })
    ).ok,
  ).toBe(false)
  expect(f.runtime.listProcesses()).toHaveLength(1)
})

it('keeps the previous session intact when document storage is temporarily unreadable or an app fails to load', async () => {
  const f = fixture()
  await f.repository.write(
    {
      enabled: true,
      windows: [
        {
          appId: notesManifest.id,
          bounds: { x: 0, y: 0, width: 400, height: 300 },
          placement: { kind: 'normal' },
          status: 'visible',
          fileIds: ['saved-file' as NodeId],
          activeIndex: 0,
        },
      ],
      focusedIndex: 0,
    },
    0,
  )
  const previous = await f.repository.read()
  vi.spyOn(f.workspace.vfs, 'stat').mockResolvedValue({
    ok: false,
    error: { code: 'STORAGE_UNAVAILABLE', message: 'Denied' },
  })
  await f.service.start()
  expect(f.service.getSnapshot()).toMatchObject({
    phase: 'ready',
    error: expect.stringContaining('previous workspace session'),
  })
  await f.runtime.launch(firstApp.id)
  await f.service.flush()
  expect(await f.repository.read()).toEqual(previous)
  const other = fixture()
  await other.repository.write(
    {
      enabled: true,
      windows: [
        { ...previous.value.windows[0], fileIds: [null], activeIndex: 0 },
      ],
      focusedIndex: 0,
    },
    0,
  )
  vi.spyOn(other.runtime, 'launch').mockResolvedValue({
    ok: false,
    message: 'Chunk unavailable',
  })
  await other.service.start()
  expect(other.service.getSnapshot().error).toContain('could not be reopened')
  expect((await other.repository.read()).value.windows).toHaveLength(1)
})

it('captures a newly launched empty application even if no file, focus or geometry changes follow', async () => {
  const f = fixture()
  await f.service.start()
  await f.service.setEnabled(true)
  await f.runtime.launch(firstApp.id)
  await f.service.flush()
  expect((await f.repository.read()).value.windows.map((w) => w.appId)).toEqual(
    [firstApp.id],
  )
})
