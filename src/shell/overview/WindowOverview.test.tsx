import { StrictMode, useState } from 'react'
import { act, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { BrowserOS } from '../../app/BrowserOS'
import {
  createBrowserRuntime,
  type BrowserRuntime,
} from '../../app/createRuntime'
import { firstApp, secondApp } from '../../test/fixtures'
let restoreDialogs: () => void
beforeEach(() => {
  const prototype = HTMLDialogElement.prototype
  const descriptors = Object.getOwnPropertyDescriptors(prototype)
  Object.defineProperty(prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    },
  })
  Object.defineProperty(prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    },
  })
  restoreDialogs = () => {
    for (const name of ['showModal', 'close']) {
      if (descriptors[name])
        Object.defineProperty(prototype, name, descriptors[name])
      else Reflect.deleteProperty(prototype, name)
    }
  }
})
afterEach(() => restoreDialogs())
const runtimes: BrowserRuntime[] = []
afterEach(() => runtimes.splice(0).forEach((runtime) => runtime.dispose()))
function mount() {
  function Counter() {
    const [count, setCount] = useState(0)
    return <button onClick={() => setCount(count + 1)}>Count {count}</button>
  }
  const load = vi.fn(async () => ({ default: Counter }))
  const runtime = createBrowserRuntime([
    { manifest: firstApp, load },
    { manifest: secondApp, load },
  ])
  runtimes.push(runtime)
  render(
    <StrictMode>
      <BrowserOS runtime={runtime} />
    </StrictMode>,
  )
  return { runtime, load }
}
it('switches through overview without mounting applications again and restores remembered content focus', async () => {
  const user = userEvent.setup()
  const { runtime, load } = mount()
  await user.click(screen.getByRole('button', { name: 'Open First app' }))
  const first = await screen.findByRole('region', { name: 'First app window' })
  await user.click(within(first).getByRole('button', { name: 'Count 0' }))
  await user.click(screen.getByRole('button', { name: 'Open Second app' }))
  await screen.findByRole('region', { name: 'Second app window' })
  for (let index = 0; index < 2; index++) {
    await user.click(screen.getByRole('button', { name: 'Windows' }))
    const dialog = screen.getByRole('dialog', { name: 'Window overview' })
    expect(
      within(dialog).getByRole('button', { name: 'Switch to First app' }),
    ).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole('button', { name: 'Switch to First app' }),
    )
    await waitFor(() =>
      expect(
        within(first).getByRole('button', { name: 'Count 1' }),
      ).toHaveFocus(),
    )
  }
  expect(load).toHaveBeenCalledTimes(2)
  expect(runtime.listProcesses()).toHaveLength(2)
})
it('show desktop restores visible windows, leaves previously minimized windows hidden, and forgets the old group after external activation', async () => {
  const user = userEvent.setup()
  const { runtime } = mount()
  await user.click(screen.getByRole('button', { name: 'Open First app' }))
  const first = await screen.findByRole('region', { name: 'First app window' })
  await user.click(
    within(first).getByRole('button', { name: 'Minimize First app' }),
  )
  await user.click(screen.getByRole('button', { name: 'Open Second app' }))
  const second = await screen.findByRole('region', {
    name: 'Second app window',
  })
  await user.click(within(second).getByRole('button', { name: 'Count 0' }))
  const before = runtime.windows.getState()
  await user.click(screen.getByRole('button', { name: 'Show desktop' }))
  expect(runtime.windows.getState().focusedId).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Restore windows' }))
  await waitFor(() =>
    expect(
      within(second).getByRole('button', { name: 'Count 1' }),
    ).toHaveFocus(),
  )
  expect(first).not.toBeVisible()
  expect(runtime.windows.getState().byId[before.focusedId!]?.bounds).toEqual(
    before.byId[before.focusedId!]?.bounds,
  )
  await user.click(screen.getByRole('button', { name: 'Show desktop' }))
  act(() => runtime.restoreWindow(before.focusedId!))
  expect(
    screen.queryByRole('button', { name: 'Restore windows' }),
  ).not.toBeInTheDocument()
  expect(runtime.listProcesses()).toHaveLength(2)
})
