import { expect, test } from '@playwright/test'
import type {} from './fixtures/harness'
let name: string

test.beforeEach(async ({ page }, testInfo) => {
  name = `idb-spike-drafts-${testInfo.testId}-${Date.now()}`
  await page.goto('/e2e/persistence/fixtures/indexeddb.html')
  await page.waitForFunction(() => Boolean(window.idbSpike))
})
test.afterEach(async ({ page }) => {
  await page.evaluate((name) => window.idbSpike.delete(name), name)
})

test('native draft transactions enforce UTF-8 totals and count limits and prevent stale deletion after recreation', async ({
  page,
}) => {
  const result = await page.evaluate(async (name) => {
    const repositoryPath = '/src/core/storage/draftRepository.ts'
    const databasePath = '/src/core/storage/database.ts'
    const { createIndexedDbDraftRepository } = (await import(
      repositoryPath
    )) as typeof import('../../src/core/storage/draftRepository')
    const { openDatabase } = (await import(
      databasePath
    )) as typeof import('../../src/core/storage/database')
    const opened = await openDatabase({ name })
    if (!opened.ok) throw new Error(opened.error.message)
    const connection = opened.value
    const repository = createIndexedDbDraftRepository(connection)
    const input = {
      id: 'draft',
      app: 'notes' as const,
      fileId: null,
      name: 'Untitled',
      path: '',
      baseRevision: 0,
      text: '',
      updatedAt: 1,
    }
    async function rejected(work: () => Promise<unknown>) {
      try {
        await work()
        return false
      } catch {
        return true
      }
    }
    try {
      const first = await repository.put(input)
      await repository.remove(first.id, first.revision)
      const recreated = await repository.put({ ...input, text: 'newer' })
      const staleRejected = await rejected(() =>
        repository.remove(first.id, first.revision),
      )
      await repository.remove(recreated.id, recreated.revision)
      for (let index = 0; index < 10; index++)
        await repository.put({
          ...input,
          id: `large-${index}`,
          text: '🌍'.repeat(262144),
        })
      const bytesRejected = await rejected(() =>
        repository.put({ ...input, id: 'over-byte', text: 'a' }),
      )
      const largeCount = (await repository.list()).length
      await repository.put({ ...input, id: 'large-0', text: '' })
      await repository.put({
        ...input,
        id: 'replacement',
        text: 'a'.repeat(1024 * 1024),
      })
      const replacementCount = (await repository.list()).length
      for (const draft of await repository.list())
        await repository.remove(draft.id, draft.revision)
      for (let index = 0; index < 50; index++)
        await repository.put({ ...input, id: `small-${index}` })
      const countRejected = await rejected(() =>
        repository.put({ ...input, id: 'over-count' }),
      )
      const count = (await repository.list()).length
      return {
        staleRejected,
        monotonicRevision: recreated.revision > first.revision,
        bytesRejected,
        largeCount,
        replacementCount,
        countRejected,
        count,
      }
    } finally {
      connection.close()
    }
  }, name)
  expect(result).toEqual({
    staleRejected: true,
    monotonicRevision: true,
    bytesRejected: true,
    largeCount: 10,
    replacementCount: 11,
    countRejected: true,
    count: 50,
  })
})

test('invalid native draft records are preserved and do not rewrite existing workspace settings', async ({
  page,
}) => {
  const result = await page.evaluate(async (name) => {
    const repositoryPath = '/src/core/storage/draftRepository.ts'
    const databasePath = '/src/core/storage/database.ts'
    const requestsPath = '/src/core/storage/requests.ts'
    const { createIndexedDbDraftRepository } = (await import(
      repositoryPath
    )) as typeof import('../../src/core/storage/draftRepository')
    const { openDatabase } = (await import(
      databasePath
    )) as typeof import('../../src/core/storage/database')
    const { requestResult, transactionDone } = (await import(
      requestsPath
    )) as typeof import('../../src/core/storage/requests')
    const opened = await openDatabase({ name })
    if (!opened.ok) throw new Error(opened.error.message)
    const connection = opened.value
    const repository = createIndexedDbDraftRepository(connection)
    try {
      const draft = {
        id: 'good',
        app: 'notes' as const,
        fileId: null,
        name: 'Untitled',
        path: '',
        baseRevision: 0,
        text: 'kept',
        updatedAt: 1,
      }
      await repository.put(draft)
      const tx = connection.database.transaction('settings', 'readwrite')
      const done = transactionDone(tx)
      tx.objectStore('settings').put({
        key: 'draft:bad',
        schemaVersion: 999,
        value: {},
      })
      await done
      async function snapshot() {
        const read = connection.database.transaction('settings', 'readonly')
        const complete = transactionDone(read)
        const all = await requestResult(read.objectStore('settings').getAll())
        await complete
        return JSON.stringify(all)
      }
      const before = await snapshot()
      let readRejected = false,
        writeRejected = false
      try {
        await repository.list()
      } catch {
        readRejected = true
      }
      try {
        await repository.put({ ...draft, text: 'must not replace' })
      } catch {
        writeRejected = true
      }
      return {
        readRejected,
        writeRejected,
        unchanged: before === (await snapshot()),
        schemaVersion: connection.database.version,
      }
    } finally {
      connection.close()
    }
  }, name)
  expect(result).toEqual({
    readRejected: true,
    writeRejected: true,
    unchanged: true,
    schemaVersion: 1,
  })
})
