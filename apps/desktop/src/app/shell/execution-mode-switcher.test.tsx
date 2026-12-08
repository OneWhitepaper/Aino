import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

import { ExecutionModeSwitcher } from './execution-mode-switcher'

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => undefined
  Element.prototype.scrollIntoView ??= () => undefined
})
afterEach(cleanup)

it('renders a static Aino brand when there are no other panes', () => {
  render(<ExecutionModeSwitcher />)
  expect(screen.getByText('Aino')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})

it('keeps unrelated pane choices without Work or Code entries', async () => {
  const onSelectPane = vi.fn()
  render(
    <ExecutionModeSwitcher
      onSelectPane={onSelectPane}
      otherItems={[{ id: 'hub', title: 'Agent Hub', description: 'Bots and collaboration' }]}
    />
  )
  fireEvent.keyDown(screen.getByRole('button', { name: 'Aino' }), { key: 'ArrowDown' })
  expect(await screen.findByRole('menuitemradio', { name: /^Aino$/ })).toBeTruthy()
  expect(screen.queryByRole('menuitemradio', { name: /Aino (Work|Code)/ })).toBeNull()
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^Agent Hub/ }))
  expect(onSelectPane).toHaveBeenCalledExactlyOnceWith('hub')
})
