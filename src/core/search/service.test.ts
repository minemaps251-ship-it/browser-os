import { expect, it, vi } from 'vitest'
import {
  searchWorkspace,
  activateSearchResult,
  SEARCH_GROUP_LIMIT,
} from './service'
import type { SearchResult, SearchContext } from './service'
import { createMemoryVfsRepository } from '../filesystem/memoryRepository'
import { ROOT_NODE_ID } from '../filesystem/policy'
import type { ContentId, NodeId, FileSystemNode } from '../filesystem/types'
import { createTestRuntime, firstApp, secondApp } from '../../test/fixtures'
import { createCommandService } from '../commands/service'

async function fixture(names: string[]) {
  let next = 0
  const created = createMemoryVfsRepository({
    now: () => 1,
    createNodeId: () => `n-${++next}` as NodeId,
    createContentId: () => `c-${++next}` as ContentId,
    createOperationId: () => `o-${++next}`,
  })
  if (!created.ok) throw new Error('Fixture')
  for (const name of names)
    await created.value.createFile(ROOT_NODE_ID, name, {
      kind: 'text',
      encoding: 'utf-8',
      text: 'not searched content',
    })
  const metadata = await created.value.listMetadata()
  if (!metadata.ok) throw new Error('Fixture metadata')
  return {
    apps: [firstApp, secondApp],
    nodes: metadata.value,
    commands: [],
    context: null,
  }
}
it('ranks exact and prefix names before substring matches, normalizes Unicode and ignores file contents', async () => {
  const input = await fixture(['my-note.txt', 'note.txt', 'note', 'Café.txt'])
  expect(
    searchWorkspace(input, 'NOTE')
      .filter((result) => result.kind === 'file')
      .map((result) => result.label),
  ).toEqual(['note', 'note.txt', 'my-note.txt'])
  expect(searchWorkspace(input, 'cafe\u0301')).toMatchObject([
    { kind: 'file', label: 'Café.txt', detail: '/Café.txt' },
  ])
  expect(searchWorkspace(input, 'not searched content')).toEqual([])
  expect(
    searchWorkspace(input, '').some((result) => result.kind === 'file'),
  ).toBe(false)
})
it('bounds each group and uses stable file identities when names and ancestors change', async () => {
  const input = await fixture(
    Array.from({ length: 40 }, (_, index) => `report-${index}.txt`),
  )
  const result = searchWorkspace(input, 'report')
  expect(result).toHaveLength(SEARCH_GROUP_LIMIT)
  expect(
    searchWorkspace({ ...input, nodes: [...input.nodes].reverse() }, 'report'),
  ).toEqual(result)
  const target = input.nodes.find((node) => node.kind === 'file')!
  const renamed: FileSystemNode = { ...target, name: 'changed.txt' }
  expect(
    searchWorkspace(
      {
        ...input,
        nodes: input.nodes.map((node) =>
          node.id === target.id ? renamed : node,
        ),
      },
      'changed',
    ),
  ).toMatchObject([{ kind: 'file', fileId: target.id, detail: '/changed.txt' }])
})
it('limits deep displayed paths and handles malformed metadata paths without looping', async () => {
  const input = await fixture(['needle.txt'])
  const file = input.nodes.find((node) => node.kind === 'file')!
  const broken = { ...file, parentId: 'missing' as NodeId }
  expect(
    searchWorkspace({ ...input, nodes: [broken] }, 'needle')[0].detail,
  ).toBe('Path unavailable')
  const directory: FileSystemNode = {
    id: 'dir' as NodeId,
    kind: 'directory',
    parentId: 'dir' as NodeId,
    name: 'loop',
    createdAt: 1,
    updatedAt: 1,
    metadataRevision: 1,
    metadata: { protected: false },
  }
  expect(
    searchWorkspace(
      { ...input, nodes: [directory, { ...file, parentId: directory.id }] },
      'needle',
    )[0].detail,
  ).toBe('Path unavailable')
  const dirs: FileSystemNode[] = []
  let parentId = ROOT_NODE_ID
  for (let index = 0; index < 5; index++) {
    const id = `deep-${index}` as NodeId
    dirs.push({ ...directory, id, parentId, name: 'a'.repeat(255) })
    parentId = id
  }
  const path = searchWorkspace(
    {
      ...input,
      nodes: [
        ...input.nodes.filter((node) => node.kind !== 'file'),
        ...dirs,
        { ...file, parentId },
      ],
    },
    'needle',
  )[0].detail
  expect(path.length).toBe(512)
  expect(path).toMatch(/^…/)
})
it('only lists enabled commands for the captured application', async () => {
  const runtime = createTestRuntime()
  const launched = await runtime.launch(firstApp.id)
  if (!launched.ok) throw new Error('Launch')
  const context: SearchContext = {
    owner: launched.processId,
    windowId: launched.windowId,
    label: firstApp.name,
  }
  const input = await fixture([])
  const commands = [
    {
      id: 'save',
      label: 'Save',
      group: 'File' as const,
      enabled: true,
      run: vi.fn(),
    },
    {
      id: 'disabled',
      label: 'Disabled',
      group: 'File' as const,
      enabled: false,
      run: vi.fn(),
    },
  ]
  expect(
    searchWorkspace({ ...input, commands, context }, 'save'),
  ).toMatchObject([
    { kind: 'command', owner: context.owner, commandId: 'save' },
  ])
  expect(searchWorkspace({ ...input, commands, context }, 'Disabled')).toEqual(
    [],
  )
  expect(searchWorkspace({ ...input, commands }, 'save')).toEqual([])
  runtime.dispose()
})
it('activates apps through runtime reuse, opens stable file IDs and revalidates stale or disabled commands', async () => {
  const runtime = createTestRuntime(async () => {}, [
    { ...firstApp, instancePolicy: 'singleton' },
  ])
  const commands = createCommandService()
  const openFile = vi.fn().mockResolvedValue({
    ok: false,
    code: 'NOT_FOUND',
    message: 'File removed',
  })
  const deps = { ...runtime, commands, openFile }
  const app: SearchResult = {
    kind: 'app',
    key: 'app',
    appId: firstApp.id,
    label: firstApp.name,
    detail: '',
  }
  expect(await activateSearchResult(deps, app)).toMatchObject({ ok: true })
  expect(await activateSearchResult(deps, app)).toMatchObject({ ok: true })
  expect(runtime.listProcesses()).toHaveLength(1)
  const process = runtime.listProcesses()[0]
  const windowId = runtime.windows.getState().ids[0]
  const run = vi.fn()
  commands.register(process.id, [
    { id: 'save', label: 'Save', group: 'File', enabled: true, run },
  ])
  const command: SearchResult = {
    kind: 'command',
    key: 'cmd',
    owner: process.id,
    windowId,
    commandId: 'save',
    label: 'Save',
    detail: '',
  }
  expect((await activateSearchResult(deps, command)).ok).toBe(true)
  expect(run).toHaveBeenCalledOnce()
  commands.register(process.id, [
    { id: 'save', label: 'Save', group: 'File', enabled: false, run },
  ])
  expect((await activateSearchResult(deps, command)).ok).toBe(false)
  await runtime.requestCloseWindow(windowId)
  expect((await activateSearchResult(deps, command)).ok).toBe(false)
  expect(run).toHaveBeenCalledOnce()
  const fileId = 'original-id' as NodeId
  expect(
    await activateSearchResult(deps, {
      kind: 'file',
      key: 'file',
      fileId,
      label: 'old-name.txt',
      detail: '/old-name.txt',
    }),
  ).toEqual({ ok: false, message: 'File removed' })
  expect(openFile).toHaveBeenCalledWith(fileId)
  commands.dispose()
  runtime.dispose()
})
