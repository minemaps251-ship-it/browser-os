import { describe, expect, it, vi } from 'vitest'
import {
  createMemoryPreferenceRepository,
  createPreferenceService,
  decodePreferences,
  defaultPreferences,
  type ShellPreferences,
} from './service'
import { pinnedApps, reorderPinned } from './dock'
import { aboutManifest } from '../../apps/about/manifest'
import { filesManifest } from '../../apps/files/manifest'
import type { AppId } from '../shared/ids'

describe('desktop preferences', () => {
  it('merges patches into committed preferences despite stale service snapshots', async () => {
    const repository = createMemoryPreferenceRepository()
    const first = createPreferenceService(repository)
    const second = createPreferenceService(repository)
    await Promise.all([first.load(), second.load()])
    await first.update({ wallpaper: 'cool' })
    expect(second.getSnapshot().value.wallpaper).toBe('warm')
    await second.update({ reduceMotion: true })
    await first.load()
    expect(first.getSnapshot().value).toEqual({
      ...defaultPreferences,
      wallpaper: 'cool',
      reduceMotion: true,
    })
    expect(second.getSnapshot().value).toEqual(first.getSnapshot().value)
    await second.reset()
    expect(await repository.read()).toBe(defaultPreferences)
    first.dispose()
    second.dispose()
  })
  it('does not commit invalid patches', async () => {
    const repository = createMemoryPreferenceRepository()
    const preferences = createPreferenceService(repository)
    await preferences.update({ wallpaper: 'cool' })
    expect(
      await preferences.update({
        pinned: ['duplicate', 'duplicate'] as AppId[],
      }),
    ).toBe(false)
    expect(await repository.read()).toEqual({
      ...defaultPreferences,
      wallpaper: 'cool',
    })
    preferences.dispose()
  })
  it('waits for pending work and releases idle waiters on abort or disposal', async () => {
    let finish!: (value: ShellPreferences) => void
    const repository = createMemoryPreferenceRepository()
    vi.spyOn(repository, 'patch').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const preferences = createPreferenceService(repository)
    const saving = preferences.update({ wallpaper: 'cool' })
    const ready = vi.fn()
    const idle = preferences.whenIdle().then(ready)
    const controller = new AbortController()
    const cancelled = preferences.whenIdle(controller.signal)
    controller.abort()
    await cancelled
    expect(ready).not.toHaveBeenCalled()
    preferences.dispose()
    await idle
    expect(ready).toHaveBeenCalledOnce()
    finish({ ...defaultPreferences, wallpaper: 'cool' })
    expect(await saving).toBe(false)
    expect(preferences.getSnapshot().value).toBe(defaultPreferences)
  })
  it('validates preferences without accepting duplicate or unknown-shaped values', () => {
    expect(decodePreferences(undefined)).toBe(defaultPreferences)
    for (const invalid of [
      null,
      {},
      { ...defaultPreferences, pinned: ['a', 'a'] },
      { ...defaultPreferences, pinned: [1] },
      { ...defaultPreferences, wallpaper: 'bad' },
      { ...defaultPreferences, reduceMotion: 1 },
    ])
      expect(() => decodePreferences(invalid)).toThrow()
  })
  it('commits only after storage succeeds and keeps the last value on failure', async () => {
    const repository = createMemoryPreferenceRepository(),
      preferences = createPreferenceService(repository)
    await preferences.load()
    const write = vi
      .spyOn(repository, 'patch')
      .mockRejectedValueOnce(new Error('Quota exceeded'))
    expect(await preferences.update({ wallpaper: 'cool' })).toBe(false)
    expect(preferences.getSnapshot()).toMatchObject({
      value: { wallpaper: 'warm' },
      error: 'Quota exceeded',
      busy: false,
    })
    expect(await preferences.update({ wallpaper: 'cool' })).toBe(true)
    expect(write).toHaveBeenCalledTimes(2)
    const restored = createPreferenceService(repository)
    await restored.load()
    expect(restored.getSnapshot().value.wallpaper).toBe('cool')
  })
  it('rejects overlapping writes and ignores late results after disposal', async () => {
    let finish!: (value: ShellPreferences) => void
    const preferences = createPreferenceService({
      read: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
      patch: async () => defaultPreferences,
      reset: async () => defaultPreferences,
    })
    const loading = preferences.load()
    expect(await preferences.update({ wallpaper: 'cool' })).toBe(false)
    preferences.dispose()
    finish({ ...defaultPreferences, wallpaper: 'cool' })
    await loading
    expect(preferences.getSnapshot().value.wallpaper).toBe('warm')
  })
  it('preserves a saved empty Dock, filters unavailable apps and reorders deterministically', () => {
    const apps = [aboutManifest, filesManifest]
    expect(pinnedApps(apps, defaultPreferences)).toEqual(
      apps.map((app) => app.id),
    )
    expect(pinnedApps(apps, { ...defaultPreferences, pinned: [] })).toEqual([])
    expect(
      pinnedApps(apps, {
        ...defaultPreferences,
        pinned: ['missing' as AppId, filesManifest.id],
      }),
    ).toEqual([filesManifest.id])
    const ids = apps.map((app) => app.id)
    expect(reorderPinned(ids, ids[0], ids[1])).toEqual([ids[1], ids[0]])
    expect(reorderPinned(ids, 'missing' as AppId, ids[1])).toBe(ids)
  })
})
