import { useEffect, useState } from 'react'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { NodeId } from '../../core/filesystem/types'

type DownloadState =
  | { phase: 'busy' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; url: string; name: string; byteLength: number }
export function useTextFileDownload(
  vfs: Pick<VirtualFileSystem, 'readFile'>,
  fileId: NodeId,
) {
  const [state, setState] = useState<DownloadState>({ phase: 'busy' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let url: string | null = null
    const current = () => active
    async function prepare() {
      setState({ phase: 'busy' })
      try {
        const result = await vfs.readFile(fileId)
        if (!current()) return
        if (!result.ok) {
          setState({
            phase: 'error',
            message:
              'The saved file could not be read. It may have been deleted, or storage is unavailable. Retry or choose another file.',
          })
          return
        }
        const bytes = new TextEncoder().encode(result.value.content.text)
        url = URL.createObjectURL(
          new Blob([bytes], { type: 'application/octet-stream' }),
        )
        setState({
          phase: 'ready',
          url,
          name: result.value.node.name.replace(/[\\/]/g, '_'),
          byteLength: bytes.byteLength,
        })
      } catch {
        if (current())
          setState({
            phase: 'error',
            message:
              'Your browser could not prepare this download. Please retry.',
          })
      }
    }
    void prepare()
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [vfs, fileId, attempt])
  return { state, retry: () => setAttempt((value) => value + 1) }
}
