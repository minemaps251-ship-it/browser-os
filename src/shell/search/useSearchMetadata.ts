import { useEffect, useRef, useState } from 'react'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { FileSystemNode } from '../../core/filesystem/types'
import type { RefreshService } from '../../core/refresh/service'

export function useSearchMetadata(
  vfs: Pick<VirtualFileSystem, 'listMetadata' | 'subscribe'>,
  refresh: RefreshService,
) {
  const [snapshot, setSnapshot] = useState<{
    nodes: readonly FileSystemNode[]
    loading: boolean
    error: string | null
  }>({ nodes: [], loading: true, error: null })
  const retry = useRef(() => {})
  useEffect(() => {
    let active = true
    let requested = false
    let running = false
    let revision = refresh.getSnapshot().revision
    async function load() {
      requested = true
      if (running) return
      running = true
      setSnapshot((previous) => ({ ...previous, loading: true, error: null }))
      while (active && requested) {
        requested = false
        try {
          const result = await vfs.listMetadata()
          if (!active) return
          if (requested) continue
          setSnapshot(
            result.ok
              ? { nodes: result.value, loading: false, error: null }
              : {
                  nodes: [],
                  loading: false,
                  error:
                    'Files could not be searched. Applications and actions are still available.',
                },
          )
        } catch {
          if (active && !requested)
            setSnapshot({
              nodes: [],
              loading: false,
              error:
                'Files could not be searched. Applications and actions are still available.',
            })
        }
      }
      running = false
    }
    retry.current = () => {
      void load()
    }
    const unsubscribe = vfs.subscribe({ kind: 'all' }, (event) => {
      if (
        event.metadataIds.length ||
        event.pathIds.length ||
        event.directoryIds.length ||
        event.removedIds.length
      )
        void load()
    })
    const unrefresh = refresh.subscribe(() => {
      const next = refresh.getSnapshot().revision
      if (next !== revision) {
        revision = next
        void load()
      }
    })
    void load()
    return () => {
      active = false
      unsubscribe()
      unrefresh()
      retry.current = () => {}
    }
  }, [vfs, refresh])
  return { ...snapshot, retry: () => retry.current() }
}
