import { useRef, type RefObject } from 'react'
import { useStore } from 'zustand'
import { useRuntime } from '../../app/runtimeContext'
import { Dialog } from '../../ui/Dialog'
import { AppIcon } from '../../ui/AppIcon'
import type { WindowId } from '../../core/shared/ids'
import { useWindowOverview } from './useWindowOverview'
import styles from './WindowOverview.module.css'

function OverviewDialog({
  returnFocus,
  onClose,
  onSelect,
}: {
  returnFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onSelect: (id: WindowId) => void
}) {
  const runtime = useRuntime()
  const state = useStore(runtime.windows)
  const grid = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      className={styles.dialog}
      label="Window overview"
      returnFocus={returnFocus}
      onCancel={onClose}
    >
      <div className={styles.overview}>
        <header className={styles.heading}>
          <div>
            <p className={styles.eyebrow}>YOUR WORKSPACE</p>
            <h2>All windows</h2>
          </div>
          <button onClick={onClose}>Done</button>
        </header>
        <p className={styles.help}>
          Choose a window to continue. Minimized windows can be restored here.
          Previews show window layout.
        </p>
        <div
          className={styles.grid}
          ref={grid}
          role="group"
          aria-label="Open windows"
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return
            const buttons = [
              ...(grid.current?.querySelectorAll<HTMLButtonElement>('button') ??
                []),
            ]
            const index = buttons.indexOf(event.target as HTMLButtonElement)
            if (
              index < 0 ||
              ![
                'ArrowLeft',
                'ArrowRight',
                'ArrowUp',
                'ArrowDown',
                'Home',
                'End',
              ].includes(event.key)
            )
              return
            event.preventDefault()
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : (index +
                      (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1) +
                      buttons.length) %
                    buttons.length
            buttons[next]?.focus()
          }}
        >
          {[...state.order].reverse().map((id, index) => {
            const window = state.byId[id]
            if (!window) return null
            const app = runtime.registry.get(window.appId)
            return (
              <button
                key={id}
                className={styles.card}
                data-dialog-initial-focus={
                  state.focusedId === id ||
                  (state.focusedId === null && index === 0) ||
                  undefined
                }
                aria-label={`${window.status === 'minimized' ? 'Restore' : 'Switch to'} ${window.title}`}
                aria-current={state.focusedId === id ? 'true' : undefined}
                onClick={() => onSelect(id)}
              >
                <div
                  className={styles.preview}
                  aria-hidden="true"
                  data-minimized={window.status === 'minimized'}
                >
                  <div
                    className={styles.miniWindow}
                    style={{
                      aspectRatio: `${window.bounds.width} / ${window.bounds.height}`,
                    }}
                  >
                    <div className={styles.miniBar}>
                      <i />
                      <i />
                      <i />
                      <span>{app?.name ?? window.title}</span>
                    </div>
                    <div className={styles.miniBody}>
                      <span className={styles.previewIcon}>
                        <AppIcon appId={window.appId} fallback={app?.icon} />
                      </span>
                      <div className={styles.lines}>
                        <i />
                        <i />
                        <i />
                      </div>
                    </div>
                  </div>
                </div>
                <span className={styles.caption}>
                  <span className={styles.smallIcon}>
                    <AppIcon appId={window.appId} fallback={app?.icon} />
                  </span>
                  <span className={styles.title}>
                    {window.title}
                    <small>
                      {window.status === 'minimized'
                        ? 'Minimized · click to restore'
                        : state.focusedId === id
                          ? 'Current window'
                          : app?.name}
                    </small>
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        {!state.ids.length && (
          <div className={styles.empty}>
            <h3>A clear workspace</h3>
            <p>Open an application from the Dock or Search.</p>
          </div>
        )}
        <p className={styles.help}>
          Arrow keys move between windows · Enter selects · Escape returns
        </p>
      </div>
    </Dialog>
  )
}
export function WindowOverview() {
  const control = useWindowOverview()
  const button = useRef<HTMLButtonElement>(null)
  const runtime = useRuntime()
  const count = useStore(runtime.windows, (state) => state.ids.length)
  const hasVisible = useStore(runtime.windows, (state) =>
    state.ids.some((id) => state.byId[id]?.status === 'visible'),
  )
  return (
    <>
      <button
        ref={button}
        aria-label="Windows"
        className={styles.trigger}
        title="Window overview · Ctrl+Alt+O"
        aria-keyshortcuts="Control+Alt+o"
        onClick={control.showOverview}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="8" height="7" rx="1.5" />
          <rect x="14" y="4" width="7" height="12" rx="1.5" />
          <rect x="3" y="14" width="8" height="6" rx="1.5" />
        </svg>
        <span>Windows</span>
        {count > 0 && (
          <span className={styles.count} aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      <button
        className={`${styles.trigger} ${styles.desktopTrigger}`}
        aria-label={control.desktopVisible ? 'Restore windows' : 'Show desktop'}
        disabled={!hasVisible && !control.desktopVisible}
        title="Show or restore desktop · Ctrl+Alt+D"
        aria-keyshortcuts="Control+Alt+d"
        aria-pressed={control.desktopVisible}
        onClick={control.showDesktop}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M8 21h8m-4-4v4" />
        </svg>
        <span>
          {control.desktopVisible ? 'Restore windows' : 'Show desktop'}
        </span>
      </button>
      {control.open && (
        <OverviewDialog
          returnFocus={button}
          onClose={control.close}
          onSelect={control.select}
        />
      )}
    </>
  )
}
