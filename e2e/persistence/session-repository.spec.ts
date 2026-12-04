import { expect, test } from '@playwright/test'
import type {} from './fixtures/harness'
let name: string
test.beforeEach(async ({ page }, info) => {
  name = `idb-spike-session-${info.testId}-${Date.now()}`
  await page.goto('/e2e/persistence/fixtures/indexeddb.html')
  await page.waitForFunction(() => Boolean(window.idbSpike))
})
test.afterEach(async ({ page }) => {
  await page.evaluate((name) => window.idbSpike.delete(name), name)
})
test('native workspace session CAS protects another connection and aborted transactions preserve the last committed record', async ({
  page,
}) => {
  const result = await page.evaluate(async (name) => {
    const path = '/src/core/storage/sessionRepository.ts',
      dbPath = '/src/core/storage/database.ts'
    const { createIndexedDbSessionRepository } = (await import(
      path
    )) as typeof import('../../src/core/storage/sessionRepository')
    const { openDatabase } = (await import(
      dbPath
    )) as typeof import('../../src/core/storage/database')
    const first = await openDatabase({ name }),
      second = await openDatabase({ name })
    if (!first.ok || !second.ok) throw new Error('Database')
    const a = createIndexedDbSessionRepository(first.value),
      b = createIndexedDbSessionRepository(second.value)
    try {
      const data = { enabled: true, windows: [], focusedIndex: null }
      const before = await a.read()
      const saved = await a.write(data, before.revision)
      let stale = false,
        aborted = false
      try {
        await b.write({ ...data, enabled: false }, before.revision)
      } catch {
        stale = true
      }
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (value, ...keys) {
        const request = keys.length
          ? put.call(this, value, keys[0])
          : put.call(this, value)
        if (value.key === 'workspace-session') {
          const tx = this.transaction
          request.addEventListener('success', () => tx.abort(), { once: true })
        }
        return request
      }
      try {
        await a.write({ ...data, enabled: false }, saved.revision)
      } catch {
        aborted = true
      } finally {
        IDBObjectStore.prototype.put = put
      }
      const after = await b.read()
      return {
        stale,
        aborted,
        unchanged: JSON.stringify(after) === JSON.stringify(saved),
        schema: first.value.database.version,
      }
    } finally {
      first.value.close()
      second.value.close()
    }
  }, name)
  expect(result).toEqual({
    stale: true,
    aborted: true,
    unchanged: true,
    schema: 1,
  })
})
test('unsupported session records are preserved on both read and attempted write without changing shell preferences', async ({
  page,
}) => {
  const result = await page.evaluate(async (name) => {
    const path = '/src/core/storage/sessionRepository.ts',
      dbPath = '/src/core/storage/database.ts',
      requestsPath = '/src/core/storage/requests.ts'
    const { createIndexedDbSessionRepository } = (await import(
      path
    )) as typeof import('../../src/core/storage/sessionRepository')
    const { openDatabase } = (await import(
      dbPath
    )) as typeof import('../../src/core/storage/database')
    const { transactionDone, requestResult } = (await import(
      requestsPath
    )) as typeof import('../../src/core/storage/requests')
    const opened = await openDatabase({ name })
    if (!opened.ok) throw new Error('Database')
    const connection = opened.value
    try {
      const tx = connection.database.transaction('settings', 'readwrite'),
        done = transactionDone(tx)
      tx.objectStore('settings').put({
        key: 'workspace-session',
        schemaVersion: 999,
        revision: 1,
        value: { unsupported: true },
      })
      await done
      async function snapshot() {
        const tx = connection.database.transaction('settings'),
          done = transactionDone(tx)
        const result = await requestResult(tx.objectStore('settings').getAll())
        await done
        return JSON.stringify(result)
      }
      const before = await snapshot(),
        repository = createIndexedDbSessionRepository(connection)
      let readRejected = false,
        writeRejected = false
      try {
        await repository.read()
      } catch {
        readRejected = true
      }
      try {
        await repository.write(
          { enabled: false, windows: [], focusedIndex: null },
          0,
        )
      } catch {
        writeRejected = true
      }
      return {
        readRejected,
        writeRejected,
        unchanged: before === (await snapshot()),
      }
    } finally {
      connection.close()
    }
  }, name)
  expect(result).toEqual({
    readRejected: true,
    writeRejected: true,
    unchanged: true,
  })
})
