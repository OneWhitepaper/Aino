import { fetchStoredTranscriptAcrossBackends } from '@/hermes'
import { translateNow, type Translations } from '@/i18n'
import type { ChatMessage } from '@/lib/chat-messages'
import { isCodeModeRetiredError } from '@/lib/execution-mode'
import { notify } from '@/store/notifications'
import { markStoredTranscriptReadOnly, readOnlyRuntimeIdFor } from '@/store/read-only-transcript'
import { $messages, setActiveSessionId, setMessages } from '@/store/session'
import { isSessionOwnerResolutionError } from '@/store/session-owner-resolution'

import { reconcileAuthoritativeMessages } from './resume-reconcile'
import type { SessionActionsOptions } from './types'
import { preserveLocalPendingTurnMessages } from './utils'

interface ReadOnlyResumeOptions extends Pick<
  SessionActionsOptions,
  'activeSessionIdRef' | 'runtimeIdByStoredSessionIdRef' | 'syncSessionStateToView' | 'updateSessionState'
> {
  error: unknown
  fallbackFailed: boolean
  storedId: string
  isCurrent: () => boolean
  viewMessages: () => ChatMessage[]
  sameSession: boolean
  startMessages: ChatMessage[]
  copy: Translations['desktop']
}

/** Ownerless archives and retired Code records share stored reads, never a substitute engine. */
export async function recoverReadOnlyResume(options: ReadOnlyResumeOptions): Promise<boolean> {
  const { error, storedId, viewMessages, copy } = options
  const retired = isCodeModeRetiredError(error)

  if (!isSessionOwnerResolutionError(error) && !retired) {
    return false
  }

  let painted = !options.fallbackFailed && (viewMessages().length > 0 || retired)

  if (!painted) {
    const stored = await fetchStoredTranscriptAcrossBackends(storedId).catch(() => null)

    if (!options.isCurrent()) {
      return true
    }

    if (stored && stored.messages.length > 0) {
      const previous = options.sameSession
        ? preserveLocalPendingTurnMessages(viewMessages(), options.startMessages)
        : viewMessages()

      setMessages(reconcileAuthoritativeMessages(stored.messages, previous))
      painted = true
    }
  }

  if (!painted) {
    return false
  }

  markStoredTranscriptReadOnly(storedId)

  if (retired) {
    const id = readOnlyRuntimeIdFor(storedId)

    const state = options.updateSessionState(
      id,
      previous => ({
        ...previous,
        executionMode: 'code',
        busy: false,
        awaitingResponse: false,
        messages: $messages.get()
      }),
      storedId
    )

    options.runtimeIdByStoredSessionIdRef.current.set(storedId, id)
    setActiveSessionId(id)
    options.activeSessionIdRef.current = id
    options.syncSessionStateToView(id, state)
  }

  notify({
    kind: 'info',
    title: copy.readOnlyTranscriptTitle,
    message: retired ? translateNow('executionMode.retired') : copy.readOnlyTranscriptBody
  })

  return true
}
