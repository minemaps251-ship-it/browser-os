import { useEffect, useRef, useState } from 'react'
import type { BrowserRuntime } from '../../app/createRuntime'
import { useRuntime } from '../../app/runtimeContext'
import {
  activateSearchResult,
  type SearchContext,
  type SearchResult,
} from '../../core/search/service'
import { focusWindowElement } from '../windows/focus'
import { SearchDialog } from './SearchDialog'
import styles from './Search.module.css'
interface Opening {
  context: SearchContext | null
  query: string
  error: string | null
}
function useSearchControl(runtime: BrowserRuntime) {
  const [opening, setOpening] = useState<Opening | null>(null)
  const [action, setAction] = useState<{
    result: SearchResult
    opening: Opening
  } | null>(null)
  useEffect(() => {
    if (!action) return
    let active = true
    const selected = action
    async function run() {
      // The search dialog has unmounted before commands may open another modal.
      if (selected.result.kind === 'command')
        focusWindowElement(selected.result.windowId)
      const result = await activateSearchResult(runtime, selected.result)
      if (!active) return
      setAction(null)
      if (result.ok) {
        // Commands may have opened a modal whose focus must remain intact.
        if (selected.result.kind !== 'command')
          focusWindowElement(result.windowId)
      } else setOpening({ ...selected.opening, error: result.message })
    }
    void run()
    return () => {
      active = false
    }
  }, [action, runtime])
  return {
    opening,
    action,
    open: () => {
      const state = runtime.windows.getState()
      const window = state.focusedId ? state.byId[state.focusedId] : undefined
      setOpening({
        context: window
          ? {
              owner: window.processId,
              windowId: window.id,
              label: runtime.registry.get(window.appId)?.name ?? window.title,
            }
          : null,
        query: '',
        error: null,
      })
    },
    close: () => setOpening(null),
    select: (result: SearchResult, query: string) => {
      if (!opening) return
      setOpening(null)
      setAction({ result, opening: { ...opening, query } })
    },
  }
}
export function SearchControl() {
  const runtime = useRuntime()
  const button = useRef<HTMLButtonElement>(null)
  const { opening, action, open, close, select } = useSearchControl(runtime)
  return (
    <>
      <button
        ref={button}
        className={styles.trigger}
        disabled={action !== null}
        onClick={open}
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <circle
            cx="8.5"
            cy="8.5"
            r="5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path
            d="m13 13 4 4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        Search
      </button>
      {action && (
        <span className={styles.pending} role="status">
          Opening search result…
        </span>
      )}
      {opening && (
        <SearchDialog
          runtime={runtime}
          context={opening.context}
          initialQuery={opening.query}
          initialError={opening.error}
          returnFocus={button}
          onClose={close}
          onSelect={select}
        />
      )}
    </>
  )
}
