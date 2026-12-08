import { useStore } from '@nanostores/react'

import { useSessionView } from '@/app/chat/session-view'
import { useBackendTransition } from '@/app/gateway/hooks/use-backend-transition'
import { type BackendTransitionKind, changesBackend } from '@/store/backend-transition'
import { useRetiredCodeSession } from '@/store/execution-mode'
import { $activeGatewayProfile } from '@/store/profile'
import { $gatewayState } from '@/store/session'

import { shouldDisableComposerInput } from '../composer-utils'
import { useComposerScope } from '../scope'

/**
 * The composer's view of its connection. `gatewayDisabled` is the chat's own
 * verdict (no open gateway). `backendTransition` is the planned transition of
 * the composer's profile, if any (store/backend-transition.ts: a plugin
 * starting, stopping or restarting its backend). It decides what a message
 * does meanwhile, so that none starts on a backend about to go away:
 *
 * - starting / stopping: the profile moves to another backend. The message
 *   stays in the composer until the move is done (use-composer-submit) and the
 *   controls are off; nothing is sent or queued across the change.
 * - restarting: the same backend and its sessions come back. The composer
 *   stays usable with the connection down and the message waits in the chat's
 *   local queue (use-composer-submit, use-composer-queue).
 */
export function useComposerConnection(gatewayDisabled: boolean, profile: null | string | undefined) {
  const gatewayState = useStore($gatewayState)
  const view = useSessionView()
  const storedId = useStore(view.$storedId)
  const runtimeId = useStore(view.$runtimeId)
  const retired = useRetiredCodeSession(runtimeId, storedId)
  const activeProfile = useStore($activeGatewayProfile)
  const scope = useComposerScope()

  const backendTransition =
    useBackendTransition(profile || scope.profile || activeProfile, scope.connectionId)?.kind ?? null

  return {
    backendTransition,
    disabled: retired || (gatewayDisabled && backendTransition !== 'restarting'),
    inputDisabled: retired || shouldDisableComposerInput(gatewayDisabled, gatewayState),
    reconnecting: gatewayState !== 'open'
  }
}

/**
 * Send and the controls beside it are off while the gateway is away, and while
 * the profile moves to another backend. The input stays usable either way.
 */
export const controlsDisabled = (disabled: boolean, backendTransition: BackendTransitionKind | null) =>
  disabled || changesBackend(backendTransition)
