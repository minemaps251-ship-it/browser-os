import { expect, it } from 'vitest'
import {
  captureDesktop,
  desktopRestoreTargets,
  desktopStillHidden,
  recentWindow,
} from './overview'
import {
  emptyWindows,
  minimizeWindow,
  openWindow,
  removeWindow,
  restoreWindow,
  type WindowInstance,
} from './service'
import type { AppId, ProcessId, WindowId } from '../shared/ids'
const one: WindowInstance = {
  id: 'one' as WindowId,
  appId: 'app' as AppId,
  processId: 'p' as ProcessId,
  title: 'One',
  status: 'visible',
  bounds: { x: 24, y: 24, width: 400, height: 300 },
  placement: { kind: 'normal' },
}
const two = { ...one, id: 'two' as WindowId }
const three = { ...one, id: 'three' as WindowId }
const opened = () =>
  openWindow(openWindow(openWindow(emptyWindows(), one), two), three)
it('captures only visible windows in stacking order and restores surviving IDs with original focus last', () => {
  const state = minimizeWindow(opened(), two.id)
  const point = captureDesktop(state)
  expect(point.visibleIds).toEqual([one.id, three.id])
  const hidden = point.visibleIds.reduce(minimizeWindow, state)
  expect(desktopStillHidden(point, hidden)).toBe(true)
  const targets = desktopRestoreTargets(point, hidden)
  const restored = targets.reduce(restoreWindow, hidden)
  expect(restored.focusedId).toBe(three.id)
  expect(restored.byId[two.id]?.status).toBe('minimized')
  expect(restored.byId[one.id]?.bounds).toBe(one.bounds)
  expect(desktopRestoreTargets(point, removeWindow(hidden, one.id))).toEqual([
    three.id,
  ])
  expect(point.visibleIds).toEqual([one.id, three.id])
  expect(desktopStillHidden(point, emptyWindows())).toBe(false)
})
it('invalidates show desktop when a window is restored or a new window opens', () => {
  const point = captureDesktop(opened())
  const hidden = point.visibleIds.reduce(minimizeWindow, opened())
  expect(desktopStillHidden(point, restoreWindow(hidden, two.id))).toBe(false)
  expect(
    desktopStillHidden(
      point,
      openWindow(hidden, { ...one, id: 'new' as WindowId }),
    ),
  ).toBe(false)
  expect(desktopStillHidden(point, removeWindow(hidden, one.id))).toBe(true)
})
it('selects the most recent other window, including minimized windows, without mutating stacking order', () => {
  const state = minimizeWindow(opened(), three.id)
  expect(recentWindow(state)).toBe(three.id)
  expect(recentWindow(restoreWindow(state, three.id))).toBe(two.id)
  expect(recentWindow(openWindow(emptyWindows(), one))).toBeNull()
  expect(recentWindow(emptyWindows())).toBeNull()
  expect(state.order).toEqual([one.id, two.id, three.id])
})
