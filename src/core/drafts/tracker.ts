import type { NodeId } from '../filesystem/types'
import type { DraftInput } from './types'
import type { DraftService } from './service'
type SourceSnapshot =
  | { readonly status: 'loading' | 'error' }
  | {
      readonly status: 'ready'
      readonly fileId: NodeId | null
      readonly name: string
      readonly path: string
      readonly buffer: string
      readonly dirty: boolean
      readonly baselineRevision: number
    }
export type DraftStatus =
  | { readonly phase: 'idle' | 'pending' }
  | { readonly phase: 'saved'; readonly persistent: boolean }
  | { readonly phase: 'error'; readonly message: string }
export const NO_DRAFT: DraftStatus = Object.freeze({ phase: 'idle' })
export function createDraftTracker(
  service: DraftService,
  app: DraftInput['app'],
  source: {
    getSnapshot(): SourceSnapshot
    subscribe(listener: () => void): () => void
  },
  options: { id: string; now: () => number; delay: number } = {
    id: crypto.randomUUID(),
    now: Date.now,
    delay: 500,
  },
) {
  const listeners = new Set<() => void>()
  let status: DraftStatus = NO_DRAFT
  let candidate: DraftInput | null = null
  let generation = 0
  let handled = 0
  let persisted = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let flight: Promise<void> | null = null
  let off: (() => void) | null = null
  let release: (() => void) | null = null
  function publish(next: DraftStatus) {
    status = Object.freeze(next)
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        /* Observer only. */
      }
    }
  }
  function capture() {
    const document = source.getSnapshot()
    if (document.status !== 'ready') return
    const next: DraftInput | null = document.dirty
      ? {
          id: options.id,
          app,
          fileId: document.fileId,
          name: document.name,
          path: [...document.path].slice(-1024).join(''),
          baseRevision: document.baselineRevision,
          text: document.buffer,
          updatedAt: options.now(),
        }
      : null
    if (
      candidate?.text === next?.text &&
      candidate?.fileId === next?.fileId &&
      candidate?.name === next?.name &&
      candidate?.path === next?.path &&
      candidate?.baseRevision === next?.baseRevision
    )
      return
    candidate = next
    generation++
    publish({ phase: 'pending' })
    if (timer === null)
      timer = setTimeout(() => {
        timer = null
        void flush()
      }, options.delay)
  }
  function flush(): Promise<void> {
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (flight)
      return flight.then(() => (handled !== generation ? flush() : undefined))
    const operation = Promise.resolve()
      .then(async () => {
        while (handled !== generation) {
          const token = generation
          const draft = candidate
          try {
            if (draft) {
              await service.put(draft)
              persisted = true
            } else if (persisted) {
              await service.remove(options.id)
              persisted = false
            }
            handled = token
            if (token === generation)
              publish(
                draft
                  ? { phase: 'saved', persistent: service.persistent }
                  : { phase: 'idle' },
              )
          } catch (error) {
            handled = token
            if (token === generation)
              publish({
                phase: 'error',
                message:
                  error instanceof Error
                    ? error.message
                    : 'Recovery draft could not be saved. Retry to protect your edits.',
              })
            break
          }
        }
      })
      .finally(() => {
        if (flight === operation) flight = null
      })
    flight = operation
    return operation
  }
  return {
    getSnapshot: () => status,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    retry: () => {
      handled = -1
      void flush()
    },
    start: () => {
      if (off) return
      release = service.acquire(options.id, flush)
      off = source.subscribe(capture)
      capture()
    },
    stop: (discard: boolean) => {
      if (!off && !release) return
      off?.()
      off = null
      capture()
      if (discard) {
        candidate = null
        generation++
      }
      const previousRelease = release
      release = null
      void flush().finally(() => previousRelease?.())
    },
    flush,
  }
}
