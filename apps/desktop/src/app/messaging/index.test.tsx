// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $changeEventsAvailable, $pairingChangeTick, $platformsChangeTick } from '@/store/live-sync'
import { $connection } from '@/store/session'
import { $settingsScopeOverride } from '@/store/settings-scope'
import type { MessagingPlatformInfo } from '@/types/hermes'

import { MessagingView } from './index'

// Imports are static on purpose: `await import(...)` inside test bodies ran
// against the test timer, and a cold evaluate of the MessagingView graph blew
// the 15s timeout — the timed-out first test then left the DOM empty for
// every later test. vi.mock calls below are hoisted above these imports, so
// the mocks still apply.

const getMessagingPlatforms = vi.fn()
const updateMessagingPlatform = vi.fn()
const getPairing = vi.fn()
const approvePairing = vi.fn()
const revokePairing = vi.fn()
const openExternalLink = vi.fn()
const runGatewayRestart = vi.fn()
const watchGatewayRestartOutcome = vi.fn()
const startTelegramOnboarding = vi.fn()
const getTelegramOnboardingStatus = vi.fn()
const applyTelegramOnboarding = vi.fn()
const notify = vi.fn()
const installMessagingCatalogPlatform = vi.fn()
const connectMessagingPlatform = vi.fn()
const startMessagingOnboarding = vi.fn()
const cancelMessagingOnboarding = vi.fn()

vi.mock('@/api/messaging-onboarding', () => ({
  startMessagingOnboarding: (...args: unknown[]) => startMessagingOnboarding(...args),
  cancelMessagingOnboarding: (...args: unknown[]) => cancelMessagingOnboarding(...args),
  connectMessagingPlatform: (...args: unknown[]) => connectMessagingPlatform(...args)
}))

vi.mock('@/hermes', () => ({
  approvePairing: (platformId: string, requestId: string, profile?: null | string) =>
    approvePairing(platformId, requestId, profile),
  getMessagingPlatforms: (profile?: null | string) => getMessagingPlatforms(profile),
  getPairing: (profile?: null | string) => getPairing(profile),
  installMessagingCatalogPlatform: (name: string, profile?: null | string) =>
    installMessagingCatalogPlatform(name, profile),
  getProfiles: vi.fn(async () => ({ profiles: [] })),
  revokePairing: (platformId: string, userId: string, profile?: null | string) =>
    revokePairing(platformId, userId, profile),
  setApiRequestProfile: vi.fn(),
  applyTelegramOnboarding: (pairingId: string, ids: string[], profile?: null | string) =>
    applyTelegramOnboarding(pairingId, ids, profile),
  cancelTelegramOnboarding: vi.fn(async () => ({ ok: true })),
  getTelegramOnboardingStatus: (pairingId: string, profile?: null | string) =>
    getTelegramOnboardingStatus(pairingId, profile),
  startTelegramOnboarding: (botName?: string, profile?: null | string) => startTelegramOnboarding(botName, profile),
  updateMessagingPlatform: (id: string, body: unknown, profile?: null | string) =>
    updateMessagingPlatform(id, body, profile)
}))

vi.mock('qrcode', () => ({ toDataURL: vi.fn(async () => 'data:image/png;base64,QR') }))

// Keep store/profile's side-effecting imports inert (pulled in via the shared
// settings scope store) — same seam as store/profile.test.ts.
vi.mock('@/store/gateway', () => ({
  $gateway: { get: () => null, subscribe: () => () => {} },
  ensureGatewayForAgent: vi.fn(async () => undefined),
  ensureGatewayForProfile: vi.fn(async () => undefined),
  openGatewayForProfile: vi.fn(async () => undefined)
}))
vi.mock('@/lib/query-client', () => ({ invalidateProfileScopedQueries: vi.fn() }))
vi.mock('@/store/starmap', () => ({ reloadOpenStarmapGraph: vi.fn(), resetStarmapGraph: vi.fn() }))

vi.mock('@/lib/external-link', () => ({
  openExternalLink: (href: string) => openExternalLink(href),
  openLink: vi.fn()
}))

vi.mock('@/store/notifications', () => ({
  notify: (notification: unknown) => notify(notification),
  notifyError: vi.fn(),
  resetNotifications: vi.fn()
}))

vi.mock('@/store/system-actions', async () => {
  const { atom } = await import('nanostores')

  return {
    $gatewayRestarting: atom(false),
    runGatewayRestart: () => runGatewayRestart(),
    watchGatewayRestartOutcome: () => watchGatewayRestartOutcome()
  }
})

function platform(patch: Partial<MessagingPlatformInfo> = {}): MessagingPlatformInfo {
  return {
    configured: false,
    description: 'A platform.',
    docs_url: '',
    enabled: false,
    env_vars: [],
    gateway_running: true,
    id: 'teams',
    name: 'Microsoft Teams',
    state: 'disabled',
    ...patch
  }
}

beforeEach(() => {
  updateMessagingPlatform.mockResolvedValue({ ok: true, platform: 'teams' })
  getPairing.mockResolvedValue({ approved: [], pending: [] })
  runGatewayRestart.mockResolvedValue(true)
  watchGatewayRestartOutcome.mockResolvedValue(true)
  connectMessagingPlatform.mockResolvedValue({ ok: true, hot_served: true, state: 'connecting' })
  startMessagingOnboarding.mockRejectedValue(new Error('offline'))
  cancelMessagingOnboarding.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// Static import at module scope (after the hoisted vi.mock calls) so the
// heavy component-tree transform is paid during collection, not billed against
// the first test's testTimeout — inside a test body it exceeded the budget on
// loaded CI runners and cascaded the whole file (main runs 34599517793,
// 34600757569, 34601269252). Same pattern as chat/index.test.tsx.
void import('./index')

async function renderMessaging(locale: 'en' | 'zh' = 'en', openFirst = true) {
  let result: ReturnType<typeof render>
  await act(async () => {
    result = render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <MemoryRouter>
          <MessagingView />
        </MemoryRouter>
      </I18nProvider>
    )
  })

  if (openFirst) {
    const card = result!.container.querySelector<HTMLButtonElement>('.messaging-platform-card')

    if (card) {
      await act(async () => {
        fireEvent.click(card)
      })
    }
  }

  return result!
}

describe('MessagingView runtime metadata localization', () => {
  it('localizes built-in platform descriptions in simplified Chinese', async () => {
    const englishDescription = 'Run Hermes from Telegram DMs, groups, and topics.'
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({
          description: englishDescription,
          id: 'telegram',
          name: 'Telegram'
        })
      ]
    })

    await renderMessaging('zh', false)

    expect(await screen.findByRole('button', { name: '电报（Telegram）' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '电报（Telegram）' }))
    expect(screen.getByRole('heading', { name: '电报（Telegram）' })).toBeTruthy()
    expect(screen.getAllByText('在 Telegram 私聊、群组和话题中使用 Aino。').length).toBeGreaterThan(0)
    expect(screen.queryByText(englishDescription)).toBeNull()
  })

  it('preserves descriptions from unknown plugin platforms', async () => {
    const pluginDescription = 'A custom relay supplied by your plugin.'
    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ description: pluginDescription, id: 'custom-relay', name: 'Custom Relay' })]
    })

    await renderMessaging('zh', false)

    expect((await screen.findAllByText(pluginDescription)).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Custom Relay' })).toBeTruthy()
  })

  it('searches Chinese names and original brands while saving with the canonical platform id', async () => {
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({ id: 'dingtalk', name: 'DingTalk' }),
        platform({ id: 'wecom_callback', name: 'WeCom (app)' })
      ]
    })

    await renderMessaging('zh', false)

    expect(await screen.findByRole('button', { name: '钉钉' })).toBeTruthy()
    const search = screen.getByRole('textbox')

    fireEvent.change(search, { target: { value: '企业微信' } })
    fireEvent.click(screen.getByRole('button', { name: '企业微信（应用）' }))
    expect(screen.getByRole('heading', { name: '企业微信（应用）' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(screen.queryByRole('button', { name: '钉钉' })).toBeNull()
    fireEvent.change(search, { target: { value: 'WeCom' } })
    expect(screen.getByRole('button', { name: '企业微信（应用）' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '企业微信（应用）' }))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() =>
      expect(updateMessagingPlatform).toHaveBeenCalledWith('wecom_callback', { enabled: true }, 'default')
    )
  })
})

describe('MessagingView profile scope', () => {
  it('names the active profile explicitly instead of sending an unscoped request', async () => {
    $settingsScopeOverride.set(null)
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform()] })

    await renderMessaging()

    // #118432: the backend resolves an omitted profile against the home it was
    // LAUNCHED under, so "follow the active profile" has to be said out loud
    // rather than left to the ambient fallback.
    await waitFor(() => expect(getMessagingPlatforms).toHaveBeenCalledWith('default'))
    expect(getPairing).toHaveBeenCalledWith('default')
  })
})

describe('MessagingView status filter', () => {
  const rowNames = (container: HTMLElement) =>
    [...container.querySelectorAll('ul > li > button')].map(
      row => row.querySelector('.messaging-platform-name')?.textContent
    )

  it('offers a tab only for tones some platform is in, and narrows the list to that tone', async () => {
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({ enabled: true, id: 'discord', name: 'Discord', state: 'connected' }),
        platform({ enabled: true, id: 'slack', name: 'Slack', state: 'retrying' }),
        platform({ id: 'teams', name: 'Microsoft Teams' })
      ]
    })

    const { container } = await renderMessaging('en', false)

    await waitFor(() => expect(rowNames(container)).toHaveLength(3))
    expect(screen.queryByRole('button', { name: 'Errors' })).toBeNull()

    fireEvent.click(screen.getAllByRole('button', { name: /Needs attention/ })[0])

    expect(rowNames(container)).toEqual(['Slack'])
  })

  it('returns to all platforms when the selected detailed connection state disappears', async () => {
    const failed = platform({ enabled: true, id: 'discord', name: 'Discord', state: 'startup_failed' })
    const idle = platform({ id: 'teams', name: 'Microsoft Teams' })
    getMessagingPlatforms.mockResolvedValue({ platforms: [failed, idle] })
    const { container } = await renderMessaging('en', false)

    fireEvent.click(screen.getByText('Filter by connection state'))
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }))
    expect(rowNames(container)).toEqual(['Discord'])

    getMessagingPlatforms.mockResolvedValue({
      platforms: [{ ...failed, state: 'connected' }, idle]
    })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() => expect(rowNames(container)).toEqual(['Discord', 'Microsoft Teams']))
  })
})

describe('MessagingView enable switch', () => {
  it('labels the enable switch with the platform state', async () => {
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ enabled: true })] })

    await renderMessaging()

    const toggle = await screen.findByRole('switch', { name: 'Disable Microsoft Teams' })
    expect(toggle.closest('label')?.textContent).toBe('Enabled')
  })

  it.each([
    { id: 'weixin', name: 'WeChat', onboarding: true },
    { id: 'qqbot', name: 'QQ', onboarding: true },
    { id: 'feishu', name: 'Feishu', onboarding: true },
    { id: 'telegram', name: 'Telegram', onboarding: false }
  ])('disables and re-enables configured $name directly on its page scope', async ({ id, name, onboarding }) => {
    $settingsScopeOverride.set('worker')
    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ id, name, onboarding, configured: true, enabled: true, state: 'connected' })]
    })
    updateMessagingPlatform.mockResolvedValue({ ok: true, platform: id, hot_served: true })

    try {
      await renderMessaging()
      const disable = await screen.findByRole('switch', { name: `Disable ${name}` })
      expect(disable.hasAttribute('disabled')).toBe(false)
      fireEvent.click(disable)
      await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalledWith(id, { enabled: false }, 'worker'))

      const enable = await screen.findByRole('switch', { name: `Enable ${name}` })
      await waitFor(() => expect(enable.hasAttribute('disabled')).toBe(false))
      fireEvent.click(enable)
      await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalledWith(id, { enabled: true }, 'worker'))
      expect(await screen.findByRole('switch', { name: `Disable ${name}` })).toBeTruthy()
      expect(runGatewayRestart).not.toHaveBeenCalled()
    } finally {
      await act(async () => $settingsScopeOverride.set(null))
    }
  })

  it.each([true, false])(
    'keeps the quick-setup switch visible without saved credentials when enabled is %s',
    async enabled => {
      $settingsScopeOverride.set(null)
      getMessagingPlatforms.mockResolvedValue({
        platforms: [
          platform({
            id: 'weixin',
            name: 'WeChat',
            onboarding: true,
            enabled,
            state: enabled ? 'not_configured' : 'disabled'
          })
        ]
      })
      updateMessagingPlatform.mockResolvedValue({ ok: true, platform: 'weixin', hot_served: true })

      await renderMessaging()
      const toggle = await screen.findByRole('switch', { name: `${enabled ? 'Disable' : 'Enable'} WeChat` })
      await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false))

      if (enabled) {
        fireEvent.click(toggle)
        await waitFor(() =>
          expect(updateMessagingPlatform).toHaveBeenCalledWith('weixin', { enabled: false }, 'default')
        )
      }
    }
  )

  it.each([
    { id: 'qqbot', name: 'QQ', scope: 'default' },
    { id: 'weixin', name: 'WeChat', scope: 'worker' }
  ])('toggles $name while its QR is waiting without reconnecting an unsaved account', async ({ id, name, scope }) => {
    $settingsScopeOverride.set(scope === 'default' ? null : scope)
    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ id, name, onboarding: true })]
    })
    startMessagingOnboarding.mockResolvedValue({
      pairing_id: `pair-${id}`,
      qr_payload: `https://example.test/pair/${id}`,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      poll_interval: 30
    })
    updateMessagingPlatform.mockResolvedValue({ ok: true, platform: id, needs_activation: true })

    try {
      await renderMessaging()
      await screen.findByAltText(`${name} connection QR code`)
      const enable = screen.getByRole('switch', { name: `Enable ${name}` })
      await waitFor(() => expect(enable.hasAttribute('disabled')).toBe(false))
      fireEvent.click(enable)
      await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalledWith(id, { enabled: true }, scope))
      expect(connectMessagingPlatform).not.toHaveBeenCalled()

      const disable = await screen.findByRole('switch', { name: `Disable ${name}` })
      await waitFor(() => expect(disable.hasAttribute('disabled')).toBe(false))
      fireEvent.click(disable)
      await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalledWith(id, { enabled: false }, scope))
      expect(cancelMessagingOnboarding).toHaveBeenCalledWith(
        id,
        `pair-${id}`,
        expect.objectContaining({ profile: scope })
      )
      expect(cancelMessagingOnboarding.mock.invocationCallOrder[0]).toBeLessThan(
        updateMessagingPlatform.mock.invocationCallOrder[1]
      )
    } finally {
      await act(async () => $settingsScopeOverride.set(null))
    }
  })

  it("drops the previous profile's credential placeholders on the very first post-switch render", async () => {
    // #96542: blanking the stale platforms state in a passive effect lets the
    // "new scope + old data" frame paint first, so the new profile briefly
    // showed the PREVIOUS profile's redacted Telegram token as the field
    // placeholder. The reset must happen during render — after the scope
    // switch returns from act(), the old value is already gone from the DOM
    // with no waitFor() in between.
    const { $settingsScopeOverride } = await import('@/store/settings-scope')
    const oldToken = '123456:AAE-previous-profile-token'

    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({
          env_vars: [
            {
              advanced: false,
              description: 'Telegram bot token from @BotFather.',
              is_password: true,
              is_set: true,
              key: 'TELEGRAM_TOKEN',
              prompt: 'Token',
              redacted_value: oldToken,
              required: true,
              url: null
            }
          ],
          id: 'telegram',
          name: 'Telegram'
        })
      ]
    })

    $settingsScopeOverride.set(null)
    await renderMessaging()
    fireEvent.click(screen.getByRole('button', { name: 'Use existing credentials' }))

    // The previous profile's redacted token is visible as the placeholder.
    expect(await screen.findByPlaceholderText(oldToken)).not.toBeNull()

    // Switch the scope while B's fetch stays pending, so any stale rendering
    // would still be showing A's data.
    //
    // Note on coverage: jsdom cannot observe the paint-order race itself
    // (act() flushes passive effects synchronously, so an effect-based reset
    // also clears before the assertion; outside act() the commit itself is
    // deferred). This test therefore pins the reset *semantics* — after a
    // scope switch the previous profile's credential placeholder must be gone
    // from the DOM even while the new profile's fetch is still pending. The
    // paint-order guarantee ("the stale frame never reaches the screen") is
    // carried by resetting during render per the React docs pattern instead
    // of in a passive effect, which fires after paint.
    getMessagingPlatforms.mockReturnValue(new Promise(() => {}))

    await act(async () => {
      $settingsScopeOverride.set('profile-b')
    })

    // Synchronous assertion — no waitFor: the reset must have discarded the
    // stale platforms state before the new profile's fetch resolves.
    expect(screen.queryByPlaceholderText(oldToken)).toBeNull()

    // Let pending work settle and restore the shared store.
    await act(async () => {
      $settingsScopeOverride.set(null)
    })
  })

  it("drops profile A's late response after the scope switched to B", async () => {
    // #96542 (second mechanism): A's in-flight getMessagingPlatforms resolves
    // AFTER the switch to B and must not repaint A's redacted token under B.
    const tokenA = '123456:AAE-profile-a-token'

    let resolveA: (value: unknown) => void = () => {}

    getMessagingPlatforms.mockImplementation((profile?: null | string) =>
      profile === 'profile-b'
        ? new Promise(() => {})
        : new Promise(resolve => {
            resolveA = resolve
          })
    )

    $settingsScopeOverride.set(null)
    await renderMessaging()

    await act(async () => {
      $settingsScopeOverride.set('profile-b')
    })

    await act(async () => {
      resolveA({
        platforms: [
          platform({
            env_vars: [
              {
                advanced: false,
                description: 'Telegram bot token from @BotFather.',
                is_password: true,
                is_set: true,
                key: 'TELEGRAM_TOKEN',
                prompt: 'Token',
                redacted_value: tokenA,
                required: true,
                url: null
              }
            ],
            id: 'telegram',
            name: 'Telegram'
          })
        ]
      })
    })

    expect(screen.queryByPlaceholderText(tokenA)).toBeNull()

    getMessagingPlatforms.mockReset()
    await act(async () => {
      $settingsScopeOverride.set(null)
    })
  })
})

describe('MessagingView setup-guide link', () => {
  it('hides the setup-guide button for a plugin platform with no docs URL', async () => {
    // Teams (and other plugin platforms) ship an empty docs_url. Rendering an
    // anchor with href="" let Electron resolve it to the app's own packaged
    // index.html and fail with an OS "file not found" dialog. The button must
    // simply not appear when there is no guide to open.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ docs_url: '' })] })

    await renderMessaging()

    expect((await screen.findAllByText('Microsoft Teams')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Open setup guide')).toBeNull()
  })

  it('opens a real docs URL through the validated external opener', async () => {
    const docsUrl = 'https://hermes-agent.nousresearch.com/docs/user-guide/messaging/teams'
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ docs_url: docsUrl })] })

    await renderMessaging()

    const link = await screen.findByText('Open setup guide')
    await act(async () => {
      fireEvent.click(link)
    })

    await waitFor(() => expect(openExternalLink).toHaveBeenCalledWith(docsUrl))
  })
})

describe('MessagingView pairing', () => {
  const pendingUser = {
    age_minutes: 3,
    platform: 'teams',
    request_id: 'a1b2c3d4e5f60718',
    user_id: '7712345',
    user_name: 'Bee'
  }

  it('approves the listed request by its request id, never by a code', async () => {
    // The whole point of the request-id grant path: the UI can only ever send
    // the server-side row id, because the one-time code is never returned by
    // the API. Posting anything derived from the code could not be approved.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform()] })
    getPairing.mockResolvedValue({ approved: [], pending: [pendingUser] })
    approvePairing.mockResolvedValue({ ok: true, user: { user_id: '7712345', user_name: 'Bee' } })

    await renderMessaging()

    const approve = await screen.findByRole('button', { name: 'Approve' })
    await act(async () => {
      fireEvent.click(approve)
    })

    await waitFor(() => expect(approvePairing).toHaveBeenCalledWith('teams', 'a1b2c3d4e5f60718', 'default'))
  })

  it('restores the pending row when approval fails', async () => {
    // Optimistic removal must not silently swallow the request: a failed
    // approve has to leave the operator something to retry.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform()] })
    getPairing.mockResolvedValue({ approved: [], pending: [pendingUser] })
    approvePairing.mockRejectedValue(new Error('500 boom'))

    await renderMessaging()

    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    })

    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy()
    expect(screen.getByText('Bee')).toBeTruthy()
  })

  it('still renders platforms when the pairing endpoint fails', async () => {
    // An older backend without the endpoint must not blank the page.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform()] })
    getPairing.mockRejectedValue(new Error('404 not found'))

    await renderMessaging()

    expect((await screen.findAllByText('Microsoft Teams')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })

  it('refetches pending rows on pairing.changed, not on platforms.changed', async () => {
    // The two signals are not interchangeable: platforms.changed tracks
    // connect/disconnect health via gateway_state.json, which a new pairing
    // request never moves. Riding it would leave someone invisible in the
    // pending list until an unrelated reconnect happened to fire.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform()] })
    getPairing.mockResolvedValue({ approved: [], pending: [] })

    await renderMessaging()
    await act(async () => {
      $changeEventsAvailable.set(true)
    })
    getPairing.mockClear()

    // Someone DMs the bot: the store moves, the watcher ticks pairing.changed.
    getPairing.mockResolvedValue({ approved: [], pending: [pendingUser] })
    await act(async () => {
      $pairingChangeTick.set($pairingChangeTick.get() + 1)
    })

    await waitFor(() => expect(getPairing).toHaveBeenCalled())
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy()

    // A platform health tick alone must not be what fetches pairing.
    getPairing.mockClear()
    await act(async () => {
      $platformsChangeTick.set($platformsChangeTick.get() + 1)
    })
    expect(getPairing).not.toHaveBeenCalled()
  })
})

describe('MessagingView guarded live connection', () => {
  it('enables a new manual account and preserves a busy adapter without restarting the owner', async () => {
    const fields = [
      { key: 'QQ_APP_ID', prompt: 'App ID', is_password: false },
      { key: 'QQ_CLIENT_SECRET', prompt: 'Client secret', is_password: true }
    ].map(row => ({
      ...row,
      advanced: false,
      description: '',
      is_set: false,
      redacted_value: null,
      required: true,
      url: null
    }))

    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ id: 'qqbot', name: 'QQ', onboarding: true, env_vars: fields })]
    })
    updateMessagingPlatform.mockResolvedValue({ ok: true, platform: 'qqbot', needs_activation: true })
    connectMessagingPlatform.mockResolvedValue({ ok: false, hot_served: false, needs_restart: false, state: 'busy' })
    await renderMessaging()
    fireEvent.click(screen.getByRole('button', { name: 'Use existing credentials' }))
    fireEvent.change(screen.getByLabelText('App ID'), { target: { value: 'application' } })
    fireEvent.change(screen.getByLabelText('App Secret'), { target: { value: 'test-secret' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })
    await waitFor(() => expect(connectMessagingPlatform).toHaveBeenCalled())
    expect(updateMessagingPlatform).toHaveBeenCalledWith(
      'qqbot',
      { env: { QQ_APP_ID: 'application', QQ_CLIENT_SECRET: 'test-secret' }, enabled: true },
      'default'
    )
    expect(screen.getByText('This platform is handling a message. Try connecting again when it finishes.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull()
    expect(runGatewayRestart).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({
          id: 'qqbot',
          name: 'QQ',
          onboarding: true,
          configured: true,
          enabled: true,
          state: 'connected',
          updated_at: '2026-11-13T10:10:00Z',
          env_vars: fields
        })
      ]
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'QQ' }))
    expect(screen.queryByText('This platform is handling a message. Try connecting again when it finishes.')).toBeNull()
    expect(screen.getAllByText('Connected').length).toBeGreaterThan(0)
  })
})

describe('MessagingView restart banner', () => {
  const tokenField = {
    advanced: false,
    description: 'Bot token',
    is_password: true,
    is_set: false,
    key: 'TEAMS_TOKEN',
    prompt: 'Token',
    redacted_value: null,
    required: true,
    url: null
  }

  it('keeps a restart banner up after a save until the restart completes', async () => {
    // A toast vanishes; the credential still only loads on the next gateway
    // start. The page must keep saying so — and only stop once a restart
    // actually succeeded, not merely because one was requested.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ env_vars: [tokenField] })] })
    runGatewayRestart.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    await renderMessaging()

    fireEvent.change(await screen.findByLabelText('Token'), { target: { value: 'secret-1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    })

    await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalled())
    const restartNow = await screen.findByRole('button', { name: 'Restart now' })

    await act(async () => {
      fireEvent.click(restartNow)
    })
    // First attempt failed: banner stays.
    expect(await screen.findByRole('button', { name: 'Restart now' })).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restart now' }))
    })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull())
    expect(runGatewayRestart).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['the gateway applied it live', { applied: true, state: 'connected' }, false],
    ['the gateway could not build the adapter', { applied: false, detail: 'no adapter', state: 'unavailable' }, true]
  ])('asks for a restart after a save only when %s says so', async (_label, live, wantsRestart) => {
    // The running gateway answers for every profile (the default one included); `hot_served`
    // stays unset as an older backend would leave it, so only `live` decides.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ env_vars: [tokenField] })] })
    updateMessagingPlatform.mockResolvedValue({ live, needs_activation: true, ok: true, platform: 'teams' })

    await renderMessaging()

    fireEvent.change(await screen.findByLabelText('Token'), { target: { value: 'secret-1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    })

    await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalled())
    await waitFor(() => expect(Boolean(screen.queryByRole('button', { name: 'Restart now' }))).toBe(wantsRestart))
    expect(connectMessagingPlatform).not.toHaveBeenCalled()
  })

  it('drops the restart banner once a later save of the same platform comes up live', async () => {
    // Enabled before its credentials existed, the first save could not start it; the save that added
    // them did. The page must not keep asking for a restart the gateway no longer needs.
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ env_vars: [tokenField] })] })
    updateMessagingPlatform
      .mockResolvedValueOnce({
        live: { applied: false, detail: 'no adapter', state: 'unavailable' },
        ok: true,
        platform: 'teams'
      })
      .mockResolvedValueOnce({ live: { applied: true, state: 'connected' }, ok: true, platform: 'teams' })

    await renderMessaging()

    for (const value of ['secret-1', 'secret-2']) {
      fireEvent.change(await screen.findByLabelText('Token'), { target: { value } })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
      })

      if (value === 'secret-1') {
        expect(await screen.findByRole('button', { name: 'Restart now' })).toBeTruthy()
      }
    }

    await waitFor(() => expect(updateMessagingPlatform).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull())
  })

  it('says an enabled platform without credentials needs setup, never a restart', async () => {
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ env_vars: [tokenField] })] })
    updateMessagingPlatform.mockResolvedValue({
      live: { applied: true, detail: 'needs TEAMS_TOKEN', state: 'not_configured' },
      ok: true,
      platform: 'teams'
    })

    await renderMessaging()

    fireEvent.change(await screen.findByLabelText('Token'), { target: { value: 'secret-1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    })

    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: 'Needs setup' })))
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull()
  })
})

describe('MessagingView allowlist editor', () => {
  const allowlist = (patch: Record<string, unknown> = {}) => ({
    advanced: false,
    description: 'Allowed users',
    is_list: true,
    is_password: false,
    is_set: true,
    key: 'TEAMS_ALLOWED_USERS',
    prompt: 'Allowed users',
    redacted_value: '«redacted:111...222»',
    required: false,
    url: null,
    value: '111,222',
    ...patch
  })

  const entries = () =>
    screen.getAllByRole('textbox').filter(el => /^Allowed users \d+$/.test(el.getAttribute('aria-label') || ''))

  async function save() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save changes/ }))
    })
  }

  it('shows each saved ID in its own visible box and saves add/remove edits as one list', async () => {
    getMessagingPlatforms.mockResolvedValue({ platforms: [platform({ env_vars: [allowlist()] })] })
    await renderMessaging()

    await screen.findByLabelText('Allowed users 1')
    expect(entries().map(el => [(el as HTMLInputElement).type, (el as HTMLInputElement).value])).toEqual([
      ['text', '111'],
      ['text', '222']
    ])

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
    fireEvent.click(screen.getByRole('button', { name: /Add another/ }))
    // A pasted comma list splits into one box per entry.
    fireEvent.change(entries()[1], { target: { value: '333, 444' } })
    expect(entries().map(el => (el as HTMLInputElement).value)).toEqual(['222', '333', '444'])

    await save()
    expect(updateMessagingPlatform).toHaveBeenCalledWith(
      'teams',
      { env: { TEAMS_ALLOWED_USERS: '222,333,444' } },
      'default'
    )
  })

  it('clears a saved allowlist when every entry is removed', async () => {
    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ env_vars: [allowlist({ redacted_value: '«redacted:111»', value: '111' })] })]
    })
    await renderMessaging()

    await screen.findByLabelText('Allowed users 1')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await save()
    expect(updateMessagingPlatform).toHaveBeenCalledWith(
      'teams',
      { clear_env: ['TEAMS_ALLOWED_USERS'], env: {} },
      'default'
    )
  })
})

describe('MessagingView Telegram quick setup', () => {
  it('runs the QR pairing to apply on the page scope and watches the backend restart', async () => {
    // Every call of one pairing must hit the SAME backend (the pairing lives in
    // that process's memory), so start/status/apply all carry the page's scope
    // and apply names the profile the credentials land in.
    const { $settingsScopeOverride } = await import('@/store/settings-scope')
    $settingsScopeOverride.set('worker')
    getMessagingPlatforms.mockResolvedValue({
      platforms: [platform({ id: 'telegram', name: 'Telegram', state: 'not_configured' })]
    })
    startTelegramOnboarding.mockResolvedValue({
      deep_link: 'https://t.me/BotFather?start=abc',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      pairing_id: 'pair-1',
      qr_payload: 'tg://pair',
      suggested_username: 'hermes_bot'
    })
    getTelegramOnboardingStatus.mockResolvedValue({
      bot_username: 'hermes_bot',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      owner_user_id: '8792111505',
      status: 'ready'
    })
    applyTelegramOnboarding.mockResolvedValue({
      bot_username: 'hermes_bot',
      needs_restart: false,
      ok: true,
      platform: 'telegram',
      restart_started: true
    })

    try {
      await renderMessaging()

      await act(async () => {
        fireEvent.click(await screen.findByRole('button', { name: /Create with QR/ }))
      })
      await waitFor(() => expect(startTelegramOnboarding).toHaveBeenCalledWith(undefined, 'worker'))

      const save = await screen.findByRole('button', { name: /Save and connect/ }, { timeout: 4000 })
      expect(getTelegramOnboardingStatus).toHaveBeenCalledWith('pair-1', 'worker')
      expect(screen.getByText('8792111505')).toBeTruthy()

      await act(async () => {
        fireEvent.click(save)
      })

      await waitFor(() => expect(applyTelegramOnboarding).toHaveBeenCalledWith('pair-1', ['8792111505'], 'worker'))
      await waitFor(() => expect(watchGatewayRestartOutcome).toHaveBeenCalled())
      expect(notify).toHaveBeenCalledWith({
        kind: 'success',
        message: 'Connected: @hermes_bot · Telegram saved; gateway restarting…',
        title: 'Telegram setup saved'
      })
      // The pairing UI is gone, but the card still names the bot that was just connected.
      expect(screen.queryByRole('button', { name: /Save and connect/ })).toBeNull()
      expect(screen.getByText('Connected')).toBeTruthy()
      expect(screen.getByText('@hermes_bot')).toBeTruthy()
    } finally {
      $settingsScopeOverride.set(null)
    }
  })
})

describe('MessagingView platform directory', () => {
  it('opens runtime plugin credentials only after choosing its configuration', async () => {
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({
          id: 'custom-hub',
          name: 'Custom Hub',
          env_vars: [
            {
              key: 'CUSTOM_HUB_TOKEN',
              prompt: 'Plugin token',
              description: 'Credential supplied by the plugin.',
              required: true,
              is_password: true,
              is_set: false,
              advanced: false,
              redacted_value: '',
              url: null
            }
          ]
        })
      ]
    })

    await renderMessaging('en', false)
    expect(screen.queryByLabelText('Plugin token')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Custom Hub' }))
    expect(await screen.findByRole('dialog', { name: 'Custom Hub' })).toBeTruthy()
    expect(screen.getByLabelText('Plugin token')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('includes a connected platform with pending approvals in the attention directory', async () => {
    getMessagingPlatforms.mockResolvedValue({
      platforms: [
        platform({ id: 'custom-hub', name: 'Custom Hub', state: 'connected', configured: true, enabled: true }),
        platform({ id: 'other', name: 'Other Platform' })
      ]
    })
    getPairing.mockResolvedValue({
      approved: [],
      pending: [
        {
          platform: 'custom-hub',
          user_id: 'user-7',
          user_name: 'Pending User',
          request_id: 'request-7'
        }
      ]
    })

    await renderMessaging('en', false)
    fireEvent.click(screen.getAllByRole('button', { name: /Needs attention/ })[0])
    expect(screen.getByRole('button', { name: 'Custom Hub' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Other Platform' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Custom Hub' }))
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy()
  })
})

describe('MessagingView catalog platforms', () => {
  const qqbot = {
    badge: 'official' as const,
    blocked: '',
    blocked_reason: '',
    disclosure: 'Messages travel between QQ servers and your gateway.',
    install_command: 'hermes plugins install qqbot',
    name: 'qqbot',
    summary: 'QQ Bot messaging platform.',
    title: 'qqbot'
  }

  async function openCatalogPlatform() {
    fireEvent.click(await screen.findByRole('button', { name: 'Available to install' }))
    fireEvent.click(await screen.findByRole('button', { name: /qqbot.*Official/i }))
  }

  it('installs a catalog platform on Install, then opens the card it registered', async () => {
    $settingsScopeOverride.set(null)
    getMessagingPlatforms.mockResolvedValue({ available: [qqbot], platforms: [platform()] })
    installMessagingCatalogPlatform.mockResolvedValue({ ok: true, platforms: ['qqbot'], plugin_name: 'qqbot' })

    await renderMessaging('en', false)
    await openCatalogPlatform()

    // What the backend lists once the plugin is installed: its own card, labelled and masked.
    getMessagingPlatforms.mockResolvedValue({
      available: [],
      platforms: [
        platform(),
        platform({
          id: 'qqbot',
          name: 'QQ Bot',
          env_vars: [
            {
              advanced: false,
              description: 'The App Secret',
              is_password: true,
              is_set: false,
              key: 'QQ_CLIENT_SECRET',
              prompt: 'App Secret',
              redacted_value: null,
              required: true,
              url: null
            }
          ]
        })
      ]
    })
    fireEvent.click(await screen.findByRole('button', { name: /^Install$/ }))
    await waitFor(() => expect(installMessagingCatalogPlatform).toHaveBeenCalledWith('qqbot', 'default'))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'QQ Bot' })).toBeTruthy())
  })

  it('drops a selected row that was installed elsewhere instead of still offering Install', async () => {
    $settingsScopeOverride.set(null)
    getMessagingPlatforms.mockResolvedValue({ available: [qqbot], platforms: [platform()] })

    await renderMessaging('en', false)
    await act(async () => {
      $changeEventsAvailable.set(true)
    })
    await openCatalogPlatform()
    expect(await screen.findByRole('button', { name: /^Install$/ })).toBeTruthy()

    // The background default install lands the plugin; the change watcher ticks platforms.changed.
    getMessagingPlatforms.mockResolvedValue({
      available: [],
      platforms: [platform(), platform({ id: 'qqbot', name: 'QQ Bot' })]
    })
    await act(async () => {
      $platformsChangeTick.set($platformsChangeTick.get() + 1)
    })

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Install$/ })).toBeNull())
    expect(screen.queryByText('Not installed')).toBeNull()
    expect(installMessagingCatalogPlatform).not.toHaveBeenCalled()
  })

  it('leaves the user where they went when an install finishes after Messaging unmounted', async () => {
    $settingsScopeOverride.set(null)
    getMessagingPlatforms.mockResolvedValue({
      available: [qqbot],
      platforms: [platform()]
    })
    let finish!: (value: unknown) => void
    installMessagingCatalogPlatform.mockImplementation(() => new Promise(resolve => (finish = resolve)))

    function Nav() {
      const navigate = useNavigate()
      const location = useLocation()

      return (
        <>
          <button onClick={() => navigate('/elsewhere')}>Leave Messaging</button>
          <div data-testid="current-route">{location.pathname}</div>
        </>
      )
    }

    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/messaging']}>
          <Nav />
          <Routes>
            <Route element={<MessagingView />} path="/messaging" />
            <Route element={<div>Elsewhere</div>} path="/elsewhere" />
          </Routes>
        </MemoryRouter>
      )
    })
    await openCatalogPlatform()
    fireEvent.click(await screen.findByRole('button', { name: /^Install$/ }))
    await waitFor(() => expect(installMessagingCatalogPlatform).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Leave Messaging' }))
    expect(screen.getByTestId('current-route').textContent).toBe('/elsewhere')

    getMessagingPlatforms.mockResolvedValue({
      available: [],
      platforms: [platform(), platform({ id: 'qqbot', name: 'QQ Bot' })]
    })
    await act(async () => {
      finish({ ok: true, platforms: ['qqbot'], plugin_name: 'qqbot' })
    })

    expect(screen.getByTestId('current-route').textContent).toBe('/elsewhere')
  })

  it('does not open an installed card after switching to another connection with the same profile', async () => {
    getMessagingPlatforms.mockResolvedValue({ available: [qqbot], platforms: [platform()] })
    let finish!: (value: unknown) => void
    installMessagingCatalogPlatform.mockImplementation(() => new Promise(resolve => (finish = resolve)))
    const previousConnection = $connection.get()

    try {
      await renderMessaging('en', false)
      await openCatalogPlatform()
      fireEvent.click(await screen.findByRole('button', { name: /^Install$/ }))
      expect(installMessagingCatalogPlatform).toHaveBeenCalledWith('qqbot', 'default')

      getMessagingPlatforms.mockResolvedValue({
        available: [qqbot],
        platforms: [platform({ id: 'qqbot', name: 'Other gateway card' })]
      })
      await act(async () => {
        $connection.set({
          baseUrl: 'http://127.0.0.1:3000',
          connectionId: 'studio',
          isFullscreen: false,
          logs: [],
          nativeOverlayWidth: 0,
          profile: 'default',
          token: '',
          windowButtonPosition: null,
          wsUrl: 'ws://127.0.0.1:3000'
        })
      })
      await act(async () => {
        finish({ ok: true, platforms: ['qqbot'], plugin_name: 'qqbot' })
      })

      expect(screen.queryByRole('dialog', { name: 'Other gateway card' })).toBeNull()
      expect(screen.getByRole('button', { name: /^Install$/ }).matches(':disabled')).toBe(false)
    } finally {
      await act(async () => $connection.set(previousConnection))
    }
  })

  it('says why a row cannot install and the command to run instead', async () => {
    $settingsScopeOverride.set(null)
    getMessagingPlatforms.mockResolvedValue({
      available: [{ ...qqbot, blocked: 'lazy_installs_off', blocked_reason: 'off' }],
      platforms: [platform()]
    })

    await renderMessaging('en', false)
    await openCatalogPlatform()
    expect(await screen.findByText(/security\.allow_lazy_installs/)).toBeTruthy()
    expect(screen.getByText('hermes plugins install qqbot')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Install$/ })).toBeNull()
  })
})
