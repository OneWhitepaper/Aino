import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { getCustomEndpoints } from '@/api/config'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { requestGatewayForAgent, requestGatewayForProfile } from '@/store/gateway'
import { $activeSessionId, $currentModel, $currentProvider } from '@/store/session'
import { stubMenuDomApis, stubResizeObserver } from '@/test/jsdom'

import { ModelMenuPanel } from './model-menu-panel'

vi.mock('@/api/config', () => ({ getCustomEndpoints: vi.fn(async () => ({ endpoints: [] })) }))
vi.mock('@/store/gateway', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestGatewayForAgent: vi.fn(async () => ({ capabilities: [] })),
  requestGatewayForProfile: vi.fn(async () => ({ capabilities: [] }))
}))

const providers = [
  { slug: 'custom:lab', name: 'Lab', models: ['m1'], is_user_defined: true, api_mode: 'chat_completions' },
  { slug: 'openai', name: 'OpenAI', models: ['gpt-5'], api_mode: 'responses' }
]

beforeAll(() => {
  stubResizeObserver()
  stubMenuDomApis()
})
beforeEach(() => {
  vi.clearAllMocks()
  $activeSessionId.set(null)
  $currentModel.set('m1')
  $currentProvider.set('custom:lab')
})
afterEach(async () => {
  cleanup()
  await act(async () => new Promise<void>(resolve => setTimeout(resolve, 0)))
})

async function renderMenu() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const select = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <ModelMenuPanel
            onSelectModel={select}
            ownerConnectionId="source-a"
            profile="writer"
            requestGateway={async () => ({ providers }) as never}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </QueryClientProvider>
  )
  await screen.findByRole('menuitem', { name: /m1/i })
  await act(async () => {})

  return select
}

it('shows custom and OpenAI models without Code eligibility rows or detail status', async () => {
  const select = await renderMenu()
  expect(screen.queryAllByText(/Code (compatible|adapted|unverified)|Work only/)).toHaveLength(0)
  const row = screen.getByRole('menuitem', { name: /gpt-5/i })
  fireEvent.click(row)
  expect(select).toHaveBeenCalledWith({ model: 'gpt-5', provider: 'openai', sessionId: null })
})

it('opens model selection without reading endpoint protocols or probing a Code runtime bridge', async () => {
  await renderMenu()
  expect(getCustomEndpoints).not.toHaveBeenCalled()
  expect(vi.mocked(requestGatewayForAgent).mock.calls.some(call => call[2] === 'runtime.describe')).toBe(false)
  expect(vi.mocked(requestGatewayForProfile).mock.calls.some(call => call[1] === 'runtime.describe')).toBe(false)
})
