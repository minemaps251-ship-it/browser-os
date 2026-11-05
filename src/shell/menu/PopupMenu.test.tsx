import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MenuButton, type MenuItem } from './PopupMenu'

it('focuses newly available actions when an open menu was waiting for them and preserves keyboard selection on updates', () => {
  const items: readonly MenuItem[] = [
    { id: 'upload', label: 'Upload', disabled: true, run: vi.fn() },
    { id: 'download', label: 'Download', disabled: true, run: vi.fn() },
  ]
  const view = render(<MenuButton label="File menu" items={items} />)
  const button = screen.getByRole('button')
  button.focus()
  fireEvent.keyDown(button, { key: 'ArrowDown' })
  const menu = screen.getByRole('menu')
  expect(menu).toHaveFocus()
  const enabled = items.map((item) => ({ ...item, disabled: false }))
  view.rerender(<MenuButton label="File menu" items={enabled} />)
  expect(screen.getByRole('menuitem', { name: 'Upload' })).toHaveFocus()
  fireEvent.keyDown(menu, { key: 'ArrowDown' })
  expect(screen.getByRole('menuitem', { name: 'Download' })).toHaveFocus()
  view.rerender(<MenuButton label="File menu" items={[...enabled]} />)
  expect(screen.getByRole('menuitem', { name: 'Download' })).toHaveFocus()
  view.rerender(<MenuButton label="File menu" items={[enabled[0], items[1]]} />)
  expect(screen.getByRole('menuitem', { name: 'Upload' })).toHaveFocus()
})
