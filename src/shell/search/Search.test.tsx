import { StrictMode } from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { BrowserOS } from '../../app/BrowserOS'
import { createBrowserRuntime } from '../../app/createRuntime'
import { ROOT_NODE_ID } from '../../core/filesystem/policy'
import type { FileSystemNode, VfsResult } from '../../core/filesystem/types'
import { deferred } from '../../test/fixtures'
import { useSearchMetadata } from './useSearchMetadata'
let restore: () => void
beforeEach(() => {
  const prototype = HTMLDialogElement.prototype
  const descriptors = Object.getOwnPropertyDescriptors(prototype)
  Object.defineProperty(prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    },
  })
  Object.defineProperty(prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    },
  })
  restore = () => {
    for (const name of ['showModal', 'close']) {
      if (descriptors[name])
        Object.defineProperty(prototype, name, descriptors[name])
      else Reflect.deleteProperty(prototype, name)
    }
  }
})
afterEach(() => {
  cleanup()
  restore()
  vi.restoreAllMocks()
})
async function fixture() {
  const runtime = createBrowserRuntime()
  const parent = await runtime.vfs.resolve('/home/user', ROOT_NODE_ID)
  if (!parent.ok) throw new Error('Home')
  const file = await runtime.vfs.createFile(parent.value, 'hello.txt', {
    kind: 'text',
    encoding: 'utf-8',
    text: 'Hello saved text',
  })
  if (!file.ok) throw new Error('File')
  return { runtime, fileId: file.value }
}
it('loads only metadata once per open, filters locally, updates renamed/deleted files and restores focus', async () => {
  const { runtime, fileId } = await fixture()
  const metadata = vi.spyOn(runtime.vfs, 'listMetadata')
  const read = vi.spyOn(runtime.vfs, 'readFile')
  const view = render(
    <StrictMode>
      <BrowserOS runtime={runtime} />
    </StrictMode>,
  )
  const user = userEvent.setup()
  try {
    await user.click(screen.getByRole('button', { name: 'Search' }))
    const input = screen.getByRole('combobox', { name: 'Search' })
    expect(input).toHaveFocus()
    await user.type(input, 'hello')
    expect(
      await screen.findByRole('option', { name: /hello.txt/ }),
    ).toHaveTextContent('/home/user/hello.txt')
    const reads = metadata.mock.calls.length
    await user.clear(input)
    await user.type(input, 'missing')
    await user.clear(input)
    await user.type(input, 'hello')
    expect(metadata).toHaveBeenCalledTimes(reads)
    expect(read).not.toHaveBeenCalled()
    await act(async () => {
      await runtime.vfs.rename(fileId, 'renamed.txt')
    })
    await user.clear(input)
    await user.type(input, 'renamed')
    expect(
      await screen.findByRole('option', { name: /renamed.txt/ }),
    ).toHaveTextContent('/home/user/renamed.txt')
    await act(async () => {
      await runtime.vfs.remove(fileId, { recursive: false })
    })
    await waitFor(() =>
      expect(
        within(screen.getByRole('listbox')).queryByRole('option'),
      ).toBeNull(),
    )
    fireEvent(
      screen.getByRole('dialog'),
      new Event('cancel', { cancelable: true }),
    )
    expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus()
  } finally {
    view.unmount()
    runtime.dispose()
  }
})
it('keeps application search usable after file provider failure, retries and ignores IME Enter', async () => {
  const { runtime } = await fixture()
  const metadata = vi
    .spyOn(runtime.vfs, 'listMetadata')
    .mockRejectedValueOnce(new Error('Denied'))
  const launch = vi.spyOn(runtime, 'launch')
  const view = render(<BrowserOS runtime={runtime} />)
  const user = userEvent.setup()
  try {
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Applications and actions are still available',
    )
    await user.click(screen.getByRole('button', { name: 'Retry file search' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(metadata).toHaveBeenCalledTimes(2)
    const input = screen.getByRole('combobox', { name: 'Search' })
    await user.type(input, 'Settings')
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(launch).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    await screen.findByRole('region', { name: 'Settings window' })
    expect(launch).toHaveBeenCalledOnce()
  } finally {
    view.unmount()
    runtime.dispose()
  }
})
it('reopens the query with an error when a selected stable file ID is no longer available', async () => {
  const { runtime, fileId } = await fixture()
  const open = vi.spyOn(runtime, 'openFile').mockResolvedValueOnce({
    ok: false,
    code: 'NOT_FOUND',
    message: 'This file is no longer available.',
  })
  const view = render(<BrowserOS runtime={runtime} />)
  const user = userEvent.setup()
  try {
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'hello')
    await user.click(await screen.findByRole('option', { name: /hello.txt/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'no longer available',
    )
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveValue(
      'hello',
    )
    expect(open).toHaveBeenCalledWith(fileId)
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveFocus()
  } finally {
    view.unmount()
    runtime.dispose()
  }
})
it('discards an invalidated metadata response and ignores work after unmount', async () => {
  const { runtime, fileId } = await fixture()
  const original = await runtime.vfs.listMetadata()
  const pending = deferred<VfsResult<readonly FileSystemNode[]>>()
  const metadata = vi
    .spyOn(runtime.vfs, 'listMetadata')
    .mockReturnValueOnce(pending.promise)
  const view = renderHook(() => useSearchMetadata(runtime.vfs, runtime.refresh))
  await act(async () => {
    await runtime.vfs.rename(fileId, 'latest.txt')
  })
  await act(async () => pending.resolve(original))
  await waitFor(() => expect(view.result.current.loading).toBe(false))
  expect(metadata).toHaveBeenCalledTimes(2)
  expect(
    view.result.current.nodes.some((node) => node.name === 'latest.txt'),
  ).toBe(true)
  await act(async () => {
    await runtime.refresh.request()
  })
  await waitFor(() => expect(metadata).toHaveBeenCalledTimes(3))
  const late = deferred<VfsResult<readonly FileSystemNode[]>>()
  metadata.mockReturnValueOnce(late.promise)
  act(() => view.result.current.retry())
  view.unmount()
  await act(async () => late.resolve(original))
  runtime.dispose()
})
