import { useStore } from 'zustand'
import { useEffect, useSyncExternalStore } from 'react'
import { useRuntime } from './runtimeContext'
import { focusWindowElement } from '../shell/windows/focus'
import styles from './SessionLifecycle.module.css'
export function SessionLifecycle() {
  const runtime = useRuntime()
  const settingsFocused = useStore(runtime.windows, (state) =>
    state.focusedId ? state.byId[state.focusedId]?.appId === 'settings' : false,
  )
  const state = useSyncExternalStore(
    runtime.session.subscribe,
    runtime.session.getSnapshot,
  )
  useEffect(() => {
    void runtime.session.start()
    const hidden = () => {
      if (document.visibilityState === 'hidden') void runtime.session.flush()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [runtime])
  useEffect(() => {
    if (state.phase === 'ready') {
      const id = runtime.windows.getState().focusedId
      if (id) focusWindowElement(id)
    }
  }, [runtime, state.phase])
  if (state.phase !== 'ready')
    return (
      <p className={styles.status} role="status">
        {state.phase === 'restoring'
          ? 'Restoring your previous workspace…'
          : 'Reading workspace session…'}
      </p>
    )
  if (!state.notice && (!state.error || settingsFocused)) return null
  return (
    <aside className={styles.status} aria-label="Workspace session">
      {state.notice && (
        <>
          <span>{state.notice}</span>
          <button onClick={runtime.session.dismissNotice}>
            Dismiss session notice
          </button>
        </>
      )}
      {state.error && !settingsFocused && (
        <span role="alert">
          {state.error} Open Settings → Workspace session to retry.
        </span>
      )}
    </aside>
  )
}
