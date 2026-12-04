import type { AppId } from '../shared/ids'
import type { NodeId } from '../filesystem/types'
import type { Bounds, WindowInstance } from '../windows/service'
import type { Tile } from '../windows/tiling'
const tileOrder: readonly Tile[] = [
  'left',
  'right',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
]

export const SESSION_LIMITS = { windows: 20, documents: 20 } as const
export interface SessionDocuments {
  readonly fileIds: readonly (NodeId | null)[]
  readonly activeIndex: number | null
}
export interface SessionWindow extends SessionDocuments {
  readonly appId: AppId
  readonly bounds: Bounds
  readonly placement: WindowInstance['placement']
  readonly status: WindowInstance['status']
}
export interface SessionData {
  readonly enabled: boolean
  readonly windows: readonly SessionWindow[]
  readonly focusedIndex: number | null
}
export interface SessionRecord {
  readonly revision: number
  readonly value: SessionData
}
export const emptySession: SessionData = Object.freeze({
  enabled: false,
  windows: Object.freeze([]),
  focusedIndex: null,
})
export interface SessionRepository {
  read(): Promise<SessionRecord>
  write(value: SessionData, expectedRevision: number): Promise<SessionRecord>
}
function invalid(): never {
  throw new Error(
    'The saved workspace session is invalid or unsupported. Existing data has been kept.',
  )
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}
function index(value: unknown, length: number): number | null {
  if (value === null) return null
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value >= length
  )
    invalid()
  return value
}
function bounds(value: unknown): Bounds {
  const raw = object(value)
  for (const key of ['x', 'y', 'width', 'height'])
    if (
      typeof raw[key] !== 'number' ||
      !Number.isFinite(raw[key]) ||
      (raw[key] as number) < (key === 'x' || key === 'y' ? 0 : 1) ||
      (raw[key] as number) > 100000
    )
      invalid()
  return Object.freeze({
    x: raw.x as number,
    y: raw.y as number,
    width: raw.width as number,
    height: raw.height as number,
  })
}
export function decodeDocuments(value: unknown): SessionDocuments {
  const raw = object(value)
  if (
    !Array.isArray(raw.fileIds) ||
    raw.fileIds.length > SESSION_LIMITS.documents ||
    raw.fileIds.some(
      (id) =>
        id !== null &&
        (typeof id !== 'string' ||
          !id ||
          id.length > 200 ||
          /\p{Cc}|\p{Surrogate}/u.test(id)),
    )
  )
    invalid()
  const ids = raw.fileIds as (NodeId | null)[]
  const files = ids.filter((id) => id !== null)
  if (new Set(files).size !== files.length) invalid()
  const active = index(raw.activeIndex, ids.length)
  if (ids.length && active === null) invalid()
  return Object.freeze({
    fileIds: Object.freeze([...ids]),
    activeIndex: active,
  })
}
export function decodeSession(value: unknown): SessionData {
  const raw = object(value)
  if (
    typeof raw.enabled !== 'boolean' ||
    !Array.isArray(raw.windows) ||
    raw.windows.length > SESSION_LIMITS.windows
  )
    invalid()
  const windows = raw.windows.map((item): SessionWindow => {
    const row = object(item)
    if (
      typeof row.appId !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(row.appId) ||
      !['visible', 'minimized'].includes(String(row.status))
    )
      invalid()
    const position = object(row.placement)
    let placement: WindowInstance['placement']
    if (position.kind === 'normal') placement = { kind: 'normal' }
    else if (position.kind === 'maximized')
      placement = {
        kind: 'maximized',
        restoreBounds: bounds(position.restoreBounds),
      }
    else if (
      position.kind === 'tiled' &&
      tileOrder.includes(position.tile as (typeof tileOrder)[number])
    )
      placement = {
        kind: 'tiled',
        tile: position.tile as (typeof tileOrder)[number],
        restoreBounds: bounds(position.restoreBounds),
      }
    else invalid()
    return Object.freeze({
      appId: row.appId as AppId,
      bounds: bounds(row.bounds),
      placement: Object.freeze(placement),
      status: row.status as WindowInstance['status'],
      ...decodeDocuments(row),
    })
  })
  const focused = index(raw.focusedIndex, windows.length)
  if (focused !== null && windows[focused].status !== 'visible') invalid()
  if (!raw.enabled && windows.length) invalid()
  return Object.freeze({
    enabled: raw.enabled,
    windows: Object.freeze(windows),
    focusedIndex: focused,
  })
}
export function decodeSessionRecord(raw: unknown): SessionRecord {
  if (raw === undefined) return { revision: 0, value: emptySession }
  const value = object(raw)
  if (
    value.schemaVersion !== 1 ||
    value.key !== 'workspace-session' ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    value.revision >= Number.MAX_SAFE_INTEGER
  )
    invalid()
  return { revision: value.revision, value: decodeSession(value.value) }
}
export function checkRevision(current: SessionRecord, expected: number) {
  if (current.revision !== expected)
    throw new Error(
      'The saved workspace changed in another browser tab. Use “Save this workspace instead” to choose this tab explicitly.',
    )
}
export function createMemorySessionRepository(): SessionRepository {
  let current: SessionRecord = { revision: 0, value: emptySession }
  return {
    read: async () => current,
    write: async (value, expected) => {
      checkRevision(current, expected)
      current = { revision: current.revision + 1, value: decodeSession(value) }
      return current
    },
  }
}
