import { normalizeName } from '../filesystem/names'
import { prepareTextContent } from '../filesystem/content'
import type { NodeId } from '../filesystem/types'
export const DRAFT_LIMITS = Object.freeze({
  maxFileBytes: 1024 * 1024,
  maxBytes: 10 * 1024 * 1024,
  maxCount: 50,
})
export interface DraftInput {
  readonly id: string
  readonly app: 'notes' | 'editor'
  readonly fileId: NodeId | null
  readonly name: string
  readonly path: string
  readonly baseRevision: number
  readonly text: string
  readonly updatedAt: number
}
export interface RecoveryDraft extends DraftInput {
  readonly revision: number
}
export interface DraftRepository {
  list(): Promise<readonly RecoveryDraft[]>
  put(draft: DraftInput): Promise<RecoveryDraft>
  remove(id: string, expectedRevision?: number): Promise<void>
}
export function draftBytes(value: DraftInput): number {
  if (
    !value ||
    typeof value.id !== 'string' ||
    !/^[a-zA-Z0-9-]{1,100}$/.test(value.id) ||
    !['notes', 'editor'].includes(value.app) ||
    (value.fileId !== null &&
      (typeof value.fileId !== 'string' || !value.fileId)) ||
    typeof value.name !== 'string' ||
    !value.name ||
    [...value.name].length > 255 ||
    typeof value.path !== 'string' ||
    value.path.length > 2048 ||
    !Number.isSafeInteger(value.baseRevision) ||
    value.baseRevision < 0 ||
    !Number.isFinite(value.updatedAt) ||
    value.updatedAt < 0
  )
    throw new Error(
      'Recovery draft data is invalid. Existing drafts have been kept.',
    )
  const name = normalizeName(value.name)
  if (
    !name.ok ||
    name.value !== value.name ||
    /\p{Cc}|\p{Surrogate}/u.test(value.path)
  )
    throw new Error(
      'Recovery draft metadata is invalid. Existing drafts have been kept.',
    )
  const content = prepareTextContent({
    kind: 'text',
    encoding: 'utf-8',
    text: value.text,
  })
  if (!content.ok || content.value.byteLength > DRAFT_LIMITS.maxFileBytes)
    throw new Error('A recovery draft must be valid Unicode text up to 1 MiB.')
  return content.value.byteLength
}
export function decodeDraft(raw: unknown): RecoveryDraft {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('id' in raw) ||
    !('revision' in raw) ||
    !Number.isSafeInteger(raw.revision) ||
    (raw.revision as number) < 1
  )
    throw new Error(
      'Saved recovery drafts could not be verified. Existing data has been kept.',
    )
  const draft = raw as RecoveryDraft
  draftBytes(draft)
  return Object.freeze({
    id: draft.id,
    app: draft.app,
    fileId: draft.fileId,
    name: draft.name,
    path: draft.path,
    baseRevision: draft.baseRevision,
    text: draft.text,
    updatedAt: draft.updatedAt,
    revision: draft.revision,
  })
}
export function checkDraftTotals(count: number, bytes: number) {
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    count > DRAFT_LIMITS.maxCount ||
    bytes > DRAFT_LIMITS.maxBytes
  )
    throw new Error(
      'Recovery draft storage limit reached (50 drafts / 10 MiB). Delete unused drafts and retry.',
    )
}
export function createMemoryDraftRepository(): DraftRepository {
  const records = new Map<string, RecoveryDraft>()
  let sequence = 0
  return {
    list: async () => Object.freeze([...records.values()]),
    put: async (draft) => {
      const size = draftBytes(draft)
      let total = size
      for (const existing of records.values())
        if (existing.id !== draft.id) total += draftBytes(existing)
      checkDraftTotals(records.size + (records.has(draft.id) ? 0 : 1), total)
      const saved = decodeDraft({
        ...draft,
        revision: sequence + 1,
      })
      sequence = saved.revision
      records.set(saved.id, saved)
      return saved
    },
    remove: async (id, expected) => {
      const current = records.get(id)
      if (expected !== undefined && current?.revision !== expected)
        throw new Error(
          'This draft changed or was removed. Reload the draft list before deleting it.',
        )
      records.delete(id)
    },
  }
}
