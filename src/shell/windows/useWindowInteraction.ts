import {
  snapTarget,
  tileBounds,
  type SnapTarget,
} from '../../core/windows/tiling'
import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type PointerEvent,
} from 'react'
import {
  constrainPosition,
  fitBounds,
  resizeBounds,
  type ResizeEdge,
  type Position,
} from '../../core/windows/geometry'
import type { Bounds } from '../../core/windows/service'
import type { Size } from '../../core/shared/geometry'
import type { WindowId } from '../../core/shared/ids'
import { useRuntime } from '../../app/runtimeContext'

type Operation = { kind: 'move' } | { kind: 'resize'; edge: ResizeEdge }
type Session = Operation & {
  original: Bounds
  detached: boolean
  moved: boolean
  snap: SnapTarget | null
  start: Bounds
  minimum: Size
  draft: Bounds
  area: Size
  pointer?: { id: number; x: number; y: number; target: HTMLElement }
}

export function useWindowInteraction(
  id: WindowId,
  frame: RefObject<HTMLElement | null>,
) {
  const runtime = useRuntime()
  const session = useRef<Session | null>(null)
  const raf = useRef<number | null>(null)
  const [mode, setMode] = useState<'pointer' | 'keyboard' | null>(null)
  const [previewBounds, setPreviewBounds] = useState<Bounds | null>(null)
  const [snapPreview, setSnapPreview] = useState<Bounds | null>(null)
  const [kind, setKind] = useState<'move' | 'resize'>('move')

  function area(): Size {
    const rect = frame.current?.parentElement?.getBoundingClientRect()
    return {
      width: Math.max(1, rect?.width || window.innerWidth - 32),
      height: Math.max(1, rect?.height || window.innerHeight - 180),
    }
  }
  function paint(point: Bounds) {
    if (frame.current) {
      frame.current.style.setProperty('left', `${point.x}px`)
      frame.current.style.setProperty('top', `${point.y}px`)
      frame.current.style.setProperty('width', `${point.width}px`)
      frame.current.style.setProperty('height', `${point.height}px`)
    }
  }
  function finish(commit: boolean) {
    const current = session.current
    if (!current) return
    session.current = null
    if (raf.current !== null) {
      cancelAnimationFrame(raf.current)
      raf.current = null
    }
    if (commit && (current.moved || !current.pointer)) {
      if (current.snap) runtime.snapWindow(id, current.snap, area())
      else {
        if (current.detached) runtime.restoreWindowBounds(id)
        if (current.kind === 'resize' || current.detached)
          runtime.resizeWindow(id, current.draft, area())
        else runtime.moveWindow(id, current.draft, area())
      }
    }
    const bounds = runtime.windows.getState().byId[id]?.bounds
    if (bounds) paint(bounds)
    if (current.pointer?.target.hasPointerCapture(current.pointer.id))
      current.pointer.target.releasePointerCapture(current.pointer.id)
    setSnapPreview(null)
    setMode(null)
    setPreviewBounds(null)
  }
  // Lifetime listeners cancel gestures when viewport/focus changes, and release capture on close.
  useEffect(() => {
    const element = frame.current
    const workspace = element?.parentElement
    let workspaceSize = workspace?.getBoundingClientRect()
    let viewportWidth = window.innerWidth
    let viewportHeight = window.innerHeight
    function restore() {
      const current = session.current
      if (!current) return
      session.current = null
      if (raf.current !== null) cancelAnimationFrame(raf.current)
      raf.current = null
      const committed =
        runtime.windows.getState().byId[id]?.bounds ?? current.start
      if (element) {
        element.style.left = `${committed.x}px`
        element.style.top = `${committed.y}px`
        element.style.width = `${committed.width}px`
        element.style.height = `${committed.height}px`
      }
      if (current.pointer?.target.hasPointerCapture(current.pointer.id))
        current.pointer.target.releasePointerCapture(current.pointer.id)
      setSnapPreview(null)
      setMode(null)
      setPreviewBounds(null)
    }
    const unsubscribe = runtime.windows.subscribe((state, previous) => {
      if (
        state.byId[id]?.status === 'minimized' ||
        state.byId[id]?.placement !== previous.byId[id]?.placement
      )
        restore()
    })
    function resize() {
      const rect = workspace?.getBoundingClientRect()
      const expectedSize = session.current?.area ?? workspaceSize
      // ResizeObserver also delivers an initial notification. Unchanged sizes
      // must not cancel an interaction that started before that delivery.
      if (
        rect?.width === expectedSize?.width &&
        rect?.height === expectedSize?.height &&
        window.innerWidth === viewportWidth &&
        window.innerHeight === viewportHeight
      )
        return
      workspaceSize = rect
      viewportWidth = window.innerWidth
      viewportHeight = window.innerHeight
      restore()
      const bounds = runtime.windows.getState().byId[id]?.bounds
      if (bounds && rect && rect.width > 0 && rect.height > 0)
        runtime.fitWindowToArea(id, rect)
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape' && session.current?.pointer) {
        event.preventDefault()
        restore()
      }
    }
    function blur() {
      if (session.current?.pointer) restore()
    }
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    if (workspace) observer?.observe(workspace)
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', blur)
    return () => {
      unsubscribe()
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', blur)
      const current = session.current
      session.current = null
      if (raf.current !== null) cancelAnimationFrame(raf.current)
      if (current?.pointer?.target.hasPointerCapture(current.pointer.id))
        current.pointer.target.releasePointerCapture(current.pointer.id)
    }
  }, [id, runtime, frame])

  function start(
    kind: 'move' | 'resize',
    pointer?: Session['pointer'],
    edge?: ResizeEdge,
  ) {
    const bounds = runtime.windows.getState().byId[id]?.bounds
    if (
      runtime.windows.getState().byId[id]?.status !== 'visible' ||
      (kind === 'resize' &&
        runtime.windows.getState().byId[id]?.placement.kind === 'maximized') ||
      !bounds ||
      session.current ||
      window.innerWidth <= 600
    )
      return false
    runtime.focusWindow(id)
    const record = runtime.windows.getState().byId[id]!
    const minimum = runtime.registry.get(record.appId)!.window.minSize
    const operation: Operation =
      kind === 'resize' ? { kind, edge: edge ?? 'se' } : { kind }
    session.current = {
      ...operation,
      minimum,
      original: bounds,
      detached: record.placement.kind !== 'normal',
      moved: false,
      snap: null,
      start: bounds,
      draft: bounds,
      area: area(),
      pointer,
    }
    setKind(kind)
    setMode(pointer ? 'pointer' : 'keyboard')
    setPreviewBounds(bounds)
    return true
  }
  function update(delta: Position, incremental = false) {
    const current = session.current
    if (!current) return
    current.moved = true
    const base = incremental ? current.draft : current.start
    current.draft =
      current.kind === 'resize'
        ? resizeBounds(base, current.edge, delta, current.minimum, current.area)
        : {
            ...base,
            ...constrainPosition(
              base,
              { x: base.x + delta.x, y: base.y + delta.y },
              current.area,
            ),
          }
    if (!current.pointer) {
      paint(current.draft)
      setPreviewBounds(current.draft)
      return
    }
    if (raf.current === null)
      raf.current = requestAnimationFrame(() => {
        raf.current = null
        if (session.current) paint(session.current.draft)
      })
  }
  function pointerDown(event: PointerEvent<HTMLElement>, edge?: ResizeEdge) {
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      (event.target instanceof Element &&
        !edge &&
        event.target.closest('button, a, input, select, textarea'))
    )
      return
    if (
      !start(
        edge ? 'resize' : 'move',
        {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          target: event.currentTarget,
        },
        edge,
      )
    )
      return
    event.preventDefault()
    frame.current?.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function pointerMove(event: PointerEvent<HTMLElement>) {
    const current = session.current
    if (!current?.pointer || current.pointer.id !== event.pointerId) return
    let dx = event.clientX - current.pointer.x
    let dy = event.clientY - current.pointer.y
    if (current.kind === 'move' && !current.moved && Math.hypot(dx, dy) < 4)
      return
    if (!current.moved && current.detached && current.kind === 'move') {
      const record = runtime.windows.getState().byId[id]
      const rect = frame.current?.parentElement?.getBoundingClientRect()
      if (record && record.placement.kind !== 'normal' && rect) {
        const saved = fitBounds(
          record.placement.restoreBounds,
          current.minimum,
          current.area,
        )
        const ratio = Math.max(
          0,
          Math.min(
            1,
            (current.pointer.x - rect.left - current.original.x) /
              current.original.width,
          ),
        )
        current.start = {
          ...saved,
          ...constrainPosition(
            saved,
            {
              x: event.clientX - rect.left - saved.width * ratio,
              y:
                event.clientY -
                rect.top -
                Math.min(24, current.pointer.y - rect.top - current.original.y),
            },
            current.area,
          ),
        }
        current.pointer.x = event.clientX
        current.pointer.y = event.clientY
        dx = 0
        dy = 0
      }
    }
    update({ x: dx, y: dy })
    if (current.kind === 'move') {
      const rect = frame.current?.parentElement?.getBoundingClientRect()
      if (rect) {
        const target = snapTarget(
          { x: event.clientX - rect.left, y: event.clientY - rect.top },
          current.area,
          current.minimum,
        )
        if (target !== current.snap) {
          current.snap = target
          setSnapPreview(target ? tileBounds(target, current.area) : null)
        }
      }
    }
  }
  return {
    mode,
    snapPreview,
    kind,
    previewBounds,
    startKeyboard: (kind: 'move' | 'resize') => start(kind),
    adjustBy: (x: number, y: number) => {
      if (session.current) update({ x, y }, true)
    },
    finish: (commit: boolean) => finish(commit),
    pointerDown,
    pointerMove,
    pointerUp: (event: PointerEvent<HTMLElement>) => {
      const current = session.current
      if (current?.pointer?.id !== event.pointerId) return
      const actualArea = area()
      if (
        actualArea.width !== current.area.width ||
        actualArea.height !== current.area.height
      ) {
        finish(false)
        return
      }
      pointerMove(event)
      finish(true)
    },
    pointerCancel: (event: PointerEvent<HTMLElement>) => {
      if (session.current?.pointer?.id === event.pointerId) finish(false)
    },
  }
}
