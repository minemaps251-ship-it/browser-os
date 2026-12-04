import type { DraftInput, DraftRepository, RecoveryDraft } from './types'
export function createDraftService(
  repository: DraftRepository,
  persistent: boolean,
) {
  let records = new Map<string, RecoveryDraft>()
  const active = new Map<string, object>()
  const listeners = new Set<() => void>()
  const flushers = new Map<object, () => Promise<void>>()
  let disposed = false
  let generation = 0
  let loading: Promise<void> | null = null
  let snapshot = {
    items: [] as readonly RecoveryDraft[],
    loading: false,
    error: null as string | null,
  }
  function publish(patch: Partial<typeof snapshot> = {}) {
    if (disposed) return
    snapshot = {
      ...snapshot,
      ...patch,
      items: Object.freeze(
        [...records.values()]
          .filter((item) => !active.has(item.id))
          .sort(
            (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id),
          ),
      ),
    }
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        /* Observers do not own commits. */
      }
    }
  }
  return {
    persistent,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    load: () => {
      if (disposed) return Promise.resolve()
      if (loading) return loading
      const operation = Promise.resolve().then(async () => {
        publish({ loading: true, error: null })
        try {
          let token: number
          let items: readonly RecoveryDraft[]
          do {
            token = generation
            items = await repository.list()
          } while (!disposed && token !== generation)
          if (disposed) return
          records = new Map(items.map((item) => [item.id, item]))
          publish({ loading: false })
        } catch {
          publish({
            loading: false,
            error:
              'Saved drafts could not be loaded. Existing data has been kept. Retry when storage is available.',
          })
        } finally {
          if (loading === operation) loading = null
        }
      })
      loading = operation
      return operation
    },
    put: async (draft: DraftInput) => {
      if (disposed) throw new Error('Draft recovery is stopped.')
      const saved = await repository.put(draft)
      generation++
      if (!disposed) {
        records.set(saved.id, saved)
        publish()
      }
      return saved
    },
    remove: async (id: string, revision?: number) => {
      if (disposed) throw new Error('Draft recovery is stopped.')
      await repository.remove(id, revision)
      generation++
      records.delete(id)
      publish()
    },
    acquire: (id: string, flush: () => Promise<void>) => {
      const token = {}
      active.set(id, token)
      flushers.set(token, flush)
      publish()
      return () => {
        flushers.delete(token)
        if (active.get(id) === token) {
          active.delete(id)
          publish()
        }
      }
    },
    flush: async () => {
      await Promise.allSettled([...flushers.values()].map((flush) => flush()))
    },
    dispose: () => {
      disposed = true
      listeners.clear()
      flushers.clear()
      active.clear()
    },
  }
}
export type DraftService = ReturnType<typeof createDraftService>
