import { normalizeName } from '../filesystem/names'
import { VFS_LIMITS } from '../filesystem/policy'
import type { FileContent, VfsResult } from '../filesystem/types'

export const TEXT_FILE_ACCEPT = '.txt,.md,.js,.ts,.json'
const supportedExtension = /\.(txt|md|js|ts|json)$/i

export function validateTextUpload(
  name: string,
  byteLength: number,
): VfsResult<string> {
  const normalized = normalizeName(name)
  if (!normalized.ok) return normalized
  if (!supportedExtension.test(normalized.value))
    return {
      ok: false,
      error: {
        code: 'INVALID_CONTENT',
        message: 'Choose a .txt, .md, .js, .ts or .json text file.',
      },
    }
  if (
    !Number.isSafeInteger(byteLength) ||
    byteLength < 0 ||
    byteLength > VFS_LIMITS.maxFileBytes
  )
    return {
      ok: false,
      error: {
        code: 'TOO_LARGE',
        message: 'Choose a file no larger than 1 MiB.',
      },
    }
  return normalized
}

/** Fatal decoding rejects malformed UTF-8; ignoreBOM preserves the BOM as text. */
export function decodeTextUpload(
  name: string,
  bytes: ArrayBuffer,
): VfsResult<FileContent> {
  const checked = validateTextUpload(name, bytes.byteLength)
  if (!checked.ok) return checked
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    )
  } catch {
    return {
      ok: false,
      error: {
        code: 'INVALID_CONTENT',
        message:
          'This file is not valid UTF-8. Save it as UTF-8 and try again.',
      },
    }
  }
  if (/(?![\t\n\r])\p{Cc}/u.test(text))
    return {
      ok: false,
      error: {
        code: 'INVALID_CONTENT',
        message:
          'This file contains binary or unsupported control characters. Choose a UTF-8 text file.',
      },
    }
  return { ok: true, value: { kind: 'text', encoding: 'utf-8', text } }
}
