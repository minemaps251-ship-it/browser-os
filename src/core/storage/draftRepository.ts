import {
  checkDraftTotals,
  decodeDraft,
  draftBytes,
  DRAFT_LIMITS,
  type DraftRepository,
  type RecoveryDraft,
} from '../drafts/types'
import { STORES } from './schema'
import { requestResult, transactionDone } from './requests'
import type { DatabaseConnection } from './types'
const PREFIX = 'draft:'
const TOTALS = 'draft-totals'
const range = () => IDBKeyRange.bound(PREFIX, PREFIX + '\uffff')
function decodeRecord(raw: unknown): RecoveryDraft | null {
  if (raw === undefined) return null
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('schemaVersion' in raw) ||
    raw.schemaVersion !== 1 ||
    !('value' in raw) ||
    !('key' in raw)
  )
    throw new Error(
      'Saved recovery draft format is unsupported. Existing data has been kept.',
    )
  const draft = decodeDraft(raw.value)
  if (raw.key !== PREFIX + draft.id)
    throw new Error('Recovery draft identity is inconsistent.')
  return draft
}
function totals(raw: unknown, count: number) {
  if (raw === undefined && count === 0)
    return { count: 0, bytes: 0, sequence: 0 }
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('schemaVersion' in raw) ||
    raw.schemaVersion !== 1 ||
    !('count' in raw) ||
    !('bytes' in raw) ||
    !('sequence' in raw) ||
    typeof raw.sequence !== 'number' ||
    !Number.isSafeInteger(raw.sequence) ||
    raw.sequence < 0 ||
    raw.sequence >= Number.MAX_SAFE_INTEGER ||
    typeof raw.count !== 'number' ||
    typeof raw.bytes !== 'number' ||
    raw.count !== count
  )
    throw new Error(
      'Recovery draft counters could not be verified. Existing data has been kept.',
    )
  checkDraftTotals(raw.count, raw.bytes)
  return { count: raw.count, bytes: raw.bytes, sequence: raw.sequence }
}
export function createIndexedDbDraftRepository(
  connection: DatabaseConnection,
): DraftRepository {
  async function transact<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const transaction = connection.database.transaction(STORES.settings, mode)
    const done = transactionDone(transaction).then(
      () => true,
      () => false,
    )
    try {
      const result = await work(transaction.objectStore(STORES.settings))
      if (!(await done))
        throw new Error(
          'Recovery draft storage was interrupted. Retry to protect your edits.',
        )
      return result
    } catch (error) {
      try {
        transaction.abort()
      } catch {
        /* Already completed. */
      }
      await done
      if (error && typeof error === 'object' && 'name' in error) {
        if (error.name === 'AbortError')
          throw new Error(
            'Recovery draft storage was interrupted. Retry to protect your edits.',
            { cause: error },
          )
        if (error.name === 'QuotaExceededError')
          throw new Error(
            'Browser storage is full. Delete unused drafts or free space, then retry. Your edits have been kept.',
            { cause: error },
          )
        if (
          ['InvalidStateError', 'SecurityError', 'NotAllowedError'].includes(
            String(error.name),
          )
        )
          throw new Error(
            'Recovery draft storage is unavailable. Your edits have been kept; retry when storage is available.',
            { cause: error },
          )
      }
      throw error
    }
  }
  return {
    list: () =>
      transact('readonly', async (store) => {
        const [raw, meta] = await Promise.all([
          requestResult<unknown[]>(
            store.getAll(range(), DRAFT_LIMITS.maxCount + 1),
          ),
          requestResult<unknown>(store.get(TOTALS)),
        ])
        const valid = totals(meta, raw.length)
        const items = raw.map((record) => decodeRecord(record)!)
        if (
          items.reduce((sum, item) => sum + draftBytes(item), 0) !==
            valid.bytes ||
          items.some((item) => item.revision > valid.sequence)
        )
          throw new Error(
            'Recovery draft byte counters are inconsistent. Existing data has been kept.',
          )
        return Object.freeze(items)
      }),
    put: (draft) =>
      transact('readwrite', async (store) => {
        const size = draftBytes(draft)
        const [raw, count, meta] = await Promise.all([
          requestResult<unknown>(store.get(PREFIX + draft.id)),
          requestResult(store.count(range())),
          requestResult<unknown>(store.get(TOTALS)),
        ])
        const current = decodeRecord(raw)
        const previous = totals(meta, count)
        const next = {
          sequence: previous.sequence + 1,
          count: count + (current ? 0 : 1),
          bytes: previous.bytes - (current ? draftBytes(current) : 0) + size,
        }
        checkDraftTotals(next.count, next.bytes)
        const saved = decodeDraft({
          ...draft,
          revision: next.sequence,
        })
        await Promise.all([
          requestResult(
            store.put({
              key: PREFIX + saved.id,
              schemaVersion: 1,
              value: saved,
            }),
          ),
          requestResult(store.put({ key: TOTALS, schemaVersion: 1, ...next })),
        ])
        return saved
      }),
    remove: (id, expected) =>
      transact('readwrite', async (store) => {
        const [raw, count, meta] = await Promise.all([
          requestResult<unknown>(store.get(PREFIX + id)),
          requestResult(store.count(range())),
          requestResult<unknown>(store.get(TOTALS)),
        ])
        const current = decodeRecord(raw)
        if (expected !== undefined && current?.revision !== expected)
          throw new Error(
            'This draft changed or was removed. Reload the draft list before deleting it.',
          )
        const previous = totals(meta, count)
        if (!current) return
        const next = {
          sequence: previous.sequence + 1,
          count: count - 1,
          bytes: previous.bytes - draftBytes(current),
        }
        checkDraftTotals(next.count, next.bytes)
        await Promise.all([
          requestResult(store.delete(PREFIX + id)),
          requestResult(store.put({ key: TOTALS, schemaVersion: 1, ...next })),
        ])
      }),
  }
}
