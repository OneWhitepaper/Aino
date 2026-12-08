import http from 'node:http'

import { afterEach, expect, it } from 'vitest'

import { createPlatformClient } from '../shared/platform-client'

const servers: http.Server[] = []
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      server =>
        new Promise<void>(resolve => {
          server.closeAllConnections()
          server.close(() => resolve())
        })
    )
  )
})

const wallet = {
  currency: 'USD',
  balance: '18.50',
  available_balance: '18.50',
  frozen_balance: '0',
  payment_enabled: true,
  active_subscriptions: [],
  updated_at: '2026-12-09T00:00:00Z'
}

const funding = {
  configured: true,
  mode: 'team_only',
  team_id: 2,
  allow_personal_balance: false,
  allow_personal_subscription: false,
  teams: [
    {
      id: 2,
      name: 'Selected team',
      status: 'active',
      shared_mode: 'balance_only',
      available_balance: '200.00000000',
      spent: '24.00000000',
      spend_limit: '50.00000000',
      remaining_limit: '12.50000000',
      api_key: 'private'
    },
    { id: 3, name: 'Unselected private team', status: 'active' }
  ],
  access_token: 'private'
}

async function rig(data: unknown, status = 200) {
  const calls: string[] = []

  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`)
    expect(req.headers.authorization).toBe('Bearer fixture-token')
    const isFunding = req.url === '/api/v1/user/funding'
    res.writeHead(isFunding ? status : 200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        code: isFunding && status !== 200 ? 'NOT_FOUND' : 0,
        message: 'fixture',
        data: isFunding ? data : wallet
      })
    )
  })

  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`

  return { client: createPlatformClient({ origin, allowInsecureLoopback: true, timeoutMs: 300 }), calls }
}

it('projects only the selected funding source without confusing personal balance with the member limit', async () => {
  const { client, calls } = await rig(funding)
  const summary = await client.walletSummary('fixture-token')
  expect(summary.funding).toEqual({
    configured: true,
    mode: 'team_only',
    allow_personal_balance: false,
    allow_personal_subscription: false,
    team: {
      name: 'Selected team',
      status: 'active',
      shared_mode: 'balance_only',
      available_balance: '200.00000000',
      spent: '24.00000000',
      spend_limit: '50.00000000',
      remaining_limit: '12.50000000'
    }
  })
  expect(summary.available_balance).toBe('18.50')
  expect(JSON.stringify(summary)).not.toMatch(/private|fixture-token/)
  expect(calls).toEqual(expect.arrayContaining(['GET /api/v1/user/funding', 'GET /api/v1/desktop/billing-summary']))
  expect(calls.every(call => call.startsWith('GET '))).toBe(true)
})

it.each([
  ['unsupported', {}, 404],
  ['malformed money', { ...funding, teams: [{ ...funding.teams[0], remaining_limit: 'NaN' }] }, 200]
])('retains the personal wallet but marks %s funding as unknown', async (_, data, status) => {
  const { client } = await rig(data, status)
  const summary = await client.walletSummary('fixture-token')
  expect(summary.available_balance).toBe('18.50')
  expect(summary.funding).toBeNull()
})
