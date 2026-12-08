import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import type * as GatewayStore from '@/store/gateway'
import { _resetInboxForTests } from '@/store/inbox'
import type { InboxItem } from '@/store/inbox'
import { $cronRunReadOnlyVerdicts, isCronRunReadOnly } from '@/store/read-only-transcript'
import { $sessionResumeRequest } from '@/store/session'

import { openCronRun } from '../cron/open-cron-run'

import { inboxRun, InboxView } from './index'

const { activeGatewayRoute, requestGatewayForAgent } = vi.hoisted(() => ({
  activeGatewayRoute: vi.fn(),
  requestGatewayForAgent: vi.fn()
}))

vi.mock('@/store/gateway', async importOriginal => ({
  ...(await importOriginal<typeof GatewayStore>()),
  activeGatewayRoute,
  requestGatewayForAgent
}))

function LocationProbe() {
  return createElement('output', { 'aria-label': 'Current route' }, useLocation().pathname)
}

function renderInbox() {
  return render(
    createElement(I18nProvider, {
      configClient: null,
      initialLocale: 'en',
      children: createElement(
        MemoryRouter,
        { initialEntries: ['/inbox'] },
        createElement(InboxView, {}),
        createElement(LocationProbe)
      )
    })
  )
}

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  delivered_at: 1_800_000_000,
  job_id: 'job-1',
  job_name: 'Stretch',
  preview: 'Time to stretch',
  running: false,
  session_id: 'local-run-1',
  unread: true,
  ...over
})

beforeEach(() => {
  _resetInboxForTests()
  $sessionResumeRequest.set(null)
  activeGatewayRoute.mockReset()
  requestGatewayForAgent.mockReset()
  $cronRunReadOnlyVerdicts.set(new Map())
})

afterEach(cleanup)

describe('opening an Inbox item', () => {
  it('opens a still-running item view-only: the server continues only a finished run', () => {
    const opened: string[] = []

    openCronRun(inboxRun(item({ running: true }), 'default'), id => opened.push(id))

    expect(opened).toEqual(['local-run-1'])
    expect(isCronRunReadOnly('local-run-1')).toBe(true)
  })

  it('opens a finished item writable, so the first reply continues it', () => {
    openCronRun(inboxRun(item(), 'default'), () => {})

    expect(isCronRunReadOnly('local-run-1')).toBe(false)
  })
})

it('opens a scheduled result and pins the resume to its own connection and profile', async () => {
  activeGatewayRoute.mockReturnValue({ connectionId: 'lab', profile: 'research' })
  requestGatewayForAgent.mockResolvedValueOnce({ items: [item({ unread: false })], unread_count: 0 })
  renderInbox()

  fireEvent.click(await screen.findByRole('button', { name: /Stretch/ }))

  expect(screen.getByLabelText('Current route').textContent).toContain('local-run-1')
  expect($sessionResumeRequest.get()).toMatchObject({
    ownerRoute: { connectionId: 'lab', profile: 'research' },
    sessionId: 'local-run-1'
  })
  expect(requestGatewayForAgent).toHaveBeenCalledWith('lab', 'research', 'inbox.list', { limit: 200 })
})

it('does not open or mark a result if its source moved before the click was handled', async () => {
  activeGatewayRoute.mockReturnValue({ connectionId: 'lab', profile: 'research' })
  requestGatewayForAgent.mockResolvedValueOnce({ items: [item()], unread_count: 1 })
  renderInbox()
  const row = await screen.findByRole('button', { name: /Stretch/ })

  activeGatewayRoute.mockReturnValue({ connectionId: 'other', profile: 'research' })
  fireEvent.click(row)

  expect(screen.getByLabelText('Current route').textContent).toBe('/inbox')
  expect($sessionResumeRequest.get()).toBeNull()
  expect(requestGatewayForAgent).toHaveBeenCalledTimes(1)
})
