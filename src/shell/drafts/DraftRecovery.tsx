import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import type { VirtualFileSystem } from '../../core/filesystem/service'
import type { RecoveryDraft } from '../../core/drafts/types'
import { useRuntime } from '../../app/runtimeContext'
import { Dialog } from '../../ui/Dialog'
import { SaveAsDialog } from '../../apps/text-document/SaveAsDialog'
import { focusWindowElement } from '../windows/focus'
import type { NodeId } from '../../core/filesystem/types'
import styles from './DraftRecovery.module.css'

function useSavedComparison(
  vfs: VirtualFileSystem,
  draft: RecoveryDraft | null,
) {
  const [comparison, setComparison] = useState<{
    id: string
    text?: string
    notice: string
  } | null>(null)
  useEffect(() => {
    if (!draft?.fileId) return
    let active = true
    void vfs
      .readFile(draft.fileId)
      .then((result) => {
        if (!active) return
        setComparison(
          result.ok
            ? {
                id: draft.id,
                text: result.value.content.text,
                notice:
                  result.value.contentRevision === draft.baseRevision
                    ? 'The saved file is still at the original version.'
                    : 'The saved file has changed since this draft. Recovery will keep both versions.',
              }
            : {
                id: draft.id,
                notice:
                  'The original file is unavailable or has been deleted. You can still save a recovered copy.',
              },
        )
      })
      .catch(() => {
        if (active)
          setComparison({
            id: draft.id,
            notice:
              'The original file could not be read. You can still save a recovered copy.',
          })
      })
    return () => {
      active = false
    }
  }, [vfs, draft])
  return comparison?.id === draft?.id ? comparison : null
}
function recoveredName(name: string) {
  const dot = name.lastIndexOf('.')
  const base = [...(dot > 0 ? name.slice(0, dot) : name)].slice(0, 200).join('')
  const extension =
    dot > 0 && name.length - dot <= 20 ? name.slice(dot) : '.txt'
  return `${base}.recovered${extension}`
}
function RecoveryDialog({
  returnFocus,
  onClose,
  onRecovered,
}: {
  returnFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onRecovered: (id: NodeId) => void
}) {
  const runtime = useRuntime()
  const {
    items,
    loading,
    error: loadError,
  } = useSyncExternalStore(runtime.drafts.subscribe, runtime.drafts.getSnapshot)
  const [selected, setSelected] = useState<RecoveryDraft | null>(null)
  const comparison = useSavedComparison(runtime.vfs, selected)
  const [saveAs, setSaveAs] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const alive = useRef(false)
  const recover = useRef<HTMLButtonElement>(null)
  const savedCopy = useRef<NodeId | null>(null)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  async function remove() {
    if (!selected || saving.current) return
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await runtime.drafts.remove(selected.id, selected.revision)
      if (alive.current) {
        setSelected(null)
        setConfirm(false)
      }
    } catch (reason) {
      if (alive.current)
        setError(
          reason instanceof Error
            ? reason.message
            : 'Draft could not be deleted. Retry when storage is available.',
        )
    } finally {
      saving.current = false
      if (alive.current) setBusy(false)
    }
  }
  return (
    <Dialog
      label="Saved recovery drafts"
      returnFocus={returnFocus}
      onCancel={() => {
        if (!saving.current && !saveAs) onClose()
      }}
    >
      <div className={styles.content}>
        <h2>Saved recovery drafts</h2>
        <p>
          Recovery saves a new file. Your saved files and the original draft are
          kept. Delete the draft when you no longer need it. Drafts may also
          belong to another open browser tab.
        </p>
        {loading && <p role="status">Loading drafts…</p>}
        {loadError && <p role="alert">{loadError}</p>}
        <button
          disabled={busy || saveAs || loading}
          onClick={() => void runtime.drafts.load()}
        >
          Reload draft list
        </button>
        {!items.length && !loading && <p>No saved recovery drafts.</p>}
        <ul className={styles.list} aria-label="Saved drafts">
          {items.map((item) => (
            <li key={item.id}>
              <button
                disabled={busy || saveAs}
                aria-pressed={selected?.id === item.id}
                onClick={() => {
                  setSelected(item)
                  setError(null)
                  setConfirm(false)
                }}
              >
                {item.name} · {item.app === 'editor' ? 'Code Editor' : 'Notes'}{' '}
                · {new Date(item.updatedAt).toLocaleString()}
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <section aria-label="Selected recovery draft">
            <p>{selected.path || 'Unsaved document'}</p>
            <label>
              Recovery draft
              <textarea readOnly value={selected.text} />
            </label>
            {selected.fileId ? (
              comparison ? (
                <>
                  <p role="status">{comparison.notice}</p>
                  {comparison.text !== undefined && (
                    <label>
                      Current saved file
                      <textarea readOnly value={comparison.text} />
                    </label>
                  )}
                </>
              ) : (
                <p role="status">Reading the original saved file…</p>
              )
            ) : (
              <p>This draft was never saved as a file.</p>
            )}
            <div className={styles.actions}>
              <button
                ref={recover}
                disabled={busy || saveAs}
                onClick={() => setSaveAs(true)}
              >
                Save recovered copy…
              </button>
              <button
                disabled={busy || saveAs}
                onClick={() => setConfirm(true)}
              >
                Delete draft
              </button>
            </div>
            {confirm && (
              <div role="group" aria-label="Confirm draft deletion">
                <p>
                  Delete this recovery draft permanently? Saved files are kept.
                </p>
                <button disabled={busy} onClick={() => setConfirm(false)}>
                  Keep draft
                </button>
                <button disabled={busy} onClick={() => void remove()}>
                  Confirm delete draft
                </button>
              </div>
            )}
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Deleting recovery draft…</p>}
        <button
          data-dialog-initial-focus
          disabled={busy || saveAs}
          onClick={onClose}
        >
          Close recovery
        </button>
        {saveAs && selected && (
          <SaveAsDialog
            initialName={recoveredName(selected.name)}
            returnFocus={recover}
            save={async (parent, name) => {
              const result = await runtime.vfs.createFile(parent, name, {
                kind: 'text',
                encoding: 'utf-8',
                text: selected.text,
              })
              if (result.ok) savedCopy.current = result.value
              return result
            }}
            onSaved={() => {
              if (savedCopy.current) onRecovered(savedCopy.current)
            }}
            onCancel={() => setSaveAs(false)}
          />
        )}
      </div>
    </Dialog>
  )
}
export function DraftRecovery() {
  const runtime = useRuntime()
  const { items, loading, error } = useSyncExternalStore(
    runtime.drafts.subscribe,
    runtime.drafts.getSnapshot,
  )
  const [open, setOpen] = useState(false)
  const [recovered, setRecovered] = useState<NodeId | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    void runtime.drafts.load()
    let revision = runtime.refresh.getSnapshot().revision
    const off = runtime.refresh.subscribe(() => {
      const next = runtime.refresh.getSnapshot().revision
      if (next !== revision) {
        revision = next
        void runtime.drafts.load()
      }
    })
    const hidden = () => {
      if (document.visibilityState === 'hidden') void runtime.drafts.flush()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      off()
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [runtime])
  useEffect(() => {
    if (!recovered) return
    let active = true
    void runtime.openFile(recovered).then((result) => {
      if (!active) return
      setRecovered(null)
      if (result.ok) focusWindowElement(result.windowId)
      else
        setOpenError(
          'The recovered file was saved, but could not be opened. Open it from Files.',
        )
    })
    return () => {
      active = false
    }
  }, [recovered, runtime])
  if (!items.length && !error && !open && !recovered && !openError) return null
  return (
    <>
      <aside className={styles.notice} aria-label="Draft recovery">
        {!!items.length && (
          <span>
            {items.length} saved recovery{' '}
            {items.length === 1 ? 'draft' : 'drafts'} available.
          </span>
        )}
        {error && <p role="alert">{error}</p>}
        {openError && <p role="alert">{openError}</p>}
        <button
          ref={button}
          disabled={loading || recovered !== null}
          onClick={() => {
            setOpen(true)
            setOpenError(null)
            void runtime.drafts.load()
          }}
        >
          Review saved drafts
        </button>
      </aside>
      {open && (
        <RecoveryDialog
          returnFocus={button}
          onClose={() => setOpen(false)}
          onRecovered={(id) => {
            setOpen(false)
            setRecovered(id)
          }}
        />
      )}
    </>
  )
}
