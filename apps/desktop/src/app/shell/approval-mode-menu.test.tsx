import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { ApprovalModeMenu } from '@/app/chat/composer/approval-mode-menu'
import { StatusbarControls } from '@/app/shell/statusbar-controls'
import { group, split } from '@/components/pane-shell/tree/model'
import { $activeTreeGroup, $hiddenTreePanes, $layoutTree } from '@/components/pane-shell/tree/store'
import { $workspaceMode, $workspaceOwnerKey } from '@/components/pane-shell/workspace-scope'
import { registry } from '@/contrib/registry'
import { $approvalModes, approvalModeForProfile, reconcileApprovalModeForProfile } from '@/store/approval-mode'
import { $focusedTreePaneId } from '@/store/session-focus'
import { stubMenuDomApis, stubResizeObserver } from '@/test/jsdom'

import { useApprovalModeStatusbarItem } from './approval-mode-menu'

beforeAll(() => {
  stubResizeObserver()
  stubMenuDomApis()
})

afterEach(() => {
  cleanup()
  $approvalModes.set({})
})

function Harness({
  connectionId,
  gatewayState = 'open',
  profile = 'default',
  requestGateway
}: {
  connectionId?: null | string
  gatewayState?: string
  profile?: string
  requestGateway: (method: string, params?: Record<string, unknown>) => Promise<unknown>
}) {
  const item = useApprovalModeStatusbarItem(profile, requestGateway, gatewayState, undefined, connectionId)

  return (
    <MemoryRouter>
      <StatusbarControls items={[item]} />
    </MemoryRouter>
  )
}

describe('approval mode statusbar item', () => {
  it('shares the Bot owner approval mode across the shell and composer while keeping other connections separate', async () => {
    const requestGateway = vi.fn(async (_method, params) => ({ value: params?.value ?? 'off' }))
    reconcileApprovalModeForProfile('default', 'smart', 'studio')
    render(
      <>
        <section aria-label="Shell">
          <Harness connectionId="local" requestGateway={requestGateway} />
        </section>
        <section aria-label="Bot">
          <ApprovalModeMenu connectionId="local" profile="default" requestGateway={requestGateway} />
        </section>
      </>
    )

    const shell = within(screen.getByRole('region', { name: 'Shell' }))
    const bot = within(screen.getByRole('region', { name: 'Bot' }))
    await waitFor(() => {
      expect(shell.getByRole('button', { name: /do not ask/i })).toBeTruthy()
      expect(bot.getByRole('button', { name: /do not ask/i })).toBeTruthy()
    })

    fireEvent.pointerDown(bot.getByRole('button', { name: /do not ask/i }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /ask for approval/i }))
    await waitFor(() => expect(shell.getByRole('button', { name: /ask for approval/i })).toBeTruthy())

    fireEvent.pointerDown(shell.getByRole('button', { name: /ask for approval/i }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /approve for me/i }))
    await waitFor(() => expect(bot.getByRole('button', { name: /approve for me/i })).toBeTruthy())

    expect(approvalModeForProfile('default', 'local')).toBe('smart')
    expect(approvalModeForProfile('default', 'studio')).toBe('smart')
    expect(requestGateway).toHaveBeenCalledWith('config.set', {
      key: 'approvals.mode',
      value: 'manual',
      profile: 'default'
    })
  })

  it('scopes the hint to workspaces that declare per-profile approvals without extra mode reads', async () => {
    const previousTree = $layoutTree.get()
    const previousGroup = $activeTreeGroup.get()
    const previousHidden = $hiddenTreePanes.get()
    const room = 'plugin-workspace:room'
    const generic = 'plugin-workspace:generic'
    const requestGateway = vi.fn(async (_method: string, _params?: Record<string, unknown>) => ({ value: 'off' }))
    const configReads = () => requestGateway.mock.calls.filter(([method]) => method === 'config.get').length

    const disposers = [
      registry.register({ area: 'panes', data: { approvalScope: 'per-profile' }, id: room }),
      registry.register({ area: 'panes', data: {}, id: generic })
    ]

    const layout = (roomActive: string, genericGroup = false) =>
      split('row', [
        group(['workspace'], { id: 'chat' }),
        group(genericGroup ? [generic] : [room, 'preview'], {
          active: genericGroup ? generic : roomActive,
          id: 'plugin'
        }),
        group(['files'], { id: 'side' })
      ])

    try {
      act(() => {
        $layoutTree.set(layout(room))
        $activeTreeGroup.set('chat')
        $activeTreeGroup.set('plugin')
      })
      render(<Harness requestGateway={requestGateway} />)
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      // Navigation never re-reads the mode: a read issued mid-write would supersede the write.
      expect(configReads()).toBe(1)

      act(() => $activeTreeGroup.set('side'))
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      expect($focusedTreePaneId.get()).toBe('workspace')

      // A preview fronting the room's group covers the room without leaving it.
      act(() => {
        $layoutTree.set(layout('preview'))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set([room])))
      await waitFor(() => expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy())
      act(() => $hiddenTreePanes.set(new Set()))

      act(() => $activeTreeGroup.set('chat'))
      await waitFor(() => expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy())

      act(() => {
        $layoutTree.set(layout(room))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set([room])))
      expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set()))

      // A workspace that declares no approval scope keeps the profile's menu.
      act(() => {
        $layoutTree.set(layout(room, true))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy()

      // A preview covering the remembered chat keeps the chat's menu while a room is visible beside it.
      const chatBehindPreview = (active: string) =>
        split('row', [group(['workspace', 'preview'], { active, id: 'chat' }), group([room], { id: 'plugin' })])

      act(() => {
        $layoutTree.set(chatBehindPreview('workspace'))
        $activeTreeGroup.set('chat')
      })
      act(() => $layoutTree.set(chatBehindPreview('preview')))
      expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy()
      expect(configReads()).toBe(1)
    } finally {
      cleanup()
      disposers.forEach(dispose => dispose())
      $hiddenTreePanes.set(previousHidden)
      $layoutTree.set(previousTree)
      $activeTreeGroup.set(previousGroup)
    }
  })

  it('does not carry a retained group room’s approval hint into another Aino workspace', async () => {
    const previous = {
      tree: $layoutTree.get(),
      focus: $activeTreeGroup.get(),
      mode: $workspaceMode.get(),
      owner: $workspaceOwnerKey.get()
    }
    const room = 'plugin-workspace:bot-room'
    const dispose = registry.register({
      area: 'panes',
      data: {
        approvalScope: 'per-profile',
        tabPresentation: 'conversation',
        workspaceScope: { mode: 'bots', ownerKey: 'room-owner' }
      },
      id: room
    })
    const requestGateway = vi.fn(async () => ({ value: 'off' }))

    try {
      $workspaceMode.set('bots')
      $workspaceOwnerKey.set('room-owner')
      $layoutTree.set(group(['workspace', room], { id: 'main', active: room }))
      $activeTreeGroup.set('main')
      render(<Harness requestGateway={requestGateway} />)
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()

      act(() => $workspaceOwnerKey.set('other-bot'))
      await waitFor(() => expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy())
      act(() => $workspaceOwnerKey.set('room-owner'))
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()

      act(() => $workspaceMode.set('sessions'))
      expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy()
      expect(requestGateway).toHaveBeenCalledTimes(1)
    } finally {
      cleanup()
      dispose()
      $layoutTree.set(previous.tree)
      $activeTreeGroup.set(previous.focus)
      $workspaceMode.set(previous.mode)
      $workspaceOwnerKey.set(previous.owner)
    }
  })

  it('writes the selected mode through the gateway and updates its shared trigger label', async () => {
    const requestGateway = vi.fn(async (_method, params) => ({ value: params?.value ?? 'smart' }))
    render(<Harness profile="work" requestGateway={requestGateway} />)

    fireEvent.pointerDown(screen.getByRole('button', { name: /approve for me/i }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /ask for approval/i }))

    await waitFor(() => {
      // The menu shows the "work" profile, so the write must name it (#125969); an unscoped
      // `config.set` would edit whichever profile the backend was launched with instead.
      expect(requestGateway).toHaveBeenCalledWith('config.set', {
        key: 'approvals.mode',
        value: 'manual',
        profile: 'work'
      })
      expect(screen.getByRole('button', { name: /ask for approval/i })).toBeTruthy()
    })
  })

  it('syncs once the gateway opens instead of sitting on the pre-sync default', async () => {
    // Boot order: the shell (and this chip) mount while the socket is still
    // connecting, so the sync must wait for 'open' — and then actually run.
    // A sync attempted while connecting rejects ("Hermes gateway
    // unavailable") and, swallowed, would leave the chip on its optimistic
    // 'smart' default for the whole session even though the configured mode
    // is 'off'.
    const requestGateway = vi.fn(async () => ({ value: 'off' }))

    const { rerender } = render(<Harness gatewayState="connecting" profile="boot" requestGateway={requestGateway} />)

    expect(requestGateway).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /approve for me/i })).toBeTruthy()

    rerender(<Harness gatewayState="open" profile="boot" requestGateway={requestGateway} />)

    await waitFor(() => {
      expect(requestGateway).toHaveBeenCalledWith('config.get', { key: 'approvals.mode', profile: 'boot' })
      expect(screen.getByRole('button', { name: /do not ask/i })).toBeTruthy()
    })
  })
})
