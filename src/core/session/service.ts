import type { Runtime } from '../runtime/service'
import type { ProcessId, WindowId } from '../shared/ids'
import type { VirtualFileSystem } from '../filesystem/service'
import {
  SESSION_LIMITS,
  decodeSession,
  decodeDocuments,
  emptySession,
  type SessionData,
  type SessionDocuments,
  type SessionRecord,
  type SessionRepository,
  type SessionWindow,
} from './types'

export function createSessionService(deps: {
  repository: SessionRepository
  runtime: Runtime
  vfs: Pick<VirtualFileSystem, 'stat'>
  applyLayout: (id: WindowId, layout: SessionWindow) => void
}) {
  const { runtime, repository } = deps
  let snapshot = {
    phase: 'loading' as 'loading' | 'restoring' | 'ready',
    enabled: false,
    busy: false,
    error: null as string | null,
    notice: null as string | null,
    saved: false,
  }
  const listeners = new Set<() => void>()
  const documents = new Map<ProcessId, () => SessionDocuments>()
  const contributions = new Map<ProcessId, () => void>()
  let record: SessionRecord | null = null
  let initial: Promise<void> | null = null
  let disposed = false
  let blocked = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let flight: Promise<boolean> | null = null
  let pending = false
  function publish(patch: Partial<typeof snapshot>) {
    if (disposed) return
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        /* Observer only. */
      }
    }
  }
  function capture(): SessionData {
    const state = runtime.windows.getState()
    const processes = runtime.listProcesses()
    const ids = state.order.filter((id) =>
      processes.some(
        (p) => p.id === state.byId[id]?.processId && p.status === 'running',
      ),
    )
    if (ids.length > SESSION_LIMITS.windows)
      throw new Error(
        'Workspace session supports up to 20 windows. Close extra windows and choose Save this workspace instead.',
      )
    const windows = ids.map((id): SessionWindow => {
      const window = state.byId[id]!
      const process = processes.find((p) => p.id === window.processId)!
      const contribution = documents.get(process.id)
      const input = process.launchInput
      const fallback: SessionDocuments =
        input.kind === 'documents'
          ? input
          : runtime.registry.get(process.appId)?.fileAssociations?.length
            ? { fileIds: [process.documentFileId], activeIndex: 0 }
            : { fileIds: [], activeIndex: null }
      return {
        appId: window.appId,
        bounds: window.bounds,
        placement: window.placement,
        status: window.status,
        ...decodeDocuments(contribution ? contribution() : fallback),
      }
    })
    const focused = state.focusedId ? ids.indexOf(state.focusedId) : -1
    return decodeSession({
      enabled: true,
      windows,
      focusedIndex: focused >= 0 ? focused : null,
    })
  }
  function schedule() {
    if (disposed || snapshot.phase !== 'ready' || !snapshot.enabled || blocked)
      return
    if (!flight && record) {
      try {
        if (JSON.stringify(capture()) === JSON.stringify(record.value)) return
      } catch {
        /* Report validation through the save path. */
      }
    }
    pending = true
    publish({ saved: false })
    if (timer === null)
      timer = setTimeout(() => {
        timer = null
        void flush()
      }, 500)
  }
  const offWindows = runtime.windows.subscribe(schedule)
  async function save(enabled: boolean): Promise<boolean> {
    if (disposed || !record) return false
    if (flight) return false
    const operation = Promise.resolve()
      .then(async () => {
        pending = false
        publish({ busy: true, error: null })
        try {
          const value = enabled ? capture() : emptySession
          if (JSON.stringify(value) !== JSON.stringify(record!.value))
            record = await repository.write(value, record!.revision)
          if (disposed) return false
          blocked = false
          publish({ enabled, busy: false, saved: enabled })
          return true
        } catch (error) {
          blocked = true
          pending = false
          publish({
            busy: false,
            saved: false,
            error:
              error instanceof Error
                ? error.message
                : 'Workspace session could not be saved. Your open documents have been kept.',
          })
          return false
        }
      })
      .finally(() => {
        if (enabled && !blocked && !disposed && record) {
          try {
            if (JSON.stringify(capture()) !== JSON.stringify(record.value))
              pending = true
          } catch {
            pending = true
          }
        }
        if (flight === operation) flight = null
        if (pending && !blocked && !disposed) schedule()
      })
    flight = operation
    return operation
  }
  async function flush(): Promise<boolean> {
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (flight) {
      await flight
      return pending ? flush() : !blocked
    }
    if (
      !pending ||
      blocked ||
      !snapshot.enabled ||
      snapshot.phase !== 'ready' ||
      disposed
    )
      return !blocked
    return save(true)
  }
  async function restore(value: SessionData) {
    publish({ phase: 'restoring' })
    let skipped = 0
    let launchFailed = false
    const restored = new Map<number, WindowId>()
    for (const [index, entry] of value.windows.entries()) {
      if (disposed) return
      const manifest = runtime.registry.get(entry.appId)
      if (!manifest) {
        skipped++
        continue
      }
      const fileIds: (typeof entry.fileIds)[number][] = []
      let activeIndex: number | null = null
      for (const [position, id] of entry.fileIds.entries()) {
        if (id !== null) {
          const node = await deps.vfs.stat(id)
          if (disposed) return
          if (!node.ok && node.error.code !== 'NOT_FOUND')
            throw new Error(
              'A saved document could not be verified. The previous workspace session has been kept; retry after storage is available.',
            )
          if (!node.ok || node.value.kind !== 'file') {
            skipped++
            continue
          }
        }
        if (position === entry.activeIndex) activeIndex = fileIds.length
        fileIds.push(id)
      }
      if (entry.fileIds.length && !fileIds.length) {
        continue
      }
      if (fileIds.length && activeIndex === null) activeIndex = 0
      if (fileIds.length && !manifest.fileAssociations?.length) {
        skipped++
        continue
      }
      const input =
        manifest.fileOpenPolicy === 'reuse-window'
          ? { kind: 'documents' as const, fileIds, activeIndex }
          : fileIds[0]
            ? { kind: 'file' as const, fileId: fileIds[0] }
            : { kind: 'default' as const }
      const launched = await runtime.launch(entry.appId, input)
      if (disposed) return
      if (!launched.ok) {
        launchFailed = true
        skipped++
        continue
      }
      deps.applyLayout(launched.windowId, entry)
      restored.set(index, launched.windowId)
    }
    if (disposed) return
    const focused =
      value.focusedIndex !== null ? restored.get(value.focusedIndex) : null
    if (focused) runtime.focusWindow(focused)
    if (launchFailed) {
      blocked = true
      publish({
        error:
          'Some applications could not be reopened. The previous saved session has been kept. Reload to retry, or choose Save this workspace instead in Settings.',
      })
    }
    publish({
      notice: skipped
        ? `Workspace restored. ${skipped} unavailable file(s) or application(s) were skipped; saved files and recovery drafts were kept.`
        : value.windows.length
          ? 'Previous workspace restored. Unsaved text is available through recovery drafts.'
          : null,
    })
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start: () => {
      if (initial) return initial
      initial = Promise.resolve().then(async () => {
        try {
          record = await repository.read()
          if (disposed) return
          publish({ enabled: record.value.enabled })
          if (record.value.enabled) await restore(record.value)
        } catch (error) {
          blocked = true
          publish({
            error:
              error instanceof Error
                ? error.message
                : 'The previous workspace could not be read. Existing data has been kept.',
          })
        }
        if (!disposed) {
          publish({ phase: 'ready' })
          schedule()
        }
      })
      return initial
    },
    setEnabled: async (enabled: boolean) => {
      if (snapshot.phase !== 'ready' || snapshot.busy || disposed) return false
      if (timer !== null) clearTimeout(timer)
      timer = null
      return save(enabled)
    },
    saveThisWorkspace: async () => {
      if (snapshot.busy || disposed) return false
      publish({ busy: true, error: null })
      try {
        record = await repository.read()
      } catch (error) {
        publish({
          busy: false,
          error:
            error instanceof Error
              ? error.message
              : 'Workspace session could not be read.',
        })
        return false
      }
      if (disposed) return false
      publish({ busy: false })
      return save(true)
    },
    registerDocuments: (
      processId: ProcessId,
      source: {
        getSnapshot: () => SessionDocuments
        subscribe: (listener: () => void) => () => void
      },
    ) => {
      if (disposed) return () => {}
      contributions.get(processId)?.()
      const read = source.getSnapshot
      documents.set(processId, read)
      const off = source.subscribe(schedule)
      contributions.set(processId, off)
      schedule()
      return () => {
        off()
        if (documents.get(processId) === read) {
          documents.delete(processId)
          contributions.delete(processId)
        }
      }
    },
    changed: schedule,
    flush,
    dismissNotice: () => publish({ notice: null }),
    dispose: () => {
      disposed = true
      if (timer !== null) clearTimeout(timer)
      offWindows()
      contributions.forEach((off) => off())
      contributions.clear()
      documents.clear()
      listeners.clear()
    },
  }
}
export type SessionService = ReturnType<typeof createSessionService>
