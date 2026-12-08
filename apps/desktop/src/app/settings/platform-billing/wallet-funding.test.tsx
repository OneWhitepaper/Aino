import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'

import { WalletFunding } from './wallet-funding'

afterEach(cleanup)
it('explains team-only funding and shows the member limit, not personal or team wallet funds as spendable', () => {
  render(
    <I18nProvider configClient={null} initialLocale="zh">
      <WalletFunding
        funding={{
          configured: true,
          mode: 'team_only',
          allow_personal_balance: false,
          allow_personal_subscription: false,
          team: {
            name: 'Example team',
            status: 'active',
            shared_mode: 'balance_only',
            available_balance: '200.00000000',
            spent: '24.00000000',
            spend_limit: '50.00000000',
            remaining_limit: '12.50000000'
          }
        }}
      />
    </I18nProvider>
  )
  expect(screen.getByText('仅团队额度')).toBeTruthy()
  expect(screen.getByText(/个人钱包余额不会用于当前请求/)).toBeTruthy()
  expect(screen.getByText('12.5 USD')).toBeTruthy()
  expect(screen.getByText(/已扣除已消费和已预留金额/)).toBeTruthy()
})
it('does not infer personal funding when settings are unavailable', () => {
  render(
    <I18nProvider configClient={null} initialLocale="zh">
      <WalletFunding funding={null} />
    </I18nProvider>
  )
  expect(screen.getByText(/暂时无法确认扣费来源/)).toBeTruthy()
  expect(screen.queryByText('仅团队额度')).toBeNull()
})
