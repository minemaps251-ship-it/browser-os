import { useEffect, useRef, useState } from 'react'
import { useRuntime } from '../../app/runtimeContext'
import type { WindowId } from '../../core/shared/ids'
import {
  captureDesktop,
  desktopRestoreTargets,
  desktopStillHidden,
  recentWindow,
  type DesktopRestorePoint,
} from '../../core/windows/overview'
import { focusWindowElement } from '../windows/focus'

export function useWindowOverview() {
  const runtime = useRuntime()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<WindowId | null>(null)
  const [desktop, setDesktop] = useState<DesktopRestorePoint | null>(null)
  const operating = useRef(false)
  // Selecting a card first unmounts the native modal, then returns to the app.
  useEffect(() => {
    if (!target) return
    runtime.restoreWindow(target)
    focusWindowElement(target)
  }, [target, runtime])
  useEffect(
    () =>
      runtime.windows.subscribe((state) => {
        if (
          desktop &&
          !operating.current &&
          !desktopStillHidden(desktop, state)
        )
          setDesktop(null)
      }),
    [desktop, runtime],
  )
  function showDesktop() {
    if (
      runtime.session.getSnapshot().phase !== 'ready' ||
      document.querySelector('dialog[open]')
    )
      return
    operating.current = true
    try {
      const state = runtime.windows.getState()
      if (desktop && desktopStillHidden(desktop, state)) {
        const targets = desktopRestoreTargets(desktop, state)
        targets.forEach((id) => runtime.restoreWindow(id))
        const active = targets.at(-1)
        if (active) focusWindowElement(active)
        setDesktop(null)
      } else {
        const point = captureDesktop(state)
        if (!point.visibleIds.length) return
        point.visibleIds.forEach((id) => runtime.minimizeWindow(id))
        setDesktop(point)
      }
    } finally {
      operating.current = false
    }
  }
  function showOverview() {
    if (
      runtime.session.getSnapshot().phase === 'ready' &&
      !document.querySelector('dialog[open]')
    ) {
      setTarget(null)
      setOpen(true)
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        runtime.session.getSnapshot().phase !== 'ready' ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.getModifierState('AltGraph') ||
        !event.ctrlKey ||
        !event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector('dialog[open]')
      )
        return
      if (event.code === 'KeyO') {
        event.preventDefault()
        setTarget(null)
        setOpen(true)
      } else if (event.code === 'KeyD') {
        event.preventDefault()
        showDesktop()
      } else if (event.code === 'Backquote') {
        const next = recentWindow(runtime.windows.getState())
        if (next) {
          event.preventDefault()
          runtime.restoreWindow(next)
          focusWindowElement(next)
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return {
    open,
    desktopVisible: desktop !== null,
    showDesktop,
    showOverview,
    close: () => setOpen(false),
    select: (id: WindowId) => {
      setOpen(false)
      setTarget(id)
    },
  }
}
