import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'
import { useRetiredCodeSession } from '@/store/execution-mode'
import { $selectedStoredSessionId, $sessions, setUnlistedSessionOwnerRows } from '@/store/session'

import { ComposerRecoveryStatus } from './recovery-status'

afterEach(() => {
  cleanup()
  $selectedStoredSessionId.set(null)
  $sessions.set([])
  setUnlistedSessionOwnerRows([])
})

it('does not treat an unrelated Code archive as the new Work draft', () => {
  $sessions.set([{ id: 'old-code', execution_mode: 'code' }] as never)
  const { result } = renderHook(() => useRetiredCodeSession(undefined, undefined))

  expect(result.current).toBe(false)
})

it('refreshes the retirement notice when hidden history metadata arrives', async () => {
  $selectedStoredSessionId.set('hidden-code')
  await act(async () => {
    render(
      <I18nProvider initialLocale="en">
        <ComposerRecoveryStatus />
      </I18nProvider>
    )
  })
  expect(screen.queryByText(/Aino Code has been retired/)).toBeNull()
  await act(async () => {
    setUnlistedSessionOwnerRows([{ id: 'hidden-code', execution_mode: 'code' }] as never)
  })
  expect(screen.getByText(/Aino Code has been retired/)).toBeTruthy()
})

it('keeps a persistent read-only explanation on retired Code history', async () => {
  $selectedStoredSessionId.set('old-code')
  $sessions.set([{ id: 'old-code', execution_mode: 'code' }] as never)
  await act(async () => {
    render(
      <I18nProvider initialLocale="en">
        <ComposerRecoveryStatus />
      </I18nProvider>
    )
  })
  expect(screen.getByText(/Aino Code has been retired/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /new.*chat/i })).toBeTruthy()
})

it('does not show a retirement warning on normal Work history', async () => {
  $selectedStoredSessionId.set('work')
  $sessions.set([{ id: 'work', execution_mode: 'work' }] as never)
  await act(async () => {
    render(
      <I18nProvider initialLocale="en">
        <ComposerRecoveryStatus />
      </I18nProvider>
    )
  })
  expect(screen.queryByText(/Aino Code has been retired/)).toBeNull()
})
