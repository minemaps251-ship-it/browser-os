import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import type { BrowserRuntime } from '../../app/createRuntime'
import {
  searchWorkspace,
  SEARCH_GROUP_LIMIT,
  type SearchContext,
  type SearchResult,
} from '../../core/search/service'
import { Dialog } from '../../ui/Dialog'
import { useSearchMetadata } from './useSearchMetadata'
import styles from './Search.module.css'

export function SearchDialog({
  runtime,
  context,
  initialQuery,
  initialError,
  returnFocus,
  onClose,
  onSelect,
}: {
  runtime: BrowserRuntime
  context: SearchContext | null
  initialQuery: string
  initialError: string | null
  returnFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onSelect: (result: SearchResult, query: string) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [selection, setSelection] = useState<string | null>(null)
  const selecting = useRef(false)
  const id = useId()
  const metadata = useSearchMetadata(runtime.vfs, runtime.refresh)
  const commands = useSyncExternalStore(runtime.commands.subscribe, () =>
    runtime.commands.list(context?.owner ?? null),
  )
  const results = searchWorkspace(
    { apps: runtime.registry.list(), nodes: metadata.nodes, commands, context },
    query,
  )
  const index = Math.max(
    0,
    results.findIndex((result) => result.key === selection),
  )
  const chosen = results[index]
  const optionId = (position: number) => `${id}-option-${position}`
  const activeOption = chosen ? optionId(index) : undefined
  useEffect(() => {
    if (activeOption)
      document
        .getElementById(activeOption)
        ?.scrollIntoView?.({ block: 'nearest' })
  }, [activeOption])
  function select(result: SearchResult) {
    if (selecting.current) return
    selecting.current = true
    onSelect(result, query)
  }
  return (
    <Dialog
      label="Search workspace"
      descriptionId={`${id}-help`}
      returnFocus={returnFocus}
      onCancel={onClose}
    >
      <div className={styles.content}>
        <h2>Search workspace</h2>
        <p id={`${id}-help`}>
          Find saved files by name, launch applications or choose an action for{' '}
          {context?.label ?? 'the desktop'}. Use ↑ and ↓, Enter to open, Escape
          to close.
        </p>
        <label htmlFor={`${id}-query`}>Search</label>
        <input
          id={`${id}-query`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={`${id}-results`}
          aria-activedescendant={activeOption}
          autoComplete="off"
          maxLength={256}
          data-dialog-initial-focus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelection(null)
          }}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (results.length)
                setSelection(
                  results[
                    (index +
                      (event.key === 'ArrowDown' ? 1 : -1) +
                      results.length) %
                      results.length
                  ].key,
                )
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (chosen) select(chosen)
            }
          }}
        />
        {initialError && <p role="alert">{initialError}</p>}
        {metadata.error && (
          <div role="alert">
            <p>{metadata.error}</p>
            <button onClick={metadata.retry}>Retry file search</button>
          </div>
        )}
        <p role="status">
          {metadata.loading && 'Updating file search… '}
          {results.length
            ? `${results.length} results. Up to ${SEARCH_GROUP_LIMIT} per group.`
            : metadata.loading
              ? 'Searching files…'
              : 'No results. Try another name.'}
        </p>
        <div
          id={`${id}-results`}
          role="listbox"
          aria-label="Search results"
          className={styles.results}
        >
          {(['app', 'file', 'command'] as const).map((kind) => {
            const group = results.filter((result) => result.kind === kind)
            return group.length ? (
              <div
                role="group"
                aria-label={
                  kind === 'app'
                    ? 'Applications'
                    : kind === 'file'
                      ? 'Files'
                      : 'Actions'
                }
                key={kind}
              >
                <h3 aria-hidden="true">
                  {kind === 'app'
                    ? 'Applications'
                    : kind === 'file'
                      ? 'Files'
                      : 'Actions'}
                </h3>
                {group.map((result) => {
                  const position = results.indexOf(result)
                  return (
                    <div
                      key={result.key}
                      id={optionId(position)}
                      role="option"
                      aria-selected={chosen?.key === result.key}
                      className={styles.option}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => select(result)}
                    >
                      <strong>{result.label}</strong>
                      <span>{result.detail}</span>
                    </div>
                  )
                })}
              </div>
            ) : null
          })}
        </div>
        <button className={styles.close} onClick={onClose}>
          Close search
        </button>
      </div>
    </Dialog>
  )
}
