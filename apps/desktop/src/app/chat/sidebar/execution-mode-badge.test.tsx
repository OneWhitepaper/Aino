import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { en } from '@/i18n/en'

import { ExecutionModeBadge } from './execution-mode-badge'

afterEach(cleanup)

it.each(['work', undefined] as const)('omits the ordinary Work badge for %s history', mode => {
  const { container } = render(<ExecutionModeBadge mode={mode} />)
  expect(container.textContent).toBe('')
})

it('keeps retired Code history identifiable', () => {
  render(<ExecutionModeBadge mode="code" />)
  expect(screen.getByLabelText(en.executionMode.retired)).toBeTruthy()
})
