import type { WindowId } from '../shared/ids'
import type { WindowSnapshot } from './service'

export interface DesktopRestorePoint {
  readonly knownIds: readonly WindowId[]
  readonly visibleIds: readonly WindowId[]
  readonly focusedId: WindowId | null
}
export function captureDesktop(state: WindowSnapshot): DesktopRestorePoint {
  return {
    knownIds: [...state.ids],
    visibleIds: state.order.filter(
      (id) => state.byId[id]?.status === 'visible',
    ),
    focusedId: state.focusedId,
  }
}
export function desktopStillHidden(
  point: DesktopRestorePoint,
  state: WindowSnapshot,
) {
  return (
    point.visibleIds.some((id) => state.byId[id]) &&
    state.focusedId === null &&
    state.ids.every(
      (id) =>
        point.knownIds.includes(id) && state.byId[id]?.status === 'minimized',
    )
  )
}
export function desktopRestoreTargets(
  point: DesktopRestorePoint,
  state: WindowSnapshot,
) {
  const surviving = point.visibleIds.filter((id) => state.byId[id])
  return point.focusedId && surviving.includes(point.focusedId)
    ? [...surviving.filter((id) => id !== point.focusedId), point.focusedId]
    : surviving
}
export function recentWindow(state: WindowSnapshot): WindowId | null {
  return (
    [...state.order]
      .reverse()
      .find((id) => id !== state.focusedId && state.byId[id]) ?? null
  )
}
