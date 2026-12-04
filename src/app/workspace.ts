import {
  createMemorySessionRepository,
  type SessionRepository,
} from '../core/session/types'
import { createIndexedDbSessionRepository } from '../core/storage/sessionRepository'
import { createDraftService, type DraftService } from '../core/drafts/service'
import { createMemoryDraftRepository } from '../core/drafts/types'
import { createIndexedDbDraftRepository } from '../core/storage/draftRepository'
import {
  createPreferenceService,
  createMemoryPreferenceRepository,
} from '../core/preferences/service'
import { createIndexedDbPreferenceRepository } from '../core/storage/preferenceRepository'
import { createWorkspaceExportService } from '../core/export/service'
import { createIndexedDbExportReader } from '../core/storage/exportReader'
import type { ExportArtifact, ExportResult } from '../core/export/types'
import {
  createRefreshService,
  type RefreshService,
} from '../core/refresh/service'
import { validateStoredMetadata } from '../core/storage/readRepository'
import {
  createSettingsService,
  type SettingsService,
} from '../core/settings/service'
import { createMemorySettingsRepository } from '../core/settings/memoryRepository'
import { createIndexedDbSettingsRepository } from '../core/storage/settingsRepository'
import { createVfsService } from '../core/filesystem/service'
import { createMemoryVfsRepository } from '../core/filesystem/memoryRepository'
import { createIndexedDbVfsRepository } from '../core/storage/createRepository'
import type { ContentId, NodeId } from '../core/filesystem/types'
import type { DatabaseConnection } from '../core/storage/types'

const options = {
  now: Date.now,
  createNodeId: () => crypto.randomUUID() as NodeId,
  createContentId: () => crypto.randomUUID() as ContentId,
  createOperationId: () => crypto.randomUUID(),
}
export interface Workspace {
  readonly sessionRepository: SessionRepository
  readonly drafts: DraftService
  readonly preferences: ReturnType<typeof createPreferenceService>
  readonly vfs: ReturnType<typeof createVfsService>
  readonly settings: SettingsService
  readonly refresh: RefreshService
  readonly mode: 'persistent' | 'temporary'
  prepareExport(): Promise<ExportResult<ExportArtifact>>
  dispose(): void
}
export function persistentWorkspace(connection: DatabaseConnection): Workspace {
  const drafts = createDraftService(
    createIndexedDbDraftRepository(connection),
    true,
  )
  const preferences = createPreferenceService(
    createIndexedDbPreferenceRepository(connection),
  )
  const exporter = createWorkspaceExportService(
    createIndexedDbExportReader(connection),
    'persistent',
  )
  const settings = createSettingsService(
    createIndexedDbSettingsRepository(connection),
  )
  const refresh = createRefreshService({
    settings,
    preferences,
    validate: () => validateStoredMetadata(connection),
  })
  return {
    sessionRepository: createIndexedDbSessionRepository(connection),
    drafts,
    preferences,
    refresh,
    vfs: createVfsService(createIndexedDbVfsRepository(connection, options)),
    settings,
    mode: 'persistent',
    prepareExport: exporter.prepare,
    dispose: () => {
      drafts.dispose()
      preferences.dispose()
      refresh.dispose()
      settings.dispose()
      exporter.dispose()
      connection.close()
    },
  }
}
export function temporaryWorkspace(): Workspace {
  const drafts = createDraftService(createMemoryDraftRepository(), false)
  const preferences = createPreferenceService(
    createMemoryPreferenceRepository(),
  )
  const repository = createMemoryVfsRepository(options)
  if (!repository.ok) throw new Error(repository.error.message)
  const settingsRepository = createMemorySettingsRepository()
  const settings = createSettingsService(settingsRepository)
  const exporter = createWorkspaceExportService(
    async () => ({
      ok: true,
      value: {
        ...repository.value.snapshot(),
        theme: settingsRepository.getCommittedTheme(),
      },
    }),
    'temporary',
  )
  const refresh = createRefreshService({
    settings,
    preferences,
    validate: async () => ({ ok: true }),
  })
  return {
    sessionRepository: createMemorySessionRepository(),
    drafts,
    preferences,
    refresh,
    settings,
    vfs: createVfsService(repository.value),
    mode: 'temporary',
    prepareExport: exporter.prepare,
    dispose: () => {
      drafts.dispose()
      preferences.dispose()
      refresh.dispose()
      settings.dispose()
      exporter.dispose()
    },
  }
}
