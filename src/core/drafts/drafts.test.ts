import { afterEach, expect, it, vi } from 'vitest'
import {
  createMemoryDraftRepository,
  decodeDraft,
  type DraftInput,
  type RecoveryDraft,
} from './types'
import { createDraftService } from './service'
import { createDraftTracker } from './tracker'
import { deferred } from '../../test/fixtures'
const input: DraftInput = {
  id: 'draft-one',
  app: 'notes',
  fileId: null,
  name: 'Untitled',
  path: '',
  baseRevision: 0,
  text: 'Привет 🌍',
  updatedAt: 1,
}
afterEach(() => vi.useRealTimers())
it('versions drafts, rejects stale deletes and invalid data, and enforces count and UTF-8 byte budgets without losing the previous copy', async () => {
  const repository = createMemoryDraftRepository()
  const first = await repository.put(input)
  const second = await repository.put({ ...input, text: 'newer' })
  expect(second.revision).toBe(first.revision + 1)
  await expect(repository.remove(input.id, first.revision)).rejects.toThrow(
    'changed',
  )
  expect((await repository.list())[0].text).toBe('newer')
  for (const invalid of [
    { ...first, id: 1 },
    { ...first, text: '\ud800' },
    { ...first, revision: 0 },
    { ...first, updatedAt: -1 },
    { ...first, path: '/bad\u0000path' },
    { ...first, name: '../bad' },
    { ...first, name: 'e\u0301.txt' },
  ])
    expect(() => decodeDraft(invalid)).toThrow()
  await expect(
    repository.put({ ...input, text: '🌍'.repeat(262145) }),
  ).rejects.toThrow('1 MiB')
  expect((await repository.list())[0].text).toBe('newer')
  await repository.remove(input.id, second.revision)
  const recreated = await repository.put(input)
  expect(recreated.revision).toBeGreaterThan(second.revision)
  await expect(repository.remove(input.id, second.revision)).rejects.toThrow(
    'changed',
  )
  await repository.remove(input.id, recreated.revision)
  for (let index = 0; index < 50; index++)
    await repository.put({ ...input, id: `draft-${index}`, text: '' })
  await expect(repository.put({ ...input, id: 'extra' })).rejects.toThrow(
    '50 drafts',
  )
  expect(await repository.list()).toHaveLength(50)
  const large = createMemoryDraftRepository()
  for (let index = 0; index < 10; index++)
    await large.put({
      ...input,
      id: `large-${index}`,
      text: 'a'.repeat(1024 * 1024),
    })
  await expect(large.put({ ...input, id: 'over-budget' })).rejects.toThrow(
    '10 MiB',
  )
  expect(await large.list()).toHaveLength(10)
})
function fixture() {
  const repository = createMemoryDraftRepository()
  const service = createDraftService(repository, true)
  let snapshot = {
    status: 'ready' as const,
    fileId: null,
    name: 'Untitled',
    path: '',
    buffer: '',
    dirty: false,
    baselineRevision: 0,
  }
  const listeners = new Set<() => void>()
  const tracker = createDraftTracker(
    service,
    'notes',
    {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
    { id: 'tracked', now: () => 1, delay: 500 },
  )
  const edit = (buffer: string, dirty = true) => {
    snapshot = { ...snapshot, buffer, dirty }
    listeners.forEach((listener) => listener())
  }
  tracker.start()
  return { repository, service, tracker, edit }
}
it('coalesces continuous edits on a bounded interval, reports only committed drafts, and removes a draft when the document becomes clean', async () => {
  vi.useFakeTimers()
  const f = fixture()
  const put = vi.spyOn(f.repository, 'put')
  f.edit('one')
  await vi.advanceTimersByTimeAsync(250)
  f.edit('two')
  await vi.advanceTimersByTimeAsync(250)
  expect(put).toHaveBeenCalledOnce()
  expect((await f.repository.list())[0].text).toBe('two')
  expect(f.tracker.getSnapshot()).toEqual({ phase: 'saved', persistent: true })
  expect(f.service.getSnapshot().items).toHaveLength(0)
  f.edit('two', false)
  await f.tracker.flush()
  expect(await f.repository.list()).toHaveLength(0)
  f.tracker.stop(false)
  f.service.dispose()
})
it('serializes newer edits and a final discard behind an in-flight write so late writes cannot resurrect a draft', async () => {
  const f = fixture()
  const pending = deferred<RecoveryDraft>()
  const original = f.repository.put
  vi.spyOn(f.repository, 'put').mockImplementationOnce(async (draft) => {
    await pending.promise
    return original(draft)
  })
  f.edit('first')
  const first = f.tracker.flush()
  await Promise.resolve()
  expect(f.tracker.getSnapshot().phase).toBe('pending')
  f.edit('newer')
  f.tracker.stop(true)
  pending.resolve({ ...input, revision: 1 })
  await first
  await vi.waitFor(async () =>
    expect(await f.repository.list()).toHaveLength(0),
  )
  expect(f.tracker.getSnapshot().phase).toBe('idle')
  f.tracker.stop(false)
  await f.tracker.flush()
  expect(await f.repository.list()).toHaveLength(0)
  f.service.dispose()
})
it('keeps the previous draft on quota failure and retries the latest text', async () => {
  const f = fixture()
  f.edit('previous')
  await f.tracker.flush()
  vi.spyOn(f.repository, 'put').mockRejectedValueOnce(
    new Error('Draft quota full'),
  )
  f.edit('latest')
  await f.tracker.flush()
  expect(f.tracker.getSnapshot()).toMatchObject({
    phase: 'error',
    message: 'Draft quota full',
  })
  expect((await f.repository.list())[0].text).toBe('previous')
  f.tracker.retry()
  await f.tracker.flush()
  expect((await f.repository.list())[0].text).toBe('latest')
  f.tracker.stop(false)
  await f.service.flush()
  f.service.dispose()
})
it('preserves interrupted sessions and tolerates start/stop replay without losing the active visibility flusher', async () => {
  const f = fixture()
  f.edit('survives reload')
  f.tracker.stop(false)
  f.tracker.start()
  await f.service.flush()
  f.edit('newest')
  await f.service.flush()
  expect((await f.repository.list())[0].text).toBe('newest')
  expect(f.service.getSnapshot().items).toHaveLength(0)
  f.tracker.stop(false)
  await vi.waitFor(() => expect(f.service.getSnapshot().items).toHaveLength(1))
  f.service.dispose()
})
it('does not replace a newly committed draft with a stale initial list and supports retry after read failure', async () => {
  const repository = createMemoryDraftRepository()
  const pending = deferred<readonly RecoveryDraft[]>()
  vi.spyOn(repository, 'list').mockReturnValueOnce(pending.promise)
  const service = createDraftService(repository, true)
  const loading = service.load()
  await Promise.resolve()
  await service.put(input)
  pending.resolve([])
  await loading
  expect(service.getSnapshot().items).toHaveLength(1)
  vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('Denied'))
  await service.load()
  expect(service.getSnapshot()).toMatchObject({ error: expect.any(String) })
  expect(service.getSnapshot().items).toHaveLength(1)
  await service.load()
  expect(service.getSnapshot().error).toBeNull()
  service.dispose()
})
