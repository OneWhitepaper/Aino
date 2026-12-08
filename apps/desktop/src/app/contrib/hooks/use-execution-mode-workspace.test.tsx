import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { WritableAtom } from 'nanostores'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { Harness, type HarnessHandle } from '@/app/session/hooks/use-session-actions-harness'
import { announceGoneSessionDraft, freshDraftScope, stashSessionDraft, takeSessionDraft } from '@/store/composer'
import { getComposerModelSelection } from '@/store/composer-model-selection'
import {
  $executionModeRequest,
  getDraftExecutionMode,
  getExecutionWorkspace,
  rememberSessionExecutionMode,
  requestExecutionMode,
  setDraftExecutionMode
} from '@/store/execution-mode'
import { $activeGatewayProfile, $newChatProfile, $newChatRoute } from '@/store/profile'
import { $projectScope, ALL_PROJECTS } from '@/store/project-scope'
import {
  $freshDraftReady,
  $gatewayState,
  $selectedStoredSessionId,
  $sessions,
  $workspaceCwdOwner,
  setConnection,
  setCurrentModel,
  setCurrentModelSource,
  setCurrentProvider
} from '@/store/session'
import { $removedSessionIds } from '@/store/session-removal'
import { makeSessionInfo } from '@/test/session-info'

import type { PlatformAccountSnapshot } from '../../../../shared/platform-contract'
import { useFreshSessionRequest } from '../wiring-effects'

let actions: HarnessHandle
const rpc = vi.fn().mockRejectedValue(new Error('Unexpected network request'))

function Listener() {
  useFreshSessionRequest(actions.startFreshSessionDraft, true)

  return <output>{useLocation().pathname}</output>
}

async function mount(navigate = vi.fn()) {
  render(
    <Harness
      navigate={navigate}
      onReady={next => {
        actions = next
      }}
      requestGateway={rpc}
    />
  )
  render(
    <MemoryRouter initialEntries={['/']}>
      <Listener />
    </MemoryRouter>
  )
  await act(async () => {})
}

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => undefined
  Element.prototype.scrollIntoView ??= () => undefined
})

beforeEach(() => {
  localStorage.clear()
  announceGoneSessionDraft(null)
  $executionModeRequest.set(null)
  $newChatProfile.set(null)
  $newChatRoute.set(null)
  $activeGatewayProfile.set('default')
  setConnection({
    mode: 'local',
    connectionId: `hook-${crypto.randomUUID()}`,
    profile: 'default',
    registryScoped: true
  } as never)
  $selectedStoredSessionId.set(null)
  $workspaceCwdOwner.set(null)
  $freshDraftReady.set(true)
  $gatewayState.set('open')
  $sessions.set([])
  $projectScope.set(ALL_PROJECTS)
  $removedSessionIds.set(new Set())
  setDraftExecutionMode('work')
  rpc.mockClear()
})
afterEach(cleanup)

it('ignores retired Code navigation without changing the Work draft or its attachments', async () => {
  await mount()
  const key = freshDraftScope()
  await act(async () => {
    setCurrentModel('writer')
    setCurrentProvider('custom:writer')
    setCurrentModelSource('manual')
    stashSessionDraft(key, 'Report draft', [{ id: 'report', kind: 'file', label: 'Report', path: '/report.txt' }])
    requestExecutionMode('code')
  })
  expect(freshDraftScope()).toBe(key)
  expect(getDraftExecutionMode()).toBe('work')
  expect(takeSessionDraft(key)).toMatchObject({ text: 'Report draft', attachments: [{ id: 'report' }] })
  expect(getComposerModelSelection().model).toBe('writer')
  expect(rpc).not.toHaveBeenCalled()
})

it('recovers persisted mode draft on a remount', async () => {
  await mount()
  const key = freshDraftScope()
  await act(async () => {
    setCurrentModel('restore-me')
    setCurrentProvider('custom:coder')
    setCurrentModelSource('manual')
    stashSessionDraft(key, 'Reload draft', [])
  })
  expect(getExecutionWorkspace('work')?.draft?.model.model).toBe('restore-me')
  cleanup()
  setCurrentModel('')
  setCurrentProvider('')
  expect($selectedStoredSessionId.get()).toBeNull()
  expect($gatewayState.get()).toBe('open')
  await mount()
  await waitFor(() => expect(getComposerModelSelection().model).toBe('restore-me'))
  expect(getDraftExecutionMode()).toBe('work')
  expect(takeSessionDraft(freshDraftScope()).text).toBe('Reload draft')
})

it('switches account ownership without adopting the outgoing draft or selected history', async () => {
  const { platformModelCatalog } = await import('@/store/platform-models')

  const account = platformModelCatalog().account as WritableAtom<PlatformAccountSnapshot | null>

  account.set({ mode: 'production', account: { id: 'owner-a' } } as never)
  await mount()
  const key = freshDraftScope()
  await act(async () => {
    setCurrentModel('account-a-model')
    setCurrentProvider('custom:a')
    setCurrentModelSource('manual')
    stashSessionDraft(key, 'Private draft A', [])
  })
  await act(async () => account.set({ mode: 'production', account: { id: 'owner-b' } } as never))
  expect(freshDraftScope()).not.toBe(key)
  expect(getComposerModelSelection().model).toBe('')
  expect(takeSessionDraft(freshDraftScope()).text).toBe('')
  await act(async () => account.set({ mode: 'production', account: { id: 'owner-a' } } as never))
  expect(freshDraftScope()).toBe(key)
  expect(getComposerModelSelection().model).toBe('account-a-model')
  await act(async () => {
    $sessions.set([makeSessionInfo({ id: 'account-a-session', execution_mode: 'code' })])
    $selectedStoredSessionId.set('account-a-session')
  })
  await act(async () => account.set({ mode: 'production', account: { id: 'owner-b' } } as never))
  expect($selectedStoredSessionId.get()).toBeNull()
  account.set(null)
})

it('discards a mode request from the previous account so the new owner keeps recording its workspace', async () => {
  const { platformModelCatalog } = await import('@/store/platform-models')
  const account = platformModelCatalog().account as WritableAtom<PlatformAccountSnapshot | null>
  account.set({ mode: 'production', account: { id: 'pending-owner-a' } } as never)
  await mount()
  await act(async () => {
    requestExecutionMode('code')
    account.set({ mode: 'production', account: { id: 'pending-owner-b' } } as never)
  })
  await act(async () => {
    setCurrentModel('new-owner-model')
    setCurrentProvider('custom:new-owner')
    setCurrentModelSource('manual')
  })
  expect(getExecutionWorkspace('work')?.draft?.model.model).toBe('new-owner-model')
  expect($executionModeRequest.get()).toBeNull()
  cleanup()
  account.set(null)
})

it('leaves a Code session for the Work draft even when its mode arrives after selection', async () => {
  const navigate = vi.fn()
  await mount(navigate)
  const workDraft = freshDraftScope()
  await act(async () => {
    $selectedStoredSessionId.set('code-before-metadata')
    $workspaceCwdOwner.set('code-before-metadata')
  })
  await act(async () => {
    $sessions.set([makeSessionInfo({ id: 'code-before-metadata', execution_mode: 'code' })])
    rememberSessionExecutionMode('code-before-metadata', 'code')
  })
  navigate.mockClear()
  await act(async () => requestExecutionMode('work'))
  await waitFor(() => expect($selectedStoredSessionId.get()).toBeNull())
  expect(getDraftExecutionMode()).toBe('work')
  expect(freshDraftScope()).toBe(workDraft)
  expect(navigate).toHaveBeenCalledWith('/', { replace: false })
  expect(rpc).not.toHaveBeenCalled()
})
