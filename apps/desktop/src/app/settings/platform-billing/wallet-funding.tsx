import { useI18n } from '@/i18n'

import type { PlatformFundingSummary } from '../../../../shared/platform-contract'

import { formatUsageAmount } from './usage-view'

interface WalletFundingProps {
  funding: PlatformFundingSummary | null | undefined
}

export function WalletFunding({ funding }: WalletFundingProps) {
  const { t } = useI18n()
  const copy = t.platformWallet

  if (!funding) {
    return <p className="account-wallet-payment-notice">{copy.fundingUnknown}</p>
  }

  if (!funding.configured) {
    return null
  }

  const team = funding.team

  return (
    <div className="account-wallet-funding">
      <p>
        {copy.fundingSource}: <strong>{copy.fundingModes[funding.mode]}</strong>
      </p>
      {(!funding.allow_personal_balance || ['team_only', 'subscription_only'].includes(funding.mode)) && (
        <p>{copy.personalNotSelected}</p>
      )}
      {team && (
        <>
          <p>
            {copy.team}: {team.name}
          </p>
          {team.status !== 'active' && <p role="status">{copy.teamInactive}</p>}
          <p>
            {copy.teamBalance}: {formatUsageAmount(team.available_balance)} USD
          </p>
          <p>
            {copy.memberRemaining}:{' '}
            <strong>
              {team.remaining_limit === null ? copy.unlimited : `${formatUsageAmount(team.remaining_limit)} USD`}
            </strong>
          </p>
          <p>{copy.reservationNotice}</p>
        </>
      )}
      {funding.mode === 'team_only' && !team && <p role="status">{copy.teamUnavailable}</p>}
    </div>
  )
}
