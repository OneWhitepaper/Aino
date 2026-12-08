import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/model-default', () => ({ resolveModelDefault: async () => ({ platform: null }) }))
vi.mock('@/store/profile', async original => ({
  ...(await original<Record<string, unknown>>()),
  ensureGatewayProfile: vi.fn(async () => undefined),
  ensureGatewayAgent: vi.fn(async () => undefined)
}))

import {
  $modeWorkspaces,
  readDraftMode,
  readModePreference,
  readModeWorkspace
} from '@/store/execution-mode/workspaces'
import { $activeGatewayProfile, $newChatProfile, $newChatRoute, ensureGatewayProfile } from '@/store/profile'
import { markComposerSelectionManual, setCurrentModel, setCurrentProvider } from '@/store/session'

import { desktopSessionCreateParams } from './create-params'
import { createGatewaySession } from './session-create-request'

const scope = JSON.stringify(['production', 'alice', 'local', 'default'])
beforeEach(() => {
  vi.clearAllMocks()
  $activeGatewayProfile.set('default')
  $newChatProfile.set(null)
  $newChatRoute.set(null)
  $modeWorkspaces.set({})
  setCurrentModel('custom-model')
  setCurrentProvider('custom:lab')
  markComposerSelectionManual()
})

it('ignores retired Code launch preferences without deleting historical workspace references', () => {
  const archive = { sessionId: 'saved-code', projectScope: 'code-project', draft: null }
  $modeWorkspaces.set({ [scope]: { mode: 'code', draftMode: 'code', filter: 'current', code: archive } })
  expect(readModePreference(scope)).toBe('work')
  expect(readDraftMode(scope)).toBe('work')
  expect(readModeWorkspace(scope, 'code')).toEqual(archive)
})

it('refuses explicit Code creation before readiness, model probes or billing authority', async () => {
  await expect(desktopSessionCreateParams('', null, undefined, false, true, { executionMode: 'code' })).rejects.toThrow(
    /retired|停用|移除/i
  )
  expect(ensureGatewayProfile).not.toHaveBeenCalled()
})

it('blocks stale Code create requests even against an older gateway', async () => {
  const dispatch = vi.fn()
  await expect(createGatewaySession(null, { execution_mode: 'code' }, dispatch)).rejects.toThrow(/retired|停用|移除/i)
  expect(dispatch).not.toHaveBeenCalled()
})

it('keeps Work model and project selection on the existing Hermes route', async () => {
  const { params } = await desktopSessionCreateParams('/my-project')
  expect(params).toMatchObject({ source: 'desktop', cwd: '/my-project', provider: 'custom:lab', model: 'custom-model' })
  expect(params).not.toHaveProperty('execution_mode', 'code')
})
