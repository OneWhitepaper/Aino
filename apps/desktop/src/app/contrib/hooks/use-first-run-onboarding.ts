import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { firstRunIntro } from '@/components/onboarding/first-run/kickoff'
import { hasBrowserHostBootstrap, isBrowserHostedDesktop } from '@/lib/platform'
import { dialedGatewayModeFor, useGatewayActivationEpoch } from '@/store/gateway'
import { $primaryGatewayRoute } from '@/store/gateway-primary-route'
import { $gatewaySwitching } from '@/store/gateway-switch'
import { markOnboardingDecided } from '@/store/onboarding-presence'
import {
  $onboardingChatOpener,
  decideOnboarding,
  type OnboardingRequest,
  type OnboardingResume
} from '@/store/onboarding-run'
import { captureFirstRunOwner } from '@/store/onboarding-scope'
import { $connection } from '@/store/session'
import { isMainWindow } from '@/store/windows'

export function useFirstRunOnboarding(
  request: OnboardingRequest,
  open: OnboardingResume,
  gatewayOpen: boolean,
  authenticated = true
): void {
  const connection = useStore($connection)
  const primaryRoute = useStore($primaryGatewayRoute)
  const gatewaySwitching = useStore($gatewaySwitching)
  useGatewayActivationEpoch()
  const skipByHost = !isMainWindow() || hasBrowserHostBootstrap() || isBrowserHostedDesktop()

  // Aino first-run owns the selected computer's default profile, not the
  // focused tile or the foreground profile on that computer.
  const connectionId = captureFirstRunOwner()?.connectionId ?? null
  const targetMode =
    dialedGatewayModeFor(connectionId, 'default') ??
    (primaryRoute.connectionId === connectionId ? primaryRoute.mode : null) ??
    (connection?.connectionId === (connectionId ?? undefined) ? connection?.mode : null)

  useEffect(() => {
    if (skipByHost) {
      markOnboardingDecided()

      return
    }

    if (gatewaySwitching) {
      return
    }

    if (targetMode === 'remote') {
      markOnboardingDecided()
    } else if (targetMode === 'local' && gatewayOpen && authenticated) {
      void decideOnboarding(request, open, {
        intro: firstRunIntro(),
        owner: connectionId ? { connectionId, profile: 'default' } : null
      })
    }
  }, [authenticated, connectionId, gatewayOpen, gatewaySwitching, open, request, skipByHost, targetMode])

  useEffect(() => {
    if (!isMainWindow()) {
      return
    }

    $onboardingChatOpener.set(open)

    return () => $onboardingChatOpener.set(null)
  }, [open])
}
