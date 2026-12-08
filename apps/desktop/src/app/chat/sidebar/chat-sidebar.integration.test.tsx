// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as sessionApi from '@/api/sessions'
import { useSessionListActions } from '@/app/session/hooks/use-session-list-actions'
import { PaneVisibleContext } from '@/components/pane-shell/pane-visibility'
import { group, split } from '@/components/pane-shell/tree/model'
import { $layoutTree, noteActiveTreeGroup } from '@/components/pane-shell/tree/store'
import { SidebarProvider } from '@/components/ui/sidebar'
import { registry } from '@/contrib/registry'
import * as hermes from '@/hermes'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { setDraftExecutionMode, setExecutionModeFilter } from '@/store/execution-mode'
import {
  $dismissedAutoProjectIds,
  $pinnedSessionIds,
  $sidebarMessagingOpenIds,
  $sidebarPinsOpen,
  $sidebarProjectFilter,
  $sidebarRecentsOpen,
  $sidebarShowArchived,
  $sidebarStatusFilter,
  $sidebarWorkspaceNodeOpen,
  dismissAutoProject,
  restoreAutoProject,
  SESSION_SEARCH_FOCUS_EVENT,
  setSidebarAgentsGrouped,
  setSidebarGrouping
} from '@/store/layout'
import { $notifications, resetNotifications } from '@/store/notifications'
import { $openProjectsByProfile } from '@/store/open-projects'
import { $activeGatewayProfile, $profiles, setShowAllProfiles } from '@/store/profile'
import { $projectScope, ALL_PROJECTS, exitProjectScope } from '@/store/project-scope'
import { $projectDialog, $projects, $projectTree, closeProject, enterProject } from '@/store/projects'
import {
  $cronSessions,
  $currentCwd,
  $gatewayState,
  $messagingSessions,
  $messagingTruncated,
  $selectedStoredSessionId,
  $sessions,
  $sessionsLoadError,
  $sessionsLoading,
  $workspaceCwdOwner
} from '@/store/session'
import { $removedSessionIds } from '@/store/session-removal'
import { $sessionStates } from '@/store/session-states'
import { SIDEBAR_NAV_PREFS_AREA } from '@/store/sidebar-nav'
import { makeSessionInfo } from '@/test/session-info'

import { type AppView, appViewForPath, ROUTES_AREA, SIDEBAR_NAV_AREA } from '../../routes'

import { $gatewayGroupCollapsed } from './gateway-group-preferences'

import { ChatSidebar } from './index'

const noop = () => {}

const noopAsync = async () => {}

const sessionRows = [
  makeSessionInfo({ id: 'tile-one', last_active: 2, profile: 'default', started_at: 1, title: 'Tile one' }),
  makeSessionInfo({ id: 'tile-two', last_active: 2, profile: 'default', started_at: 1, title: 'Tile two' })
]

const renderSidebar = (
  pathname: string,
  currentView: AppView,
  onNewSessionInWorkspace = noop,
  onNavigate = noop,
  onRetrySessions: () => Promise<void> = noopAsync,
  visible = true,
  onResumeSession: (sessionId: string, session?: hermes.SessionInfo) => void = noop
) =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <SidebarProvider>
        <PaneVisibleContext.Provider value={visible}>
          <ChatSidebar
            currentView={currentView}
            onArchiveSession={noop}
            onBranchSession={noop}
            onDeleteSession={noop}
            onLoadMoreSessions={noop}
            onManageCronJob={noop}
            onNavigate={onNavigate}
            onNewSessionInWorkspace={onNewSessionInWorkspace}
            onNewSessionSplit={noop}
            onResumeSession={onResumeSession}
            onRetrySessions={onRetrySessions}
            onTriggerCronJob={noopAsync}
          />
        </PaneVisibleContext.Provider>
      </SidebarProvider>
    </MemoryRouter>
  )

const currentButtons = () =>
  screen
    .queryAllByRole('button')
    .filter(button => button.dataset.sidebar === 'menu-button' && button.dataset.active === 'true')

const expectOnlyCurrent = (label: string | null) => {
  const button = label ? screen.getByRole('button', { name: label }) : null

  expect(currentButtons()).toEqual(button ? [button] : [])
}

const expectOnlySelectedSession = (title: string | null) => {
  const rows = ['Tile one', 'Tile two']
    .map(label => screen.queryByText(label)?.closest('.group.row-hover'))
    .filter(row => row !== undefined)

  const selectedRows = rows.filter(row => row?.className.includes('bg-(--ui-row-active-background)'))
  const expected = title ? [screen.getByText(title).closest('.group.row-hover')] : []

  expect(selectedRows).toEqual(expected)
}

const focus = (groupId: null | string) => act(() => noteActiveTreeGroup(groupId))

describe('ChatSidebar navigation activity', () => {
  let disposeContributions: () => void

  beforeEach(() => {
    $dismissedAutoProjectIds.set([])
    setExecutionModeFilter('current')
    resetNotifications()
    $pinnedSessionIds.set([])
    $sidebarPinsOpen.set(true)
    $sidebarRecentsOpen.set(true)
    setSidebarGrouping('date')
    $sidebarWorkspaceNodeOpen.set({})
    $projects.set([])
    $openProjectsByProfile.set({})
    $projectTree.set([])
    $projectScope.set(ALL_PROJECTS)
    $projectDialog.set(null)
    disposeContributions = registry.registerMany([
      { area: ROUTES_AREA, id: 'kanban-page', data: { path: '/kanban' }, render: () => null },
      { area: ROUTES_AREA, id: 'reports-page', data: { path: '/reports' }, render: () => null },
      { area: SIDEBAR_NAV_AREA, id: 'kanban-nav', data: { codicon: 'project', label: 'Kanban', path: '/kanban' } },
      { area: SIDEBAR_NAV_AREA, id: 'reports-nav', data: { codicon: 'graph', label: 'Reports', path: '/reports' } }
    ])
    $selectedStoredSessionId.set('tile-one')
    $sessions.set(sessionRows)
    $removedSessionIds.set(new Set())
    $layoutTree.set(
      split('row', [
        group(['workspace'], { active: 'workspace', id: 'workspace-group' }),
        group(['session-tile:tile-one'], { active: 'session-tile:tile-one', id: 'tile-one-group' }),
        group(['session-tile:tile-two'], { active: 'session-tile:tile-two', id: 'tile-two-group' })
      ])
    )
    noteActiveTreeGroup('workspace-group')
  })

  afterEach(() => {
    cleanup()
    setDraftExecutionMode('work')
    setExecutionModeFilter('current')
    disposeContributions()
    $selectedStoredSessionId.set(null)
    $sessions.set([])
    $removedSessionIds.set(new Set())
    $layoutTree.set(null)
    noteActiveTreeGroup(null)
    $projects.set([])
    $projectTree.set([])
    $projectScope.set(ALL_PROJECTS)
    $projectDialog.set(null)
    $dismissedAutoProjectIds.set([])
    resetNotifications()
  })

  it.each([null, undefined])(
    'renders startup and reconnect with a %s cron payload through the list producer',
    async cronPayload => {
      $selectedStoredSessionId.set(null)
      $sessions.set([])
      $cronSessions.set([])
      $messagingSessions.set([])
      $gatewayState.set('connecting')
      setDraftExecutionMode('work')

      const list = vi.spyOn(hermes, 'listSidebarSessions').mockResolvedValue({
        recents: { sessions: [makeSessionInfo({ id: 'startup-work', title: 'Recovered Work' })] },
        cron: { sessions: cronPayload },
        messaging: { sessions: [] }
      } as unknown as hermes.SidebarSessionsResponse)

      const jobs = vi.spyOn(hermes, 'getCronJobs').mockResolvedValue([])
      const search = vi.spyOn(hermes, 'searchSessions').mockResolvedValue({ results: [] })

      try {
        renderSidebar('/', 'chat')
        expect(screen.getByRole('button', { name: 'New session' })).toBeTruthy()
        const { result } = renderHook(() => useSessionListActions({ profileScope: 'default' }))
        await act(async () => {
          $gatewayState.set('open')
          await result.current.refreshSessions()
        })
        expect($cronSessions.get()).toEqual([])
        expect(screen.getByText('Recovered Work')).toBeTruthy()
        act(() => window.dispatchEvent(new Event(SESSION_SEARCH_FOCUS_EVENT)))
        const dialog = screen.getByRole('dialog')
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Recovered' } })
        await waitFor(() => expect(search).toHaveBeenCalled())
        expect(within(dialog).getByText('Recovered Work')).toBeTruthy()
      } finally {
        list.mockRestore()
        jobs.mockRestore()
        search.mockRestore()
        $gatewayState.set('idle')
      }
    }
  )

  it('keeps Work and retired Code history reachable in recents and pins despite a saved current-mode filter', () => {
    $selectedStoredSessionId.set(null)
    setDraftExecutionMode('code')
    $sessions.set([
      makeSessionInfo({ id: 'code-pinned', title: 'Code pinned', execution_mode: 'code' }),
      makeSessionInfo({ id: 'work-pinned', title: 'Work pinned' }),
      makeSessionInfo({ id: 'code-recent', title: 'Code recent', execution_mode: 'code' }),
      makeSessionInfo({ id: 'work-recent', title: 'Work recent' })
    ])
    $pinnedSessionIds.set(['code-pinned', 'work-pinned'])
    renderSidebar('/', 'chat')
    expect(screen.getByText('Work recent')).toBeTruthy()
    expect(screen.getByText('Work pinned')).toBeTruthy()
    expect(screen.getByText('Code recent')).toBeTruthy()
    expect(screen.getByText('Code pinned')).toBeTruthy()
    act(() => setExecutionModeFilter('all'))
    expect(screen.getByText('Work recent')).toBeTruthy()
    expect(screen.getByText('Work pinned')).toBeTruthy()
  })

  it('shows background work directly without a hidden-mode recovery button', () => {
    $selectedStoredSessionId.set(null)
    setDraftExecutionMode('code')
    $sessions.set([makeSessionInfo({ id: 'work-background', title: 'Background report' })])
    $sessionStates.set({ background: { storedSessionId: 'work-background', busy: true } } as never)
    renderSidebar('/', 'chat')
    expect(screen.queryByRole('button', { name: /running.*other mode/i })).toBeNull()
    expect(screen.getByText('Background report')).toBeTruthy()
    expect($sessionStates.get().background.busy).toBe(true)
    $sessionStates.set({})
  })

  it('shows both Work and retired Code history in project previews and entered project lanes', () => {
    $selectedStoredSessionId.set(null)
    setDraftExecutionMode('code')
    const work = makeSessionInfo({ id: 'project-work', title: 'Project Work', cwd: '/repo' })
    const code = makeSessionInfo({ id: 'project-code', title: 'Project Code', cwd: '/repo', execution_mode: 'code' })
    $sessions.set([work, code])
    $projectTree.set([
      {
        id: 'p_modes',
        label: 'Mode project',
        path: '/repo',
        sessionCount: 2,
        previewSessions: [work, code],
        repos: [
          {
            id: 'repo',
            label: 'repo',
            path: '/repo',
            sessionCount: 2,
            groups: [{ id: 'lane', label: 'Main', path: '/repo', sessions: [work, code] }]
          }
        ]
      }
    ])
    $openProjectsByProfile.set({ default: [{ id: 'p_modes', path: '/repo' }] })
    renderSidebar('/', 'chat')
    expect(screen.getByText('Project Work')).toBeTruthy()
    expect(screen.getByText('Project Code')).toBeTruthy()
    act(() => $projectScope.set('p_modes'))
    expect(screen.getByText('Project Work')).toBeTruthy()
    expect(screen.getByText('Project Code')).toBeTruthy()
    act(() => setExecutionModeFilter('all'))
    expect(screen.getByText('Project Work')).toBeTruthy()
  })

  it('keeps loaded and unloaded history searchable across retired execution modes', async () => {
    $selectedStoredSessionId.set(null)
    setDraftExecutionMode('code')
    $sessions.set([makeSessionInfo({ id: 'search-work', title: 'Work match' })])

    const search = vi.spyOn(hermes, 'searchSessions').mockResolvedValue({
      results: [
        {
          session_id: 'search-work',
          title: 'Work match',
          source: 'desktop',
          model: null,
          snippet: 'match',
          role: 'user',
          session_started: 1
        },
        {
          session_id: 'search-code',
          title: 'Code match',
          source: 'desktop',
          model: null,
          snippet: 'match',
          role: 'user',
          session_started: 1,
          execution_mode: 'code'
        }
      ]
    } as never)

    try {
      renderSidebar('/', 'chat')
      fireEvent.click(screen.getByRole('button', { name: 'View all conversations' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'Search sessions' }), { target: { value: 'match' } })
      const dialog = within(screen.getByRole('dialog'))
      await waitFor(() => expect(dialog.getByText('Code match')).toBeTruthy())
      expect(dialog.getByText('Work match')).toBeTruthy()
      act(() => setExecutionModeFilter('all'))
      expect(dialog.getByText('Work match')).toBeTruthy()
    } finally {
      search.mockRestore()
    }
  })

  it('shows the Aino brand without execution-mode navigation on a retired Code history row', () => {
    $sessions.set([makeSessionInfo({ id: 'old-code', title: 'Old Code archive', execution_mode: 'code' })])
    $selectedStoredSessionId.set('old-code')
    const resume = vi.fn()
    renderSidebar('/old-code', 'chat', noop, noop, noopAsync, true, resume)
    expect(screen.getByText('Aino')).toBeTruthy()
    expect(screen.getByText('Old Code archive')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Switch Aino mode/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: /Aino Code/ })).toBeNull()
    fireEvent.click(screen.getByText('Old Code archive'))
    expect(resume).toHaveBeenCalledWith('old-code', expect.objectContaining({ execution_mode: 'code' }))
  })

  it('opens retired Code history from the Archived view', async () => {
    const session = makeSessionInfo({
      id: 'archived-code',
      title: 'Archived implementation',
      execution_mode: 'code',
      archived: true
    })

    const list = vi
      .spyOn(sessionApi, 'listAllProfileSessions')
      .mockResolvedValue({ sessions: [session], total: 1, limit: 100, offset: 0 })

    const resume = vi.fn()
    $sidebarShowArchived.set(true)

    try {
      renderSidebar('/', 'chat', noop, noop, noopAsync, true, resume)
      fireEvent.click(await screen.findByText('Archived implementation'))
      expect(resume).toHaveBeenCalledWith(
        'archived-code',
        expect.objectContaining({ execution_mode: 'code', archived: true })
      )
    } finally {
      cleanup()
      $sidebarShowArchived.set(false)
      list.mockRestore()
    }
  })

  it('keeps navigation and session activity coherent with the focused pane', () => {
    renderSidebar('/kanban', 'extension')
    expectOnlyCurrent(null)
    expectOnlySelectedSession(null)

    focus('tile-one-group')
    expectOnlyCurrent(null)
    expectOnlySelectedSession('Tile one')

    focus('tile-two-group')
    expectOnlyCurrent(null)
    expectOnlySelectedSession('Tile two')

    focus(null)
    expectOnlyCurrent(null)
    expectOnlySelectedSession(null)

    focus('tile-two-group')
    act(() => {
      $removedSessionIds.set(new Set(['tile-two']))
      $sessions.set([sessionRows[0]])
    })
    expectOnlyCurrent(null)
    expectOnlySelectedSession(null)

    act(() => {
      $removedSessionIds.set(new Set())
      $sessions.set(sessionRows)
    })

    for (const [pathname, currentView, label] of [
      ['/profiles', 'profiles', 'Workspaces'],
      ['/capabilities', 'capabilities', 'Capabilities'],
      ['/messaging', 'messaging', 'Messaging'],
      ['/artifacts', 'artifacts', 'Artifacts'],
      ['/cron', 'cron', 'Scheduled jobs']
    ] as const) {
      cleanup()
      focus('workspace-group')
      renderSidebar(pathname, currentView)
      expectOnlyCurrent(null)
      expect(screen.queryByRole('button', { name: label })).toBeNull()
      expectOnlySelectedSession(null)

      focus('tile-one-group')
      expectOnlyCurrent(null)
      expectOnlySelectedSession('Tile one')
    }

    cleanup()
    focus('workspace-group')
    renderSidebar('/reports', 'extension')
    expectOnlyCurrent(null)

    cleanup()
    disposeContributions()
    disposeContributions = noop
    focus('workspace-group')
    renderSidebar('/kanban', 'extension')
    expect(screen.queryByRole('button', { name: 'Kanban' })).toBeNull()
    expectOnlyCurrent(null)
    expectOnlySelectedSession(null)
  })

  it.each(['/capabilities', '/profiles', '/settings'])(
    'does not project chat search over %s when retained tile focus is stale',
    path => {
      renderSidebar(path, appViewForPath(path))
      focus('tile-one-group')

      expect(registry.getArea('titleBar.center').some(item => item.id === 'sessions:search')).toBe(false)
    }
  )

  it('keeps the retained Sessions search out of the Agent Hub titlebar', () => {
    renderSidebar('/tile-one', 'chat', noop, noop, noopAsync, false)
    expect(registry.getArea('titleBar.center').some(item => item.id === 'sessions:search')).toBe(false)
  })

  it('opens real search on request and keeps it out of standalone pages', () => {
    function Navigation() {
      const location = useLocation()
      const navigate = useNavigate()

      return (
        <SidebarProvider>
          <button onClick={() => navigate('/capabilities?tab=tools')}>Tools page</button>
          <button onClick={() => navigate(-1)}>Back</button>
          <button onClick={() => navigate(1)}>Forward</button>
          <ChatSidebar
            currentView={appViewForPath(location.pathname)}
            onArchiveSession={noop}
            onBranchSession={noop}
            onDeleteSession={noop}
            onLoadMoreSessions={noop}
            onManageCronJob={noop}
            onNavigate={noop}
            onNewSessionInWorkspace={noop}
            onNewSessionSplit={noop}
            onResumeSession={noop}
            onTriggerCronJob={noopAsync}
          />
        </SidebarProvider>
      )
    }

    render(
      <MemoryRouter initialEntries={['/tile-one']}>
        <Navigation />
      </MemoryRouter>
    )
    const hasSearch = () => screen.queryByRole('dialog', { name: 'Search sessions' }) !== null
    expect(hasSearch()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'View all conversations' }))
    expect(hasSearch()).toBe(true)
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Search sessions' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tools page' }))
    expect(hasSearch()).toBe(false)
    act(() => window.dispatchEvent(new Event(SESSION_SEARCH_FOCUS_EVENT)))
    expect(hasSearch()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    act(() => window.dispatchEvent(new Event(SESSION_SEARCH_FOCUS_EVENT)))
    expect(hasSearch()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    expect(hasSearch()).toBe(false)
  })

  it('keeps project entry points visible before any session exists and hides empty pins', () => {
    $sessions.set([])
    renderSidebar('/', 'chat')

    expect(screen.queryByRole('button', { name: 'Pinned' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Projects' })).toBeTruthy()
    expect(
      screen
        .getByRole('button', { name: 'Projects' })
        .closest('[data-sidebar-section]')
        ?.getAttribute('data-sidebar-section')
    ).toBe('projects')
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
    expect(screen.getByRole('button', { name: 'Projects' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('button', { name: 'Recent' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open folder as project…' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    const invocation = $projectDialog.get()
    expect(invocation?.mode).toBe('create')
    expect(invocation?.isCurrent?.()).toBe(true)
    const profile = $activeGatewayProfile.get()

    try {
      act(() => $activeGatewayProfile.set('another-workspace'))
      expect(invocation?.isCurrent?.()).toBe(false)
    } finally {
      act(() => $activeGatewayProfile.set(profile))
    }
  })

  it('shows only opened projects and keeps other project history reachable in recent chats', () => {
    const projectSession = makeSessionInfo({ id: 'project-chat', cwd: '/work/app', title: 'Build the app' })
    $projects.set([
      {
        id: 'p_app',
        name: 'App',
        slug: 'app',
        description: null,
        color: null,
        icon: null,
        board_slug: null,
        created_at: 1,
        folders: [{ path: '/work/app', label: null, is_primary: true, added_at: 1 }],
        primary_path: '/work/app',
        archived: false
      }
    ])
    $projectTree.set([
      { id: 'p_app', label: 'App', path: '/work/app', repos: [], sessionCount: 1, previewSessions: [projectSession] },
      { id: 'p_empty', label: 'Empty project', path: '/work/empty', repos: [], sessionCount: 0, previewSessions: [] },
      {
        id: '/work/discovered',
        label: 'Discovered repo',
        path: '/work/discovered',
        isAuto: true,
        repos: [],
        sessionCount: 0
      }
    ])
    $sessions.set([...sessionRows, projectSession])
    renderSidebar('/', 'chat')

    const recents = screen.getByRole('button', { name: 'Recent' }).closest('[data-sidebar-section]') as HTMLElement
    expect(screen.queryByRole('button', { name: 'Open App' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open Empty project' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open Discovered repo' })).toBeNull()
    expect(within(recents).getByText('Build the app')).toBeTruthy()

    act(() => {
      enterProject('p_app')
      enterProject('p_empty')
      exitProjectScope()
    })

    expect(within(recents).queryByText('Build the app')).toBeNull()
    expect(within(recents).getByText('Tile one')).toBeTruthy()
    expect(screen.getByText('Build the app')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open Empty project' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open Discovered repo' })).toBeNull()

    act(() => $pinnedSessionIds.set(['project-chat']))
    const pins = screen.getByRole('button', { name: 'Pinned' }).closest('[data-sidebar-section]') as HTMLElement
    expect(within(pins).getByText('Build the app')).toBeTruthy()
    expect(screen.getAllByText('Build the app')).toHaveLength(1)

    act(() => $pinnedSessionIds.set([]))
    expect(screen.queryByRole('button', { name: 'Pinned' })).toBeNull()
    expect(screen.getAllByText('Build the app')).toHaveLength(1)

    act(() => closeProject('p_app'))
    expect(screen.queryByRole('button', { name: 'Open App' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Open Empty project' })).toBeTruthy()
    expect(within(recents).getByText('Build the app')).toBeTruthy()
    expect($projects.get().some(project => project.id === 'p_app')).toBe(true)
    expect($projectTree.get().some(project => project.id === 'p_app')).toBe(true)

    act(() => {
      enterProject('p_app')
      closeProject('p_app')
      closeProject('p_empty')
    })
    expect($projectScope.get()).toBe(ALL_PROJECTS)
    expect(screen.queryByRole('button', { name: 'Open Empty project' })).toBeNull()
    expect(within(recents).getByText('Build the app')).toBeTruthy()
  })

  it('removes an opened auto project immediately, keeps it hidden after refresh, and supports Undo', () => {
    const history = makeSessionInfo({ id: 'discovered-chat', cwd: '/work/discovered', title: 'Discovered history' })

    const project = {
      id: '/work/discovered',
      label: 'Discovered repo',
      path: '/work/discovered',
      isAuto: true,
      repos: [],
      sessionCount: 1,
      previewSessions: [history]
    }

    $projectTree.set([project])
    $sessions.set([...sessionRows, history])
    enterProject(project.id)
    exitProjectScope()
    renderSidebar('/', 'chat')

    const recents = screen.getByRole('button', { name: 'Recent' }).closest('[data-sidebar-section]') as HTMLElement
    expect(within(recents).queryByText(history.title!)).toBeNull()
    const row = screen.getByRole('button', { name: /^Open Discovered repo/ }).closest('.aino-project-overview-row')!
    const actions = within(row as HTMLElement).getByRole('button', { name: 'Actions' })
    fireEvent.pointerDown(actions, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(actions, { button: 0, pointerType: 'mouse' })
    fireEvent.click(actions)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide from sidebar' }))

    expect(screen.queryByRole('button', { name: /^Open Discovered repo/ })).toBeNull()
    expect(within(recents).getByText(history.title!)).toBeTruthy()
    act(() => $projectTree.set([{ ...project }]))
    expect(screen.queryByRole('button', { name: /^Open Discovered repo/ })).toBeNull()
    expect(within(recents).getByText(history.title!)).toBeTruthy()

    // A registered project at this folder remains visible: dismissing the
    // discovery result must not remove a later explicit registration.
    act(() => $projectTree.set([{ ...project, id: 'p_discovered', isAuto: false }]))
    expect(screen.getByRole('button', { name: 'Open Discovered repo' })).toBeTruthy()
    act(() => $projectTree.set([{ ...project }]))
    expect(screen.queryByRole('button', { name: /^Open Discovered repo/ })).toBeNull()

    const undo = $notifications.get().find(notification => notification.action?.label === 'Undo')?.action
    expect(undo).toBeDefined()
    act(() => undo!.onClick())
    expect(screen.getByRole('button', { name: /^Open Discovered repo/ })).toBeTruthy()
    expect(within(recents).queryByText(history.title!)).toBeNull()
    expect(screen.getByText(history.title!)).toBeTruthy()
  })

  it('applies auto-project dismissal after adding projects from another gateway', () => {
    const previousRegistry = $connectionsRegistry.get()

    const remoteSession = makeSessionInfo({
      id: 'remote-chat',
      connection_id: 'studio',
      profile: 'default',
      cwd: '/work/remote',
      git_repo_root: '/work/remote',
      title: 'Remote work'
    })

    const id = JSON.stringify(['gateway-project', 'studio', '/work/remote'])

    $connectionsRegistry.set({
      version: 2,
      primary: 'local',
      secureTokenStorage: true,
      connections: [
        { id: 'local', label: 'This computer', kind: 'local', tokenSet: false, tokenPreview: null },
        { id: 'studio', label: 'Studio', kind: 'remote', tokenSet: true, tokenPreview: null }
      ]
    } as NonNullable<typeof $connectionsRegistry.value>)
    $sessions.set([remoteSession])

    try {
      renderSidebar('/', 'chat')
      expect(screen.getByRole('button', { name: /^Open remote/ })).toBeTruthy()
      act(() => dismissAutoProject(id))
      expect(screen.queryByRole('button', { name: /^Open remote/ })).toBeNull()
      act(() => $sessions.set([{ ...remoteSession }]))
      expect(screen.queryByRole('button', { name: /^Open remote/ })).toBeNull()
      act(() => restoreAutoProject(id))
      expect(screen.getByRole('button', { name: /^Open remote/ })).toBeTruthy()
    } finally {
      cleanup()
      $connectionsRegistry.set(previousRegistry)
    }
  })

  it('starts ordinary chat without the previously selected project folder', () => {
    $projectScope.set('p_previous')
    const start = vi.fn()
    const { container } = renderSidebar('/', 'chat', start)

    fireEvent.click(container.querySelector('[data-tour="sidebar-nav-new-session"]')!)
    expect(start).toHaveBeenCalledWith(null, { openTab: false })
    expect($projectScope.get()).toBe(ALL_PROJECTS)
  })

  it('opens session import from the recent section menu', () => {
    const onNavigate = vi.fn()
    renderSidebar('/', 'chat', noop, onNavigate)

    expect(screen.queryByRole('button', { name: 'Import session' })).toBeNull()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Session options' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import session' }))
    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ route: '/session-import' }))
  })

  // Teardown proof: the loader disposes a plugin's contributions on disable,
  // and that disposer alone must bring the row back — no store to clear.
  it('keeps new-session navigation preferences reversible after feature routes move to the activity rail', () => {
    const { container } = renderSidebar('/', 'chat')
    const hasNewSession = () => container.querySelector('[data-tour="sidebar-nav-new-session"]') !== null
    expect(hasNewSession()).toBe(true)
    expect(screen.queryByRole('button', { name: 'Kanban' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reports' })).toBeNull()

    let dispose = () => {}

    act(() => {
      dispose = registry.register({ area: SIDEBAR_NAV_PREFS_AREA, id: 'prefs', data: { hide: ['new-session'] } })
    })
    expect(hasNewSession()).toBe(false)
    expect(screen.getByRole('button', { name: 'Recent' })).toBeTruthy()

    act(() => dispose())
    expect(hasNewSession()).toBe(true)
  })
})

// #67600: a cold-start read that failed used to render as an empty account.
describe('ChatSidebar cold-start load failure', () => {
  afterEach(() => {
    cleanup()
    $sessions.set([])
    $sessionsLoading.set(true)
    $sessionsLoadError.set(false)
  })

  it('offers retry in place of the empty state', () => {
    const retry = vi.fn(noopAsync)
    $sessions.set([])
    $sessionsLoading.set(false)
    $sessionsLoadError.set(true)

    renderSidebar('/', 'chat', noop, noop, retry)

    expect(screen.getByText('Could not load sessions')).toBeTruthy()
    expect(screen.queryByText('No sessions yet')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

// #146510: see SidebarPinnedEmptyState.
describe('ChatSidebar pinned empty state under filters', () => {
  beforeEach(() => {
    $sessions.set(sessionRows)
    $sessionsLoading.set(false)
  })

  afterEach(() => {
    cleanup()
    $sidebarStatusFilter.set([])
    $sidebarProjectFilter.set([])
    $sidebarShowArchived.set(false)
    $pinnedSessionIds.set([])
    $sessions.set([])
    $sessionsLoading.set(true)
  })

  it('names the filter when it hides every pin', () => {
    $sessions.set([{ ...sessionRows[0], pinned: true }, sessionRows[1]])
    $pinnedSessionIds.set(['tile-one'])
    $sidebarStatusFilter.set(['working'])

    renderSidebar('/', 'chat')

    expect(screen.queryByText('Tile one')).toBeNull()
    expect(screen.queryByText('Shift-click a chat to pin')).toBeNull()
    // Pinned and Sessions both report the filter.
    expect(screen.getAllByText('No sessions match these filters')).toHaveLength(2)
  })

  it('omits the empty pinned section when no filter is on', () => {
    renderSidebar('/', 'chat')

    expect(screen.queryByText('Shift-click a chat to pin')).toBeNull()
    expect(screen.queryByText('Pinned')).toBeNull()
    expect(screen.queryByText('No sessions match these filters')).toBeNull()
  })

  it('omits the empty pinned section when the project filter does not resolve', () => {
    $sidebarProjectFilter.set(['/repos/gone'])

    renderSidebar('/', 'chat')

    expect(screen.queryByText('Shift-click a chat to pin')).toBeNull()
    expect(screen.queryByText('Pinned')).toBeNull()
  })

  it('drops the pin hint in the Archived view when Pinned is empty', () => {
    $sidebarShowArchived.set(true)

    renderSidebar('/', 'chat')

    expect(screen.queryByText('Shift-click a chat to pin')).toBeNull()
    expect(screen.getAllByText('No sessions match these filters')).toHaveLength(1)
  })
})

// Entering a project is a scope switch: the conversation main is showing keeps
// its workspace, so Files/Review and the composer's Git context can't drift to
// the project while the transcript stays on the old chat (#72772).
describe('ChatSidebar project entry', () => {
  const project = {
    id: '/repos/new-project',
    label: 'new-project',
    path: '/repos/new-project',
    repos: [],
    sessionCount: 0
  }

  beforeEach(() => {
    setSidebarAgentsGrouped(true)
    $projectTree.set([project])
    $selectedStoredSessionId.set(null)
    $workspaceCwdOwner.set(null)
    $currentCwd.set('/repos/old-project')
  })

  afterEach(() => {
    cleanup()
    $projectScope.set(ALL_PROJECTS)
    $projectTree.set([])
    $openProjectsByProfile.set({})
    setSidebarAgentsGrouped(false)
    $currentCwd.set('')
    $selectedStoredSessionId.set(null)
    $workspaceCwdOwner.set(null)
    $sessions.set([])
  })

  it("leaves a stored conversation's workspace alone", () => {
    $sessions.set(sessionRows)
    $selectedStoredSessionId.set('tile-one')
    $workspaceCwdOwner.set('tile-one')
    enterProject(project.id)

    renderSidebar('/tile-one', 'chat')

    expect($currentCwd.get()).toBe('/repos/old-project')
    expect($workspaceCwdOwner.get()).toBe('tile-one')
  })

  it('re-homes a fresh draft into the entered project', () => {
    enterProject(project.id)

    renderSidebar('/', 'chat')

    expect($currentCwd.get()).toBe(project.path)
  })
})

// Messaging platforms group rows by owner the same way recents does once every
// profile is on screen, so a Telegram thread is attributable to its profile
// (#87715). The platform's row cap and load-more stay the section's.
describe('ChatSidebar section labels', () => {
  const realProject = {
    id: '/repos/new-project',
    label: 'new-project',
    path: '/repos/new-project',
    repos: [],
    sessionCount: 0
  }

  // The synthetic Home bucket the backend emits when no project claimed a
  // session (no cwd / deleted workspace): one lane, no repo structure.
  const homeOnly = [
    {
      ...realProject,
      id: '__no_project__',
      label: 'Home',
      path: null,
      isNoProject: true,
      sessionCount: 2
    }
  ]

  afterEach(() => {
    cleanup()
    $projectScope.set(ALL_PROJECTS)
    $projectTree.set([])
    setSidebarAgentsGrouped(false)
    $sessions.set([])
  })

  it('labels the section "Projects" when the grouped tree has a real project', () => {
    setSidebarAgentsGrouped(true)
    $projectTree.set([realProject])

    renderSidebar('/', 'chat')

    expect(screen.getByText('Projects')).toBeTruthy()
    expect(screen.queryByText('Sessions')).toBeNull()
  })

  it('keeps separate Projects and Recent sections when grouping is on but no projects exist', () => {
    // The source-filter toggle with an empty tree: the section lists plain
    // chat sessions, so heading it "Projects" mislabeled them (#62537).
    setSidebarAgentsGrouped(true)
    $projectTree.set([])
    $sessions.set(sessionRows)

    renderSidebar('/', 'chat')

    expect(screen.getByText('Recent')).toBeTruthy()
    expect(screen.getByText('Projects')).toBeTruthy()
  })

  it('keeps separate Projects and Recent sections when the grouped tree is only the synthetic Home bucket', () => {
    // No real projects — every session fell into Home. A lone Home bucket is
    // the flat session list wearing a project costume, not a switcher.
    setSidebarAgentsGrouped(true)
    $projectTree.set(homeOnly)
    $sessions.set(sessionRows)

    renderSidebar('/', 'chat')

    expect(screen.getByText('Recent')).toBeTruthy()
    expect(screen.getByText('Projects')).toBeTruthy()
  })
})

describe('ChatSidebar empty-profile sections', () => {
  // A profile with no normal sessions but messaging threads / cron jobs must
  // still show them: the session area (and the sections inside it) is gated by
  // showSessionSections, which used to key only on normal-session visibility
  // and collapsed these profiles to the blank state (#63593).
  const telegramThread = (id: string, last_active: number) =>
    makeSessionInfo({ connection_id: 'local', id, last_active, profile: 'default', source: 'telegram', title: id })

  beforeEach(() => {
    $connectionsRegistry.set({
      version: 2,
      primary: 'local',
      secureTokenStorage: true,
      connections: [{ id: 'local', label: 'This computer', kind: 'local', tokenSet: false, tokenPreview: null }]
    } as NonNullable<typeof $connectionsRegistry.value>)
    $profiles.set([{ name: 'default', is_default: true }] as typeof $profiles.value)
    $sessions.set([])
    $messagingSessions.set([telegramThread('tg-one', 60), telegramThread('tg-two', 30)])
    $messagingTruncated.set(false)
    $sidebarMessagingOpenIds.set(['telegram'])
    $sessionsLoading.set(false)
  })

  afterEach(() => {
    cleanup()
    $messagingSessions.set([])
    $sidebarMessagingOpenIds.set([])
    $sessions.set([])
  })

  it('shows the messaging section for a profile with no normal sessions', () => {
    const { container } = renderSidebar('/', 'chat')

    // The Telegram platform section renders with its threads…
    expect(screen.getAllByText('Telegram').length).toBeGreaterThan(0)
    expect(screen.getByText('tg-one')).toBeTruthy()
    // …and the sidebar did not collapse to the blank state: the search field
    // only renders inside the session area, so its presence proves the area
    // (and the messaging sections inside it) rendered.
    expect(screen.getByText('tg-two')).toBeTruthy()
  })

  it('still shows the blank state when a profile has nothing at all', () => {
    $messagingSessions.set([])
    $sidebarMessagingOpenIds.set([])

    // SidebarBlankState: a centered "No sessions yet" plus a "New project"
    // button, rendered INSTEAD of the whole session area (search included).
    const { container } = renderSidebar('/', 'chat')

    expect(container.textContent).toContain('No sessions yet')
    expect(screen.queryByPlaceholderText('Search sessions…')).toBeNull()
  })

  it('shows a section per profile when several profiles have no chats anywhere', () => {
    $messagingSessions.set([])
    $sidebarMessagingOpenIds.set([])
    $profiles.set([
      { name: 'default', is_default: true },
      { name: 'work', is_default: false }
    ] as typeof $profiles.value)
    setShowAllProfiles(true)
    setSidebarGrouping('profile')

    try {
      const { container } = renderSidebar('/', 'chat')

      const groups = [...container.querySelectorAll<HTMLElement>('[data-gateway-group]')].map(
        node => node.dataset.gatewayGroup
      )

      // Search is contributed to the Aino titlebar, outside this sidebar harness.
      expect(screen.getByText('Recent')).toBeTruthy()
      expect(groups.some(id => id?.includes('"default"'))).toBe(true)
      expect(groups.some(id => id?.includes('"work"'))).toBe(true)
    } finally {
      setSidebarGrouping('date')
      setShowAllProfiles(false)
    }
  })
})

describe('ChatSidebar messaging owners', () => {
  const telegram = (id: string, profile: string, last_active: number) =>
    makeSessionInfo({ connection_id: 'local', id, last_active, profile, source: 'telegram', title: id })

  // Newest first: the 3-row cap lets default-1, work-1 and default-2 through.
  const threads = [
    telegram('default-1', 'default', 50),
    telegram('work-1', 'work', 40),
    telegram('default-2', 'default', 30),
    telegram('work-2', 'work', 20),
    telegram('default-3', 'default', 10)
  ]

  let root: HTMLElement

  const mount = () => {
    root = renderSidebar('/', 'chat').container
  }

  const telegramGroups = () =>
    [...root.querySelectorAll<HTMLElement>('[data-gateway-group]')].filter(node =>
      node.dataset.gatewayGroup!.startsWith(JSON.stringify(['messaging:telegram']).slice(0, -1))
    )

  const titlesIn = (node: HTMLElement) =>
    threads.map(thread => thread.id).filter(title => within(node).queryByText(title))

  beforeEach(() => {
    $connectionsRegistry.set({
      version: 2,
      primary: 'local',
      secureTokenStorage: true,
      connections: [{ id: 'local', label: 'This computer', kind: 'local', tokenSet: false, tokenPreview: null }]
    } as NonNullable<typeof $connectionsRegistry.value>)
    $profiles.set([
      { name: 'default', is_default: true },
      { name: 'work', is_default: false }
    ] as typeof $profiles.value)
    $sessions.set([
      makeSessionInfo({ connection_id: 'local', id: 'desk', last_active: 60, profile: 'default', title: 'desk' })
    ])
    $messagingSessions.set(threads)
    $messagingTruncated.set(false)
    $sidebarMessagingOpenIds.set(['telegram'])
  })

  afterEach(() => {
    cleanup()
    setSidebarGrouping('date')
    setShowAllProfiles(false)
    $activeGatewayProfile.set('default')
    $gatewayGroupCollapsed.set([])
    $sidebarMessagingOpenIds.set([])
    $messagingSessions.set([])
    $sessions.set([])
    $profiles.set([])
    $connectionsRegistry.set(null)
  })

  it('groups the capped rows by owner, pages the platform as a whole, and keeps its own collapse keys', () => {
    setSidebarGrouping('profile')
    mount()

    const [defaultGroup, workGroup] = telegramGroups()

    expect(telegramGroups()).toHaveLength(2)
    expect(titlesIn(defaultGroup)).toEqual(['default-1', 'default-2'])
    expect(titlesIn(workGroup)).toEqual(['work-1'])

    fireEvent.click(screen.getByRole('button', { name: 'Load 2 more' }))

    expect(titlesIn(telegramGroups()[0])).toEqual(['default-1', 'default-2', 'default-3'])
    expect(titlesIn(telegramGroups()[1])).toEqual(['work-1', 'work-2'])
    expect(screen.queryByRole('button', { name: /^Load \d+ more$/ })).toBeNull()

    fireEvent.click(within(telegramGroups()[0]).getByRole('button', { name: 'Hide default sessions' }))

    expect(screen.queryByText('default-1')).toBeNull()
    expect(screen.getByText('desk')).toBeTruthy()
  })

  it('tags rows with their profile under other groupings and stays flat when scoped to one profile', () => {
    setShowAllProfiles(true)
    setSidebarGrouping('date')
    mount()

    const row = (title: string) => screen.getByText(title).closest('.group.row-hover') as HTMLElement

    expect(telegramGroups()).toHaveLength(0)
    expect(within(row('work-1')).getByRole('img', { name: 'Bot: work' })).toBeTruthy()

    cleanup()
    setSidebarGrouping('profile')
    setShowAllProfiles(false)
    mount()

    expect(telegramGroups()).toHaveLength(0)
    expect(screen.queryByText('work-1')).toBeNull()
    expect(within(row('default-1')).queryByRole('img', { name: /^Bot:/ })).toBeNull()
  })
})
