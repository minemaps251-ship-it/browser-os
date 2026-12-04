import { useSyncExternalStore } from 'react'
import { useRuntime } from '../../app/runtimeContext'
export function WorkspaceSessionSettings() {
  const runtime = useRuntime()
  const state = useSyncExternalStore(
    runtime.session.subscribe,
    runtime.session.getSnapshot,
  )
  return (
    <section aria-label="Workspace session" aria-busy={state.busy}>
      <h2>Workspace session</h2>
      <label>
        <input
          type="checkbox"
          checked={state.enabled}
          disabled={
            state.busy || state.phase !== 'ready' || state.error !== null
          }
          onChange={(event) =>
            void runtime.session.setEnabled(event.target.checked)
          }
        />
        Continue where I left off
      </label>
      <p>
        Reopen apps, saved documents and Editor tabs after a reload. Window
        positions and sizes are fitted to your screen. Unsaved text is recovered
        separately through saved drafts; undo history and Terminal commands are
        not restored.
      </p>
      {runtime.storageMode === 'temporary' && (
        <p>Temporary workspace: this setting and layout are lost on reload.</p>
      )}
      {(state.enabled || state.busy) && !state.error && (
        <p role="status">
          {state.busy
            ? 'Saving workspace session…'
            : state.saved
              ? 'Workspace session saved locally.'
              : 'Workspace session changes are pending.'}
        </p>
      )}
      {state.error && (
        <>
          <p role="alert">{state.error}</p>
          <button
            disabled={state.busy}
            onClick={() => void runtime.session.saveThisWorkspace()}
          >
            Save this workspace instead
          </button>
          <p>
            This explicitly chooses the windows in this browser tab for the next
            launch.
          </p>
        </>
      )}
    </section>
  )
}
