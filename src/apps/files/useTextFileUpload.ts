import { useEffect, useRef, useState } from 'react'
import {
  decodeTextUpload,
  validateTextUpload,
} from '../../core/file-transfer/textFiles'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { NodeId } from '../../core/filesystem/types'
import { createErrorMessage } from './createError'

export function useTextFileUpload(
  vfs: Pick<VirtualFileSystem, 'createFile'>,
  parentId: NodeId,
  onUploaded: (id: NodeId) => void,
) {
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{
    message: string
    field?: 'file' | 'name'
  } | null>(null)
  const lifetime = useRef<AbortController | null>(null)
  const submitting = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => {
      controller.abort()
      submitting.current = false
    }
  }, [])
  async function upload() {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || submitting.current) return
    if (!file) {
      setError({
        message: 'Choose a text file from your computer.',
        field: 'file',
      })
      return
    }
    submitting.current = true
    setPending(true)
    setError(null)
    const current = () => !signal.aborted
    try {
      const source = validateTextUpload(file.name, file.size)
      const destination = validateTextUpload(name, file.size)
      if (!source.ok) {
        setError({ message: source.error.message, field: 'file' })
        return
      }
      if (!destination.ok) {
        setError({ message: destination.error.message, field: 'name' })
        return
      }
      const bytes = await file.arrayBuffer()
      if (!current()) return
      const content = decodeTextUpload(file.name, bytes)
      if (!content.ok) {
        setError({ message: content.error.message, field: 'file' })
        return
      }
      const result = await vfs.createFile(
        parentId,
        destination.value,
        content.value,
      )
      if (!current()) return
      if (result.ok) onUploaded(result.value)
      else
        setError({
          message:
            result.error.code === 'TOO_LARGE'
              ? 'The workspace text or file-count limit has been reached. Free space and try again.'
              : createErrorMessage(result.error.code),
          field:
            result.error.code === 'ALREADY_EXISTS' ||
            result.error.code === 'INVALID_NAME'
              ? 'name'
              : undefined,
        })
    } catch {
      if (current())
        setError({
          message:
            'The file could not be uploaded. Check that it is still available and try again.',
        })
    } finally {
      if (current()) {
        submitting.current = false
        setPending(false)
      }
    }
  }
  return {
    file,
    name,
    pending,
    error,
    upload,
    isPending: () => submitting.current,
    selectFile: (value: File | null) => {
      if (submitting.current) return
      setFile(value)
      setName(value?.name ?? '')
      setError(null)
    },
    rename: (value: string) => {
      if (!submitting.current) {
        setName(value)
        setError(null)
      }
    },
  }
}
