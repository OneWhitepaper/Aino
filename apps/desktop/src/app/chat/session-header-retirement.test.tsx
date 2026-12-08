import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, expect, it } from 'vitest'

import { paneChrome } from '@/components/pane-shell/tree/renderer/track-model'
import { registry } from '@/contrib/registry'
import { $selectedStoredSessionId, $sessions } from '@/store/session'
import { $sessionTiles } from '@/store/session-states'
import { stubMenuDomApis } from '@/test/jsdom'
import { makeSessionInfo } from '@/test/session-info'

import { watchSessionTiles, WorkspaceHeaderMenu } from './session-tile'

beforeAll(stubMenuDomApis)
afterEach(() => {
  cleanup()
  $sessionTiles.set([])
  $sessions.set([])
  $selectedStoredSessionId.set(null)
})

it.each(['primary', 'tile'] as const)('keeps %s session actions without active handoff controls', surface => {
  const session = makeSessionInfo({ id: 'historical-code', title: 'Historical implementation', execution_mode: 'code' })
  $sessions.set([session])
  $selectedStoredSessionId.set(session.id)

  try {
    let header: ReactNode = <WorkspaceHeaderMenu />

    if (surface === 'tile') {
      $sessionTiles.set([{ storedSessionId: session.id }])
      watchSessionTiles()
      const pane = registry.getArea('panes').find(item => item.id === `session-tile:${session.id}`)
      header = pane ? paneChrome(pane).headerMenu?.() : null
    }

    render(<MemoryRouter>{header}</MemoryRouter>)
    expect(screen.queryByRole('button', { name: /Continue in (Work|Code)|Linked conversation/ })).toBeNull()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Session actions' }), { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: /Rename/ })).toBeTruthy()
  } finally {
    cleanup()
  }
})
