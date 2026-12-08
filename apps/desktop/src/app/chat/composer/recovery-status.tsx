import { useStore } from '@nanostores/react'

import { useSessionView } from '@/app/chat/session-view'
import { SessionConnectionStatus } from '@/components/chat/session-connection-status'
import { SessionRecoveryStatus } from '@/components/chat/session-recovery-status'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { useRetiredCodeSession } from '@/store/execution-mode'
import type { PlatformSessionAccess } from '@/store/platform-session-access'
import { requestFreshSession } from '@/store/profile'

import { PlatformHistoryNotice, PlatformSessionPendingNotice } from './platform-history'

interface ComposerRecoveryStatusProps {
  runtimeId?: string | null
  historyOwner?: string | null
  platformAccess?: PlatformSessionAccess
}

export function ComposerRecoveryStatus({ runtimeId, historyOwner, platformAccess }: ComposerRecoveryStatusProps) {
  const { t } = useI18n()
  const storedId = useStore(useSessionView().$storedId)

  const retired = useRetiredCodeSession(runtimeId, storedId)

  const foreignOwner = platformAccess?.kind === 'foreign' ? platformAccess.ownerUserId : historyOwner

  return (
    <>
      {retired && (
        <div
          className="relative z-4 flex flex-wrap items-center gap-2 px-3 py-2 text-sm text-(--ui-text-secondary)"
          role="status"
        >
          <span>{t.executionMode.retired}</span>
          <Button onClick={requestFreshSession} size="sm" variant="textStrong">
            {t.platformModels.newChatCurrentAccount}
          </Button>
        </div>
      )}
      {foreignOwner != null && <PlatformHistoryNotice ownerUserId={foreignOwner} />}
      {platformAccess && platformAccess.kind !== 'allowed' && platformAccess.kind !== 'foreign' && (
        <PlatformSessionPendingNotice access={platformAccess} sessionId={runtimeId} />
      )}
      <SessionConnectionStatus runtimeId={runtimeId} />
      <SessionRecoveryStatus runtimeId={runtimeId} />
    </>
  )
}
