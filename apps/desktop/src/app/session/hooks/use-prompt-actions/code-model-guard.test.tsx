import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { getCustomEndpoints } from '@/api/config'
import { getGlobalModelOptions } from '@/api/models'
import { createClientSessionState } from '@/lib/chat-runtime'
import { $composerAttachments, $composerDraft } from '@/store/composer'
import { requestGatewayForAgent, requestGatewayForProfile } from '@/store/gateway'
import { $notifications, clearNotifications } from '@/store/notifications'
import { setUnlistedSessionOwnerRows } from '@/store/session'
import { dropSessionState, publishSessionState } from '@/store/session-states'

import { actRender, Harness, type HarnessHandle, RUNTIME_SESSION_ID } from './index-test-utils'
import { clearSingleFlightSessionResumeState } from './single-flight-resume'

vi.mock('@/api/config', () => ({ getCustomEndpoints: vi.fn() }))
vi.mock('@/api/models', () => ({ getGlobalModelOptions: vi.fn() }))
vi.mock('@/hermes', () => ({
  getLatestSessionMessages: vi.fn(async () => ({ messages: [], session_id: 'session' })),
  getProfiles: vi.fn(async () => ({ profiles: [] })),
  getSession: vi.fn(),
  PROMPT_SUBMIT_REQUEST_TIMEOUT_MS: 1_800_000,
  setApiRequestProfile: vi.fn(),
  transcribeAudio: vi.fn()
}))
vi.mock('@/store/gateway', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestGatewayForAgent: vi.fn(),
  requestGatewayForProfile: vi.fn(),
  retainGatewayForSessionTurn: vi.fn(async () => () => undefined)
}))

beforeEach(() => {
  vi.mocked(requestGatewayForAgent).mockResolvedValue({ capabilities: [] })
  vi.mocked(requestGatewayForProfile).mockResolvedValue({ capabilities: [] })
  clearSingleFlightSessionResumeState()
  window.localStorage.removeItem('hermes.desktop.preparedSubmissions.v1')
  window.localStorage.removeItem('hermes.desktop.composerQueue.v1')
  vi.mocked(getGlobalModelOptions).mockResolvedValue({ providers: [] })
  vi.mocked(getCustomEndpoints).mockResolvedValue({ current: { provider: '', model: '', base_url: '' }, endpoints: [] })
  publishSessionState(RUNTIME_SESSION_ID, {
    ...createClientSessionState(),
    executionMode: 'code',
    provider: 'lab',
    model: 'm1'
  })
  $composerDraft.set('Keep my unsent request')
  $composerAttachments.set([
    { id: 'file-1', kind: 'file', label: 'README.md', refText: '@file:README.md', path: 'README.md' }
  ])
})

afterEach(() => {
  cleanup()
  dropSessionState(RUNTIME_SESSION_ID)
  $composerDraft.set('')
  $composerAttachments.set([])
  clearNotifications()
  setUnlistedSessionOwnerRows([])
  Reflect.deleteProperty(window, 'hermesDesktop')
  vi.clearAllMocks()
})

async function renderGuard(apiMode = 'chat_completions', info?: Promise<unknown>) {
  const create = vi.fn(async () => RUNTIME_SESSION_ID)

  const request = vi.fn(async (method: string) => {
    if (method === 'session.info') {
      return info ?? { provider: 'lab', model: 'm1', api_mode: apiMode }
    }

    return {}
  })

  let handle: HarnessHandle | null = null
  await actRender(
    <Harness
      createBackendSessionForSend={create}
      onReady={value => (handle = value)}
      refreshSessions={async () => undefined}
      requestGateway={request as never}
    />
  )
  // Eager drop-time upload is independent of Send; measure only submission effects.
  request.mockClear()

  return { handle: handle!, request, create }
}

it.each(['responses', 'chat_completions', 'anthropic_messages', ''])(
  'refuses a retired Code send on %s before admission, upload or protocol probing',
  async protocol => {
    const { handle, request, create } = await renderGuard(protocol)
    expect(await handle.submitText('Keep my unsent request')).toBe(false)
    expect(request).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(handle.state().messages).toEqual([])
    expect($composerDraft.get()).toBe('Keep my unsent request')
    expect($composerAttachments.get()).toHaveLength(1)
    expect($notifications.get().at(0)?.message).toMatch(/retired|移除/)
  }
)

it('keeps Work sends unchanged with the same model connection', async () => {
  publishSessionState(RUNTIME_SESSION_ID, {
    ...createClientSessionState(),
    executionMode: 'work',
    provider: 'lab',
    model: 'm1'
  })
  $composerAttachments.set([])
  const { handle, request } = await renderGuard()
  expect(await handle.submitText('Work still works')).toBe(true)
  expect(request.mock.calls.map(call => call[0])).toEqual(['prompt.submit'])
})

it('refuses a retired hidden history before a stale runtime can submit it as Work', async () => {
  publishSessionState(RUNTIME_SESSION_ID, {
    ...createClientSessionState(),
    executionMode: 'work',
    provider: 'lab',
    model: 'm1'
  })
  setUnlistedSessionOwnerRows([{ id: RUNTIME_SESSION_ID, execution_mode: 'code' }] as never)
  const { handle, request } = await renderGuard()

  expect(await handle.submitText('Keep my unsent request')).toBe(false)
  expect(request).not.toHaveBeenCalled()
  expect($composerDraft.get()).toBe('Keep my unsent request')
})
