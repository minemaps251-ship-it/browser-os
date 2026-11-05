import { useId, type RefObject } from 'react'
import { Dialog } from '../../ui/Dialog'
import { TEXT_FILE_ACCEPT } from '../../core/file-transfer/textFiles'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { NodeId } from '../../core/filesystem/types'
import { useTextFileUpload } from './useTextFileUpload'
import styles from './TextFileTransfer.module.css'

export interface UploadDestination {
  readonly parentId: NodeId
  readonly parentName: string
}
export function UploadTextFileDialog({
  destination,
  vfs,
  returnFocus,
  onCancel,
  onUploaded,
}: {
  destination: UploadDestination
  vfs: Pick<VirtualFileSystem, 'createFile'>
  returnFocus: RefObject<HTMLButtonElement | null>
  onCancel: () => void
  onUploaded: (id: NodeId) => void
}) {
  const upload = useTextFileUpload(vfs, destination.parentId, onUploaded)
  const id = useId()
  return (
    <Dialog
      label="Upload text file"
      descriptionId={`${id}-help`}
      returnFocus={returnFocus}
      onCancel={() => {
        if (!upload.isPending()) onCancel()
      }}
    >
      <form
        className={styles.form}
        aria-busy={upload.pending}
        onSubmit={(event) => {
          event.preventDefault()
          void upload.upload()
        }}
      >
        <h2>Upload text file</h2>
        <p id={`${id}-help`}>
          Upload to {destination.parentName}. Choose one UTF-8 .txt, .md, .js,
          .ts or .json file, up to 1 MiB. Existing files are kept; choose
          another name if one already exists.
        </p>
        <label htmlFor={`${id}-file`}>File from computer</label>
        <input
          id={`${id}-file`}
          type="file"
          accept={TEXT_FILE_ACCEPT}
          data-dialog-initial-focus
          disabled={upload.pending}
          aria-invalid={upload.error?.field === 'file' || undefined}
          aria-describedby={
            upload.error?.field === 'file' ? `${id}-error` : undefined
          }
          onChange={(event) =>
            upload.selectFile(event.target.files?.[0] ?? null)
          }
        />
        <label htmlFor={`${id}-name`}>Save as name</label>
        <input
          id={`${id}-name`}
          value={upload.name}
          readOnly={upload.pending}
          aria-invalid={upload.error?.field === 'name' || undefined}
          autoComplete="off"
          aria-describedby={upload.error ? `${id}-error` : undefined}
          onChange={(event) => upload.rename(event.target.value)}
        />
        {upload.error && (
          <p id={`${id}-error`} role="alert">
            {upload.error.message}
          </p>
        )}
        {upload.pending && (
          <p role="status">
            Uploading… Please wait before closing this dialog.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" disabled={upload.pending} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={upload.pending}>
            {upload.pending ? 'Uploading…' : 'Upload file'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
