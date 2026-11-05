import { StrictMode, createRef } from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UploadTextFileDialog } from './UploadTextFileDialog'
import { DownloadTextFileDialog } from './DownloadTextFileDialog'
import type {
  NodeId,
  VfsResult,
  DocumentRead,
} from '../../core/filesystem/types'
import { deferred } from '../../test/fixtures'
import { VFS_LIMITS } from '../../core/filesystem/policy'

const parent = 'parent' as NodeId
const fileId = 'file' as NodeId
let restoreDialogs: () => void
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
  restoreDialogs = () => {
    for (const name of ['showModal', 'close']) {
      if (descriptors[name])
        Object.defineProperty(prototype, name, descriptors[name])
      else Reflect.deleteProperty(prototype, name)
    }
  }
})
afterEach(() => {
  cleanup()
  restoreDialogs()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function hostFile(name = 'hello.txt', text = 'Привет\r\n') {
  const file = new File([text], name)
  const read = vi.fn(async () => new TextEncoder().encode(text).buffer)
  Object.defineProperty(file, 'arrayBuffer', { value: read })
  return { file, read }
}
function uploadFixture() {
  const createFile = vi
    .fn<
      import('../../core/filesystem/service').VirtualFileSystem['createFile']
    >()
    .mockResolvedValue({ ok: true, value: fileId })
  const onUploaded = vi.fn(),
    onCancel = vi.fn()
  const trigger = createRef<HTMLButtonElement>()
  const view = render(
    <StrictMode>
      <button ref={trigger}>Upload</button>
      <UploadTextFileDialog
        destination={{ parentId: parent, parentName: 'Documents' }}
        vfs={{ createFile }}
        returnFocus={trigger}
        onUploaded={onUploaded}
        onCancel={onCancel}
      />
    </StrictMode>,
  )
  return {
    createFile,
    onUploaded,
    onCancel,
    view,
    user: userEvent.setup({ applyAccept: false }),
  }
}
it('uploads once to the captured directory and permits renaming a collision without overwriting', async () => {
  const f = uploadFixture()
  const source = hostFile()
  expect(screen.getByLabelText('File from computer')).toHaveFocus()
  await f.user.upload(screen.getByLabelText('File from computer'), source.file)
  f.createFile.mockResolvedValueOnce({
    ok: false,
    error: { code: 'ALREADY_EXISTS', message: 'Collision' },
  })
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Choose another name',
  )
  expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('textbox')).toHaveValue('hello.txt')
  await f.user.clear(screen.getByRole('textbox'))
  await f.user.type(screen.getByRole('textbox'), 'hello-copy.txt{Enter}')
  await waitFor(() => expect(f.onUploaded).toHaveBeenCalledWith(fileId))
  expect(f.createFile).toHaveBeenLastCalledWith(parent, 'hello-copy.txt', {
    kind: 'text',
    encoding: 'utf-8',
    text: 'Привет\r\n',
  })
  f.view.unmount()
})
it('rejects unsupported, oversized and invalid UTF-8 files before mutating VFS', async () => {
  const f = uploadFixture()
  const unknown = hostFile('image.png')
  await f.user.upload(screen.getByLabelText('File from computer'), unknown.file)
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a .txt')
  expect(unknown.read).not.toHaveBeenCalled()
  const large = hostFile()
  Object.defineProperty(large.file, 'size', {
    value: VFS_LIMITS.maxFileBytes + 1,
  })
  await f.user.upload(screen.getByLabelText('File from computer'), large.file)
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('1 MiB')
  expect(large.read).not.toHaveBeenCalled()
  const invalid = hostFile()
  invalid.read.mockResolvedValueOnce(new Uint8Array([0xff]).buffer)
  await f.user.upload(screen.getByLabelText('File from computer'), invalid.file)
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('not valid UTF-8')
  expect(screen.getByLabelText('File from computer')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  expect(f.createFile).not.toHaveBeenCalled()
})
it('keeps the selection for quota retry, deduplicates submits and waits for the commit', async () => {
  const f = uploadFixture()
  const source = hostFile()
  await f.user.upload(screen.getByLabelText('File from computer'), source.file)
  f.createFile.mockResolvedValueOnce({
    ok: false,
    error: { code: 'QUOTA', message: 'Full' },
  })
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Browser storage is full',
  )
  const pending = deferred<VfsResult<NodeId>>()
  f.createFile.mockReturnValueOnce(pending.promise)
  fireEvent.submit(
    screen.getByRole('button', { name: 'Upload file' }).closest('form')!,
  )
  fireEvent.submit(
    screen.getByRole('button', { name: 'Uploading…' }).closest('form')!,
  )
  await waitFor(() => expect(f.createFile).toHaveBeenCalledTimes(2))
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  fireEvent(
    screen.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  )
  expect(f.onCancel).not.toHaveBeenCalled()
  expect(f.onUploaded).not.toHaveBeenCalled()
  await act(async () => pending.resolve({ ok: true, value: fileId }))
  expect(f.onUploaded).toHaveBeenCalledOnce()
})
it('retains the chosen file after read failure and reports a removed destination without redirecting the upload', async () => {
  const f = uploadFixture()
  const source = hostFile()
  source.read.mockRejectedValueOnce(new Error('Host file removed'))
  await f.user.upload(screen.getByLabelText('File from computer'), source.file)
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be uploaded',
  )
  expect(screen.getByRole('textbox')).toHaveValue('hello.txt')
  expect(f.createFile).not.toHaveBeenCalled()
  f.createFile.mockResolvedValueOnce({
    ok: false,
    error: { code: 'NOT_FOUND', message: 'Removed destination' },
  })
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'destination folder is no longer available',
  )
  expect(f.createFile).toHaveBeenCalledOnce()
  expect(f.createFile.mock.calls[0][0]).toBe(parent)
  expect(f.onUploaded).not.toHaveBeenCalled()
  await f.user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(f.onCancel).toHaveBeenCalledOnce()
})

it('does not create a VFS file when the window closes during a host read', async () => {
  const f = uploadFixture()
  const source = hostFile()
  const reading = deferred<ArrayBuffer>()
  source.read.mockReturnValueOnce(reading.promise)
  await f.user.upload(screen.getByLabelText('File from computer'), source.file)
  await f.user.click(screen.getByRole('button', { name: 'Upload file' }))
  f.view.unmount()
  await act(async () => reading.resolve(new ArrayBuffer(0)))
  expect(f.createFile).not.toHaveBeenCalled()
  expect(f.onUploaded).not.toHaveBeenCalled()
})

function downloadFixture(
  readFile: import('../../core/filesystem/service').VirtualFileSystem['readFile'],
) {
  const create = vi.fn<(blob: Blob) => string>(() => 'blob:saved-file'),
    revoke = vi.fn()
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    },
  )
  const trigger = createRef<HTMLButtonElement>()
  const onClose = vi.fn()
  const view = render(
    <StrictMode>
      <button ref={trigger}>Download</button>
      <DownloadTextFileDialog
        fileId={fileId}
        vfs={{ readFile }}
        returnFocus={trigger}
        onClose={onClose}
      />
    </StrictMode>,
  )
  return { create, revoke, view }
}
function saved(text = '\ufeffПривет\r\n'): VfsResult<DocumentRead> {
  return {
    ok: true,
    value: {
      node: {
        id: fileId,
        name: 'renamed.txt',
        kind: 'file',
        parentId: parent,
        mime: 'text/plain',
        byteLength: new TextEncoder().encode(text).byteLength,
        contentId: 'content' as DocumentRead['node']['contentId'],
        contentRevision: 1,
        metadataRevision: 1,
        createdAt: 1,
        updatedAt: 1,
        metadata: { protected: false },
      },
      content: { kind: 'text', encoding: 'utf-8', text },
      contentRevision: 1,
    },
  }
}
it('downloads a saved snapshot with its current name and releases Blob URLs on reprepare and unmount', async () => {
  const read = vi.fn(async () => saved())
  const f = downloadFixture(read)
  const link = await screen.findByRole('link', { name: 'Download file' })
  expect(link).toHaveAttribute('download', 'renamed.txt')
  expect(link).toHaveAttribute('href', 'blob:saved-file')
  expect(f.create).toHaveBeenCalledOnce()
  expect(f.create.mock.calls[0][0]).toBeInstanceOf(Blob)
  fireEvent.click(
    screen.getByRole('button', { name: 'Prepare latest saved copy' }),
  )
  await waitFor(() => expect(f.create).toHaveBeenCalledTimes(2))
  expect(f.revoke).toHaveBeenCalledTimes(1)
  f.view.unmount()
  expect(f.revoke).toHaveBeenCalledTimes(2)
})
it('ignores a saved read completing after close', async () => {
  const reading = deferred<VfsResult<DocumentRead>>()
  const f = downloadFixture(() => reading.promise)
  f.view.unmount()
  await act(async () => reading.resolve(saved()))
  expect(f.create).not.toHaveBeenCalled()
})
it('supports retry after unavailable saved data and Blob URL allocation failure', async () => {
  const read = vi.fn(async () => saved())
  read.mockResolvedValue({
    ok: false,
    error: { code: 'NOT_FOUND', message: 'Gone' },
  })
  const f = downloadFixture(read)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'saved file could not be read',
  )
  read.mockResolvedValue(saved())
  f.create.mockImplementationOnce(() => {
    throw new Error('Allocation')
  })
  fireEvent.click(screen.getByRole('button', { name: 'Retry download' }))
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('could not prepare'),
  )
  expect(screen.queryByRole('link')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry download' }))
  await screen.findByRole('link')
})
