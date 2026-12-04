import {
  checkRevision,
  decodeSession,
  decodeSessionRecord,
  type SessionRepository,
} from '../session/types'
import { STORES } from './schema'
import { requestResult, transactionDone } from './requests'
import type { DatabaseConnection } from './types'
export function createIndexedDbSessionRepository(
  connection: DatabaseConnection,
): SessionRepository {
  async function transact<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const tx = connection.database.transaction(STORES.settings, mode)
    const done = transactionDone(tx).then(
      () => true,
      () => false,
    )
    try {
      const value = await work(tx.objectStore(STORES.settings))
      if (!(await done))
        throw new Error(
          'Workspace session storage was interrupted. The previous saved layout has been kept.',
        )
      return value
    } catch (error) {
      try {
        tx.abort()
      } catch {
        /* Already complete. */
      }
      await done
      if (error instanceof DOMException)
        throw new Error(
          'Workspace session could not be saved. Check browser storage and retry; your open windows and saved files have been kept.',
          { cause: error },
        )
      throw error
    }
  }
  return {
    read: () =>
      transact('readonly', async (store) =>
        decodeSessionRecord(
          await requestResult<unknown>(store.get('workspace-session')),
        ),
      ),
    write: (value, expected) =>
      transact('readwrite', async (store) => {
        const current = decodeSessionRecord(
          await requestResult<unknown>(store.get('workspace-session')),
        )
        checkRevision(current, expected)
        const saved = {
          revision: current.revision + 1,
          value: decodeSession(value),
        }
        await requestResult(
          store.put({ key: 'workspace-session', schemaVersion: 1, ...saved }),
        )
        return saved
      }),
  }
}
