import { translateNow } from '@/i18n'
import { ownerLookupSessionRows } from '@/store/session'
import { $sessionStates } from '@/store/session-states'

/** History retains its engine identity; retired sessions must not become Work turns. */
export function assertSessionExecutionAvailable(sessionId: string | null, storedId: string | null): void {
  const target = storedId || sessionId

  if (!target) {
    return
  }

  const states = $sessionStates.get()
  const direct = sessionId ? states[sessionId] : undefined

  const state =
    direct && (!storedId || !direct.storedSessionId || direct.storedSessionId === storedId)
      ? direct
      : (states[target] ?? Object.values(states).find(candidate => candidate.storedSessionId === target))

  const row = ownerLookupSessionRows().find(
    candidate => candidate.id === target || candidate._lineage_root_id === target
  )

  if (state?.executionMode === 'code' || row?.execution_mode === 'code') {
    throw new Error(translateNow('executionMode.retired'))
  }
}
