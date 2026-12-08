import type { SessionInfo } from '@/hermes'

const matchesMode = (_session: SessionInfo) => true

/** Historical execution modes never narrow the session list or search. */
export function useSessionModeFilter() {
  return { matchesMode, modeFilter: 'all' as const }
}

export function OtherModeActivity(_props: { displayScope: string }) {
  return null
}
