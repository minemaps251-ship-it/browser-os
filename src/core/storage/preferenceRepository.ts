import {
  decodePreferences,
  defaultPreferences,
  type PreferenceRepository,
} from '../preferences/service'
import { STORES } from './schema'
import { requestResult, transactionDone } from './requests'
import type { DatabaseConnection } from './types'

export function createIndexedDbPreferenceRepository(
  connection: DatabaseConnection,
): PreferenceRepository {
  async function transact<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => Promise<T>,
  ) {
    const transaction = connection.database.transaction(STORES.settings, mode)
    const done = transactionDone(transaction).then(
      () => true,
      () => false,
    )
    try {
      const value = await operation(transaction.objectStore(STORES.settings))
      if (!(await done))
        throw new Error(
          'Desktop preferences could not be saved. Your previous settings have been kept.',
        )
      return value
    } catch (error) {
      try {
        transaction.abort()
      } catch {
        /* Already complete. */
      }
      await done
      throw error
    }
  }
  function decodeRecord(raw: unknown) {
    if (raw === undefined) return decodePreferences(undefined)
    if (
      !raw ||
      typeof raw !== 'object' ||
      !('schemaVersion' in raw) ||
      raw.schemaVersion !== 1 ||
      !('value' in raw)
    )
      throw new Error(
        'Saved desktop preferences are invalid. Reset them in Settings to recover.',
      )
    return decodePreferences(raw.value)
  }
  return {
    read: () =>
      transact('readonly', async (store) =>
        decodeRecord(await requestResult<unknown>(store.get('shell'))),
      ),
    patch: (patch) =>
      transact('readwrite', async (store) => {
        const current = decodeRecord(
          await requestResult<unknown>(store.get('shell')),
        )
        const next = decodePreferences({ ...current, ...patch })
        await requestResult(
          store.put({ key: 'shell', schemaVersion: 1, value: next }),
        )
        return next
      }),
    reset: () =>
      transact('readwrite', async (store) => {
        await requestResult(
          store.put({
            key: 'shell',
            schemaVersion: 1,
            value: defaultPreferences,
          }),
        )
        return defaultPreferences
      }),
  }
}
