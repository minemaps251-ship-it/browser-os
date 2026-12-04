import { SessionLifecycle } from './SessionLifecycle'
import styles from './BrowserOS.module.css'
import { AppBoundary } from './AppBoundary'
import { RuntimeProvider } from './RuntimeProvider'
import type { BrowserRuntime } from './createRuntime'
import { WorkspaceRefresh } from './WorkspaceRefresh'
import { ThemeAppearance } from './ThemeAppearance'
import { DesktopShell } from '../shell/desktop/DesktopShell'

export function BrowserOS({ runtime }: { runtime: BrowserRuntime }) {
  return (
    <AppBoundary
      onCrash={() => runtime.dispose()}
      fallback={
        <main className={styles.fallback} role="alert">
          <h1>BrowserOS could not continue</h1>
          <p>Reload the workspace to try again.</p>
          <button onClick={() => window.location.reload()}>
            Reload BrowserOS
          </button>
        </main>
      }
    >
      <RuntimeProvider runtime={runtime}>
        <ThemeAppearance settings={runtime.settings} />
        <WorkspaceRefresh refresh={runtime.refresh} />
        <SessionLifecycle />
        <DesktopShell />
      </RuntimeProvider>
    </AppBoundary>
  )
}
