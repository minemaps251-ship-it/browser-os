import { useId, type RefObject } from 'react'
import { Dialog } from '../../ui/Dialog'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { NodeId } from '../../core/filesystem/types'
import { useTextFileDownload } from './useTextFileDownload'
import styles from './TextFileTransfer.module.css'

export function DownloadTextFileDialog({
  fileId,
  vfs,
  returnFocus,
  onClose,
}: {
  fileId: NodeId
  vfs: Pick<VirtualFileSystem, 'readFile'>
  returnFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const { state, retry } = useTextFileDownload(vfs, fileId)
  const id = useId()
  return (
    <Dialog
      label="Download text file"
      descriptionId={`${id}-help`}
      returnFocus={returnFocus}
      onCancel={onClose}
    >
      <div className={styles.form} aria-busy={state.phase === 'busy'}>
        <h2>Download text file</h2>
        <p id={`${id}-help`}>
          Download a copy of the saved file. Unsaved edits in Notes and Code
          Editor are not included.
        </p>
        {state.phase === 'busy' && <p role="status">Preparing download…</p>}
        {state.phase === 'error' && <p role="alert">{state.message}</p>}
        {state.phase === 'ready' && (
          <>
            <p role="status">
              Saved copy ready: {state.name} · {state.byteLength} bytes.
            </p>
            <a
              className={styles.download}
              href={state.url}
              download={state.name}
            >
              Download file
            </a>
            <p>The copy stays unchanged until you prepare it again.</p>
          </>
        )}
        <div className={styles.actions}>
          <button onClick={onClose} data-dialog-initial-focus>
            Close
          </button>
          {state.phase !== 'busy' && (
            <button onClick={retry}>
              {state.phase === 'error'
                ? 'Retry download'
                : 'Prepare latest saved copy'}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
